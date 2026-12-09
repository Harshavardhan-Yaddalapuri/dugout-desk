import { createPool } from "../db/client.js";
import { migrate } from "../db/migrate.js";
import { migrationsDir } from "../paths.js";

const direction = process.argv[2] === "down" ? "down" : "up";
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}
const pool = createPool(databaseUrl);
try {
  const ran = await migrate(pool, direction, migrationsDir());
  console.log(`${direction} ${ran.join(" ") || "(nothing to do)"}`);
} finally {
  await pool.end();
}
