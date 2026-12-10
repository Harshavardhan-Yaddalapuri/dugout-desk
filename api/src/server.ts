import { createServer, type Server } from "node:http";
import { GraphQLError } from "graphql";
import { createYoga } from "graphql-yoga";
import { DEFAULT_PORT } from "./config.js";
import { ErrorCode, type ErrorCodeName, rejectOversizedQuery } from "./graphql/guards.js";
import { schema } from "./graphql/schema.js";
import { openErrorStore } from "./observe/open.js";
import { captureError } from "./observe/stores.js";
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

export function buildHttpServer(repo: StatsRepository): Server {
  const yoga = buildYoga(repo);
  return createServer((req, res) => {
    const requestPath = (req.url ?? "/").split("?")[0];
    if (requestPath === "/healthz") {
      void repo.ping().then((status) => {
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
