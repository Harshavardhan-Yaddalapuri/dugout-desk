import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { GraphQLError } from "graphql";
import { createYoga } from "graphql-yoga";
import { DEFAULT_PORT } from "./config.js";
import {
  isStatementTimeout,
  noteStatementTimeout,
  statementTimeoutResponse,
} from "./db/timeout.js";
import { ErrorCode, type ErrorCodeName, rejectOversizedQuery } from "./graphql/guards.js";
import { schema } from "./graphql/schema.js";
import { openErrorStore } from "./observe/open.js";
import { captureError } from "./observe/stores.js";
import { acceptRequestId } from "./observe/text.js";
import { createRepository } from "./repository/create.js";
import type { StatsRepository } from "./repository/stats.js";

const KNOWN_CODES = new Set<string>(Object.values(ErrorCode));

function knownCode(error: unknown): ErrorCodeName | null {
  if (typeof error !== "object" || error === null) {
    return null;
  }
  if ("extensions" in error) {
    const code = (error as { extensions?: { code?: unknown } }).extensions?.code;
    if (typeof code === "string" && KNOWN_CODES.has(code)) {
      return code as ErrorCodeName;
    }
  }
  if ("originalError" in error) {
    return knownCode((error as { originalError?: unknown }).originalError);
  }
  return null;
}

export function buildYoga(repo: StatsRepository) {
  return createYoga({
    schema,
    graphqlEndpoint: "/graphql",
    graphiql: false,
    landingPage: false,
    logging: false,
    maskedErrors: {
      maskError(error, message) {
        if (isStatementTimeout(error)) {
          noteStatementTimeout();
          return new GraphQLError("the database canceled the query (statement timeout)", {
            extensions: { code: ErrorCode.StatementTimeout },
          });
        }
        const code = knownCode(error);
        if (code) {
          const text = error instanceof Error ? error.message : message;
          return new GraphQLError(text, { extensions: { code } });
        }
        void captureError(openErrorStore(), {
          error,
          route: "/graphql",
          requestId: "graphql",
          at: new Date().toISOString(),
          release: process.env.RELEASE?.trim() || "dev",
        }).catch(() => undefined);
        return new GraphQLError(message, {
          extensions: { code: "INTERNAL_SERVER_ERROR" },
        });
      },
    },
    context: () => ({ repo }),
    plugins: [
      {
        onParams({ params, setResult }) {
          if (!params.query) {
            return;
          }
          const rejection = rejectOversizedQuery(params.query);
          if (rejection) {
            setResult({ errors: [rejection] });
          }
        },
      },
    ],
  });
}

function responseHasStatementTimeout(text: string): boolean {
  try {
    const body = JSON.parse(text) as { errors?: { extensions?: { code?: string } }[] };
    return (body.errors ?? []).some((error) => error.extensions?.code === "STATEMENT_TIMEOUT");
  } catch {
    return false;
  }
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

function sendJson(res: ServerResponse, status: number, body: unknown, requestId?: string): void {
  const headers: Record<string, string> = { "content-type": "application/json; charset=utf-8" };
  if (requestId) {
    headers["x-request-id"] = requestId;
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

export function buildHttpServer(repo: StatsRepository): Server {
  const yoga = buildYoga(repo);
  return createServer(async (req, res) => {
    try {
      const requestPath = (req.url ?? "/").split("?")[0];
      if (requestPath === "/healthz") {
        const status = await repo.ping();
        sendJson(res, status === "ok" ? 200 : 503, { status });
        return;
      }
      const headerList = new Headers();
      for (const [name, value] of Object.entries(req.headers)) {
        if (typeof value === "string") {
          headerList.set(name, value);
        } else if (Array.isArray(value)) {
          headerList.set(name, value.join(", "));
        }
      }
      const method = req.method ?? "GET";
      const raw = method === "GET" || method === "HEAD" ? undefined : await readBody(req);
      const body = raw ? new Uint8Array(raw) : undefined;
      const request = new Request(new URL(req.url ?? "/", "http://127.0.0.1"), {
        method,
        headers: headerList,
        body,
      });
      const response = await yoga.fetch(request);
      const text = await response.text();
      const requestId = acceptRequestId(headerList.get("x-request-id"));
      if (responseHasStatementTimeout(text)) {
        const payload = statementTimeoutResponse(requestId);
        sendJson(res, payload.status, payload.body, requestId);
        return;
      }
      const headers: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        if (key === "transfer-encoding" || key === "content-length") {
          return;
        }
        headers[key] = value;
      });
      res.writeHead(response.status, headers);
      res.end(text);
    } catch {
      if (!res.headersSent) {
        sendJson(res, 500, { error: "internal" });
      } else {
        res.end();
      }
    }
  });
}

export function start(
  env: NodeJS.ProcessEnv = process.env,
  port = Number(env.PORT ?? DEFAULT_PORT),
): Server {
  const repo = createRepository(env);
  const server = buildHttpServer(repo);
  server.listen(port);
  return server;
}

const entry = process.argv[1] ?? "";
if (entry.endsWith("server.js") || entry.endsWith("server.ts")) {
  start();
}
