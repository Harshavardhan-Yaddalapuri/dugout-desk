import { createServer, type Server } from "node:http";
import { GraphQLError } from "graphql";
import { createYoga } from "graphql-yoga";
import type pg from "pg";
import { DEFAULT_PORT } from "./config.js";
import { createDatabase, createPool, ping } from "./db/client.js";
import {
  ErrorCode,
  type ErrorCodeName,
  rejectOversizedQuery,
} from "./graphql/guards.js";
import { schema } from "./graphql/schema.js";

const KNOWN_CODES = new Set<string>(Object.values(ErrorCode));

function knownCode(error: unknown): ErrorCodeName | null {
  if (typeof error !== "object" || error === null) {
    return null;
  }
  if ("extensions" in error) {
    const code = (error as { extensions?: { code?: unknown } }).extensions
      ?.code;
    if (typeof code === "string" && KNOWN_CODES.has(code)) {
      return code as ErrorCodeName;
    }
  }
  if ("originalError" in error) {
    return knownCode((error as { originalError?: unknown }).originalError);
  }
  return null;
}

export function buildYoga(pool: pg.Pool) {
  const db = createDatabase(pool);
  return createYoga({
    schema,
    graphqlEndpoint: "/graphql",
    graphiql: true,
    landingPage: false,
    healthCheckEndpoint: "/readyz",
    maskedErrors: {
      maskError(error, message) {
        const code = knownCode(error);
        if (code) {
          const text = error instanceof Error ? error.message : message;
          return new GraphQLError(text, { extensions: { code } });
        }
        return new GraphQLError(message, {
          extensions: { code: "INTERNAL_SERVER_ERROR" },
        });
      },
    },
    context: () => ({ db }),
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

export function buildHttpServer(pool: pg.Pool): Server {
  const yoga = buildYoga(pool);
  return createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    if (path === "/healthz") {
      void ping(pool).then((status) => {
        const body = JSON.stringify({ status });
        res.writeHead(status === "ok" ? 200 : 503, {
          "content-type": "application/json",
        });
        res.end(body);
      });
      return;
    }
    yoga.requestListener(req, res);
  });
}

export function start(
  databaseUrl = process.env.DATABASE_URL,
  port = Number(process.env.PORT ?? DEFAULT_PORT),
): Server {
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required");
  }
  const pool = createPool(databaseUrl);
  const server = buildHttpServer(pool);
  server.listen(port);
  return server;
}

const isDirect =
  process.argv[1]?.endsWith("server.js") ||
  process.argv[1]?.endsWith("server.ts");
if (isDirect) {
  start();
}
