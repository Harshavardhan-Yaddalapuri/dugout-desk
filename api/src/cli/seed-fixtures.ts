import { createPool } from "../db/client.js";
import { seedDesk } from "../seed/desk.js";

const databaseUrl =
  process.env.DATABASE_URL ??
  process.env.TEST_DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";
const pool = createPool(databaseUrl);
try {
  await seedDesk(pool);
  console.log("seeded desk fixtures");
} finally {
  await pool.end();
}
