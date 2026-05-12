/**
 * Quick connection check for Neon. Runs `SELECT 1` via the HTTP driver.
 * Loads .env.local through Node's --env-file flag.
 *
 * Usage: `npm run db:check`
 */

import { neon } from "@neondatabase/serverless";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Check .env.local.");
  process.exit(1);
}

const sql = neon(process.env.DATABASE_URL);

try {
  const result = await sql`SELECT 1 AS ok`;
  console.log("DB connection OK:", result);
} catch (err) {
  console.error("DB connection failed:", err);
  process.exit(1);
}
