import { createHash } from "node:crypto";

import { sql } from "drizzle-orm";

import { dbPublic } from "@/db";

/**
 * Sonar — public schema-hash endpoint. AUDITABILITY-CRITICAL
 * (docs/ANONYMITY.md §4 + §6; CLAUDE.md §2.3 "um endpoint público de status
 * mostra hash do schema em produção").
 *
 * GET /api/audit/schema-hash — deliberately UNAUTHENTICATED. It exposes the
 * STRUCTURE of the production database (table/column names, types,
 * nullability, RLS posture, policy names) so any skeptic can verify that
 * production matches the public migrations — e.g. that `responses` carries
 * no hidden `evaluator_id` column. It never reads row data: only
 * information_schema + pg_catalog, through `dbPublic` (sonar_app), whose
 * RLS-fail-closed posture couldn't return tenant rows anyway.
 *
 * How an auditor reproduces the hash (documented in ANONYMITY.md §6):
 *   1. Fresh Postgres (same major as Neon), apply every migration in
 *      src/db/migrations in order.
 *   2. Run the three queries below (verbatim — they are part of the
 *      contract) and assemble the same JSON shape.
 *   3. sha256 over JSON.stringify of that shape == the `schemaHash` here.
 *
 * Canonicalization choices, all in service of reproducibility:
 *   - Alphabetical ordering everywhere (not ordinal positions, which can
 *     drift between an ALTERed production table and a fresh apply).
 *   - Policy NAMES + commands only, not deparsed qual expressions —
 *     pg_get_expr output can vary across PG point versions; names + the
 *     migration SQL give auditors the full text anyway.
 *   - information_schema reflects only objects the connecting role can see;
 *     the app role's grants are themselves migration-defined, so the view is
 *     deterministic.
 */

export const dynamic = "force-dynamic";

type ColumnRow = {
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: string;
};

type RlsRow = {
  table_name: string;
  rls_enabled: boolean;
  rls_forced: boolean;
};

type PolicyRow = {
  table_name: string;
  policy_name: string;
  command: string;
};

export async function GET() {
  try {
    const columns = await dbPublic.execute(sql`
      SELECT table_name, column_name, data_type, is_nullable
        FROM information_schema.columns
       WHERE table_schema = 'public'
       ORDER BY table_name, column_name
    `);

    const rls = await dbPublic.execute(sql`
      SELECT c.relname AS table_name,
             c.relrowsecurity AS rls_enabled,
             c.relforcerowsecurity AS rls_forced
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'
       ORDER BY c.relname
    `);

    const policies = await dbPublic.execute(sql`
      SELECT tablename AS table_name,
             policyname AS policy_name,
             cmd AS command
        FROM pg_policies
       WHERE schemaname = 'public'
       ORDER BY tablename, policyname
    `);

    const snapshot = {
      columns: (columns.rows as ColumnRow[]).map((r) => ({
        table: r.table_name,
        column: r.column_name,
        type: r.data_type,
        nullable: r.is_nullable === "YES",
      })),
      rowLevelSecurity: (rls.rows as RlsRow[]).map((r) => ({
        table: r.table_name,
        enabled: r.rls_enabled,
        forced: r.rls_forced,
      })),
      policies: (policies.rows as PolicyRow[]).map((r) => ({
        table: r.table_name,
        policy: r.policy_name,
        command: r.command,
      })),
    };

    const schemaHash = createHash("sha256")
      .update(JSON.stringify(snapshot))
      .digest("hex");

    return Response.json({
      schemaHash,
      algorithm: "sha256(JSON.stringify({columns, rowLevelSecurity, policies}))",
      reproduction:
        "Apply src/db/migrations to a fresh Postgres, run the three catalog queries in src/app/api/audit/schema-hash/route.ts, assemble the same shape, sha256 it. See docs/ANONYMITY.md §6.",
      counts: {
        tables: snapshot.rowLevelSecurity.length,
        columns: snapshot.columns.length,
        policies: snapshot.policies.length,
      },
      computedAt: new Date().toISOString(),
    });
  } catch (err) {
    // No internals in the public response; the detail goes to the log.
    console.error("[audit/schema-hash] failed:", err);
    return Response.json(
      { error: "schema hash unavailable" },
      { status: 503 },
    );
  }
}
