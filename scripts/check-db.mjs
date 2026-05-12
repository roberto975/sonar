/**
 * Connection check for Neon. Five checks, in order:
 *
 *   1. HTTP driver — used by drizzle-kit migrations and ad-hoc scripts.
 *   2. WebSocket Pool — used by `dbPublic` and inside `withTenant`.
 *   3. set_config round-trip — exercises parameter binding in
 *      `set_config(name, value, is_local=true)`, the exact mechanism
 *      `withTenant` uses to scope RLS session variables.
 *   4. RLS isolation — seeds two companies + three users inside a
 *      transaction, walks through the dbPublic / super_admin / admin /
 *      member contexts, and verifies that every policy from migration
 *      0001 behaves as documented in ANONYMITY.md §3.8 + §3.8.1. The
 *      transaction ends with ROLLBACK so sonar-dev stays untouched.
 *   5. Post-migration role state — confirms that DATABASE_URL connects
 *      as a role without BYPASSRLS (otherwise RLS is decorative), and
 *      that the GRANTs from migration 0003 survived the REVOKE PUBLIC
 *      in the same migration. Two asserts:
 *        5a. current_user has rolbypassrls = false.
 *        5b. sonar_app holds 8 privileges on public (SELECT/INSERT/
 *            UPDATE/DELETE × companies/users) — if a REVOKE in 0003
 *            ever clobbers a GRANT, we want to know now.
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

// 2 + 3 + 4 + 5 share a Pool — same polyfill the app uses (src/db/index.ts).
if (typeof WebSocket === "undefined") {
  neonConfig.webSocketConstructor = ws;
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

try {
  // 2. Plain Pool query
  {
    const result = await pool.query("SELECT 1 AS ok");
    console.log("WS Pool driver OK:", result.rows);
  }

  // 3. set_config round-trip on a pinned connection
  {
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
  }

  // 4. RLS isolation — seed + walkthrough across roles, ROLLBACK at end.
  //
  // The raw `client.query(...)` calls here are equivalent to what `dbPublic`
  // and `withTenant` do under the hood (same Pool, same set_config) — we
  // exercise the mechanism directly without depending on the TS layer.
  {
    const COMPANY_A = "11111111-1111-4111-8111-111111111111";
    const COMPANY_B = "22222222-2222-4222-8222-222222222222";

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // 4a. Fail-closed: no session vars set → RLS rejects everything.
      const usersFailClosed = await client.query(
        "SELECT count(*)::int AS n FROM users",
      );
      if (usersFailClosed.rows[0].n !== 0) {
        throw new Error(
          `fail-closed users SELECT returned ${usersFailClosed.rows[0].n} rows (expected 0)`,
        );
      }
      const companiesFailClosed = await client.query(
        "SELECT count(*)::int AS n FROM companies",
      );
      if (companiesFailClosed.rows[0].n !== 0) {
        throw new Error(
          `fail-closed companies SELECT returned ${companiesFailClosed.rows[0].n} rows (expected 0)`,
        );
      }

      // 4b. Seed as super_admin (companies + 3 users across two tenants).
      await client.query(
        "SELECT set_config('app.current_user_role', $1, true)",
        ["super_admin"],
      );
      await client.query(
        `INSERT INTO companies (id, name, max_users) VALUES
           ($1, 'RLS Test A', 50),
           ($2, 'RLS Test B', 50)`,
        [COMPANY_A, COMPANY_B],
      );
      await client.query(
        `INSERT INTO users (company_id, email, password_hash, name, role) VALUES
           ($1, 'a1@rls.test', 'x', 'A1', 'admin'),
           ($1, 'a2@rls.test', 'x', 'A2', 'member'),
           ($2, 'b1@rls.test', 'x', 'B1', 'admin')`,
        [COMPANY_A, COMPANY_B],
      );

      // 4c. super_admin sees all 3 seeded users.
      const superSees = await client.query(
        "SELECT count(*)::int AS n FROM users",
      );
      if (superSees.rows[0].n !== 3) {
        throw new Error(
          `super_admin SELECT users returned ${superSees.rows[0].n} (expected 3)`,
        );
      }

      // 4d. admin@A sees only the 2 users in company A.
      await client.query(
        "SELECT set_config('app.current_user_role', $1, true)",
        ["admin"],
      );
      await client.query(
        "SELECT set_config('app.current_company_id', $1, true)",
        [COMPANY_A],
      );
      const adminSees = await client.query(
        "SELECT count(*)::int AS n FROM users",
      );
      if (adminSees.rows[0].n !== 2) {
        throw new Error(
          `admin@A SELECT users returned ${adminSees.rows[0].n} (expected 2)`,
        );
      }

      // 4e. admin@A INSERT into company B is rejected by WITH CHECK.
      //     Postgres aborts the transaction on RLS violation, so we wrap
      //     in a savepoint to recover and continue the suite.
      await client.query("SAVEPOINT before_cross_tenant_insert");
      let crossInsertRejected = false;
      try {
        await client.query(
          `INSERT INTO users (company_id, email, password_hash, name, role)
           VALUES ($1, 'cross@rls.test', 'x', 'Cross', 'member')`,
          [COMPANY_B],
        );
      } catch {
        crossInsertRejected = true;
        await client.query("ROLLBACK TO SAVEPOINT before_cross_tenant_insert");
      }
      if (!crossInsertRejected) {
        throw new Error(
          "admin@A INSERT into company B was NOT rejected — RLS WITH CHECK is broken",
        );
      }

      // 4f. member@A UPDATE affects 0 rows (no UPDATE policy for member).
      await client.query(
        "SELECT set_config('app.current_user_role', $1, true)",
        ["member"],
      );
      const memberUpdate = await client.query(
        "UPDATE users SET name = 'should-not-happen' WHERE company_id = $1",
        [COMPANY_A],
      );
      if (memberUpdate.rowCount !== 0) {
        throw new Error(
          `member@A UPDATE affected ${memberUpdate.rowCount} rows (expected 0)`,
        );
      }

      // 4g. Intentional ROLLBACK — sonar-dev stays clean.
      await client.query("ROLLBACK");

      console.log("RLS isolation OK:");
      console.log("  - fail-closed (no session vars): users=0, companies=0");
      console.log("  - super_admin sees all 3 seeded users");
      console.log("  - admin@A sees 2 (only company A)");
      console.log("  - admin@A INSERT into company B rejected");
      console.log("  - member@A UPDATE affects 0 rows");
    } finally {
      client.release();
    }
  }

  // 5. Post-migration role state — two asserts, in one block.
  {
    // 5a. current_user has rolbypassrls = false. If this fails, either
    //     DATABASE_URL is on neondb_owner (the classic misconfiguration)
    //     or the role was created via Neon UI and inherited BYPASSRLS
    //     from neon_superuser. See docs/ANONYMITY.md §3.8.1.
    const roleRow = await pool.query(
      "SELECT rolname, rolbypassrls FROM pg_roles WHERE rolname = current_user",
    );
    if (roleRow.rows.length !== 1) {
      throw new Error(
        `could not read current_user from pg_roles (got ${roleRow.rows.length} rows)`,
      );
    }
    const { rolname, rolbypassrls } = roleRow.rows[0];
    if (rolbypassrls !== false) {
      throw new Error(
        `current_user '${rolname}' has rolbypassrls=${rolbypassrls} (expected false) — RLS is decorative on this connection`,
      );
    }

    // 5b. GRANT survival — 4 privileges × 2 tables = 8 rows. If a REVOKE
    //     in migration 0003 ever clobbers a GRANT (or a future migration
    //     adds a table without granting), this row count drifts.
    const grants = await pool.query(
      `SELECT table_name, privilege_type
       FROM information_schema.table_privileges
       WHERE grantee = 'sonar_app' AND table_schema = 'public'
       ORDER BY table_name, privilege_type`,
    );
    const EXPECTED_GRANT_COUNT = 8;
    if (grants.rows.length !== EXPECTED_GRANT_COUNT) {
      throw new Error(
        `expected ${EXPECTED_GRANT_COUNT} grants for sonar_app on public.*, got ${grants.rows.length}: ${JSON.stringify(grants.rows)}`,
      );
    }

    console.log("post-migration role state OK:");
    console.log(`  - current_user: ${rolname}, rolbypassrls=${rolbypassrls}`);
    console.log(
      `  - sonar_app grants on public: ${grants.rows.length} rows (SELECT/INSERT/UPDATE/DELETE × companies/users)`,
    );
  }
} catch (err) {
  console.error("Pool / set_config / RLS / role-state check failed:", err);
  process.exit(1);
} finally {
  await pool.end();
}
