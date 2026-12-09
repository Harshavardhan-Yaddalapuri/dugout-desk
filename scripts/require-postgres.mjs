import net from "node:net";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

function downMessage(url) {
  return `Postgres is not accepting connections at ${url}.\nStart it with: docker compose up -d postgres, or any local Postgres 16 with user and database dugout (for example apt).\n`;
}

let host = "127.0.0.1";
let port = 5432;
try {
  const parsed = new URL(databaseUrl);
  if (parsed.hostname) {
    host = parsed.hostname;
  }
  if (parsed.port) {
    port = Number(parsed.port);
  }
} catch {
  host = "127.0.0.1";
}

const socket = net.connect({ host, port });
const timer = setTimeout(() => finish(false), 2000);

function finish(ok) {
  clearTimeout(timer);
  socket.destroy();
  if (!ok) {
    process.stderr.write(downMessage(databaseUrl));
    process.exit(1);
  }
  process.exit(0);
}

socket.on("connect", () => finish(true));
socket.on("error", () => finish(false));
