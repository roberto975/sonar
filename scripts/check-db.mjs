/**
 * Connection check for Neon. Three checks:
 *   1. HTTP driver — used by drizzle-kit migrations and ad-hoc scripts.
 *   2. WebSocket Pool — used by `dbPublic` and inside `withTenant`.
 *   3. set_config round-trip — exercises the exact mechanism withTenant
 *      uses to scope RLS session variables to a transaction, through
 *      the prepared-statement protocol (no string interpolation).
 *
 * Loads .env.local through Node's --env-file flag.
 *
 * Usage: `npm run db:check`
 */

import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import ws from "ws";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Check .env.local.");
  process.exit(1);
}

// 1. HTTP driver
try {
  const sql = neon(process.env.DATABASE_URL);
  const result = await sql`SELECT 1 AS ok`;
  console.log("HTTP driver OK:", result);
} catch (err) {
  console.error("HTTP driver failed:", err);
  process.exit(1);
}

// 2 + 3 share a Pool — same polyfill the app uses (src/db/index.ts).
if (typeof WebSocket === "undefined") {
  neonConfig.webSocketConstructor = ws;
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

try {
  // 2. Plain Pool query
  const result = await pool.query("SELECT 1 AS ok");
  console.log("WS Pool driver OK:", result.rows);

  // 3. set_config round-trip on a pinned connection
  const client = await pool.connect();
  try {
    const testValue = "00000000-0000-4000-8000-000000000000";
    await client.query("BEGIN");
    await client.query(
      "SELECT set_config('app.current_company_id', $1, true)",
      [testValue],
    );
    const row = await client.query(
      "SELECT current_setting('app.current_company_id', true) AS value",
    );
    if (row.rows[0].value !== testValue) {
      throw new Error(
        `set_config round-trip mismatch: got '${row.rows[0].value}', expected '${testValue}'`,
      );
    }
    console.log("set_config round-trip OK:", row.rows[0].value);
    await client.query("ROLLBACK");
  } finally {
    client.release();
  }
} catch (err) {
  console.error("WS Pool / set_config check failed:", err);
  process.exit(1);
} finally {
  await pool.end();
}
