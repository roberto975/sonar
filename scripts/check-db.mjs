/**
 * Connection check for Neon. Five checks, in order:
 *
 *   1. HTTP driver — used by drizzle-kit migrations and ad-hoc scripts.
 *   2. WebSocket Pool — used by `dbPublic` and inside `withTenant`.
 *   3. set_config round-trip — exercises parameter binding in
 *      `set_config(name, value, is_local=true)`, the exact mechanism
 *      `withTenant` uses to scope RLS session variables.
 *   4. RLS isolation — seeds companies, users, and company_changes
 *      inside a transaction, walks through dbPublic / super_admin /
 *      admin / member contexts, and verifies that every policy from
 *      migrations 0001 and 0004 behaves as documented in
 *      ANONYMITY.md §3.8 + §3.8.1. For company_changes, the append-
 *      only invariant is exercised by attempting UPDATE/DELETE under
 *      super_admin and confirming the rejection — proving that
 *      append-only is structural, not documentation. For
 *      onboarding_tokens, only the rejection behavior is checked (no
 *      role has INSERT policy; seeding-and-asserting lands with the
 *      create primitive — see NOTE below). The block also exercises
 *      the SECURITY DEFINER auth functions —
 *      `find_user_for_login` (M0007) for the existing/nonexistent
 *      cases with shape equivalence, `find_session_user` (M0009) for
 *      the existing/nonexistent cases plus a structural assertion
 *      that the function does not leak `password_hash`, and
 *      `consume_onboarding_token` (M0010) for the invalid-token case
 *      (the only consume path with no fixture dependency). The
 *      fixture-bearing create/consume tests (M0012, T1/T3-T8) and
 *      the `peek_onboarding_token` tests (M0036, P1-P6) share one
 *      fixture sub-block inside the same transaction. The
 *      transaction ends with ROLLBACK so sonar-dev stays untouched.
 *   5. Post-migration role state — confirms that DATABASE_URL connects
 *      as a role without BYPASSRLS, and that the GRANTs from
 *      migrations 0003 and 0004 survived the REVOKE PUBLIC and any
 *      intentional withholdings.
 *
 * Loads .env.local through Node's --env-file flag; `npm run db:check:dev`
 * runs it against the Neon dev branch instead (scripts/db-dev.mjs).
 *
 * Usage: `npm run db:check`
 */

/*
 * NOTE: M0012 added create_onboarding_token, which is the seeding
 * primitive the M0010 fixture-bearing tests were waiting for. They
 * now run as T1 (consume success) and T3 (consume already_used),
 * alongside the new create tests T4-T8 — all sonar_app-only,
 * fixture-scoped, single big txn + ROLLBACK (see the M0012 block
 * just before "4y. Intentional ROLLBACK").
 *
 * The ONE still-deferred case is T2 (consume expired). It is NOT a
 * "do it later" — it is documentation-only BY DESIGN: db:check is
 * sonar_app-only and there is no granted path to create an expired
 * token in a single transaction (NOW() is constant per txn;
 * create_onboarding_token guards p_ttl_hours > 0). That
 * impossibility is itself the security property of the
 * write-restricted token model. Adding an owner connection just to
 * seed an expired fixture would weaken the sonar_app-only audit
 * guarantee — that invariant prevails over completeness (the
 * principle established at M0010). The expired branch is covered by
 * structural identity with the other CASE branches, the claim's
 * `expires_at >= NOW()` re-check, and human review (full rationale
 * in the M0012 migration header + TODO.md).
 */

/**
 * RLS assertions principle:
 *
 * Tests of RLS exposure MUST assert over fixture-controlled
 * identities, not over global cardinality. Use
 * `WHERE id = ANY($fixture_ids)` to verify which controlled rows the
 * policy admits, never `count(*)` on an entire table.
 *
 * Exception: fail-closed denial tests (no role set) MAY use global
 * count, because "zero rows total" IS the intent of that assertion.
 *
 * Reason: global counts are fragile to environmental drift —
 * production data, dev seeds, bootstrap users, future migrations can
 * all change baselines without changing RLS behavior, causing false
 * failures. Fixture-scoped counts isolate the test from the
 * environment. (M0010: a 5-vs-3 false failure here when sonar-dev
 * gained two out-of-band bootstrap users is what surfaced this.)
 */

import { randomBytes } from "node:crypto";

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

  // 3b. M0011 structural check — users.onboarding_completed.
  //     information_schema is not RLS-gated and needs no fixture, so
  //     this is deterministic and environment-independent (unlike a
  //     "do the bootstrap rows read true" assertion, which would
  //     couple the test to live data — see the RLS assertions
  //     principle at the top of this file; the backfill's correctness
  //     is verified by SQL review of M0011, not by a recurring
  //     env-coupled check).
  {
    const client = await pool.connect();
    try {
      const col = await client.query(
        `SELECT data_type, is_nullable, column_default
           FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'users'
            AND column_name = 'onboarding_completed'`,
      );
      if (col.rows.length !== 1) {
        throw new Error(
          "M0011: users.onboarding_completed column is missing",
        );
      }
      const { data_type, is_nullable, column_default } = col.rows[0];
      if (data_type !== "boolean") {
        throw new Error(
          `M0011: onboarding_completed data_type=${data_type}, expected boolean`,
        );
      }
      if (is_nullable !== "NO") {
        throw new Error(
          `M0011: onboarding_completed is_nullable=${is_nullable}, expected NO`,
        );
      }
      if (!/false/.test(String(column_default))) {
        throw new Error(
          `M0011: onboarding_completed default=${column_default}, expected false`,
        );
      }
      console.log(
        "M0011 onboarding_completed OK: boolean, NOT NULL, default false",
      );
    } finally {
      client.release();
    }
  }

  // 3d. M0014 structural — new tables, columns, constraints, indexes,
  //     triggers, functions, RLS, policies. Plus the
  //     CLAUDE.md §7 "4 SECURITY DEFINER doors" invariant and the
  //     backfill validation. Everything is information_schema /
  //     pg_catalog — deterministic, no RLS gating, no fixture coupling.
  {
    const client = await pool.connect();
    try {
      // ---------- Tables ----------
      const tablesExist = await client.query(
        `SELECT table_name FROM information_schema.tables
          WHERE table_schema = 'public'
            AND table_name IN ('evaluator_role_categories', 'template_sections')
          ORDER BY table_name`,
      );
      if (tablesExist.rows.length !== 2) {
        throw new Error(
          `M0014: expected 2 new tables, got ${tablesExist.rows.length}`,
        );
      }

      // ---------- New columns on existing tables ----------
      const newCols = await client.query(
        `SELECT table_name, column_name, data_type, is_nullable, column_default
           FROM information_schema.columns
          WHERE table_schema = 'public'
            AND ((table_name = 'sections'
                  AND column_name IN ('description', 'display_order'))
              OR (table_name = 'templates'
                  AND column_name = 'description')
              OR (table_name = 'questions'
                  AND column_name = 'supports_comment'))`,
      );
      if (newCols.rows.length !== 4) {
        throw new Error(
          `M0014: expected 4 new columns, got ${newCols.rows.length}: ${JSON.stringify(newCols.rows)}`,
        );
      }
      const supportsComment = newCols.rows.find(
        (r) => r.table_name === "questions" && r.column_name === "supports_comment",
      );
      if (
        supportsComment.data_type !== "boolean" ||
        supportsComment.is_nullable !== "NO" ||
        !/true/.test(String(supportsComment.column_default))
      ) {
        throw new Error(
          `M0014: questions.supports_comment shape wrong: ${JSON.stringify(supportsComment)}`,
        );
      }
      const displayOrder = newCols.rows.find(
        (r) => r.table_name === "sections" && r.column_name === "display_order",
      );
      if (
        displayOrder.data_type !== "integer" ||
        displayOrder.is_nullable !== "NO" ||
        !/0/.test(String(displayOrder.column_default))
      ) {
        throw new Error(
          `M0014: sections.display_order shape wrong: ${JSON.stringify(displayOrder)}`,
        );
      }

      // ---------- Constraints by name ----------
      const expectedConstraints = [
        "evaluator_role_categories_company_id_slug_unique",
        "evaluator_role_categories_hierarchy_level_non_negative",
        "evaluator_role_categories_system_always_active",
        "sections_company_id_name_unique",
        "templates_company_id_name_unique",
        "sections_name_not_empty",
        "templates_name_not_empty",
        "questions_text_not_empty",
        "template_sections_template_id_section_id_pk",
      ];
      const constraints = await client.query(
        `SELECT constraint_name FROM information_schema.table_constraints
          WHERE table_schema = 'public' AND constraint_name = ANY($1)`,
        [expectedConstraints],
      );
      const foundConstraints = new Set(
        constraints.rows.map((r) => r.constraint_name),
      );
      for (const c of expectedConstraints) {
        if (!foundConstraints.has(c)) {
          throw new Error(`M0014: constraint '${c}' missing`);
        }
      }

      // ---------- Indexes ----------
      const expectedIndexes = [
        "evaluator_role_categories_company_id_idx",
        "evaluator_role_categories_company_hierarchy_idx",
      ];
      const indexes = await client.query(
        `SELECT indexname FROM pg_indexes
          WHERE schemaname = 'public' AND indexname = ANY($1)`,
        [expectedIndexes],
      );
      if (indexes.rows.length !== expectedIndexes.length) {
        throw new Error(
          `M0014: expected ${expectedIndexes.length} indexes, got ${indexes.rows.length}`,
        );
      }

      // ---------- Triggers ----------
      const expectedTriggers = [
        "evaluator_role_categories_set_updated_at",
        "evaluator_role_categories_prevent_system_delete",
        "companies_seed_evaluator_role_categories",
      ];
      const triggers = await client.query(
        `SELECT DISTINCT trigger_name FROM information_schema.triggers
          WHERE trigger_schema = 'public' AND trigger_name = ANY($1)`,
        [expectedTriggers],
      );
      if (triggers.rows.length !== expectedTriggers.length) {
        throw new Error(
          `M0014: expected ${expectedTriggers.length} triggers, got ${triggers.rows.length}`,
        );
      }

      // ---------- New functions: all SECURITY INVOKER ----------
      const expectedFunctions = [
        "seed_default_evaluator_role_categories",
        "seed_evaluator_role_categories_for_company",
        "prevent_system_evaluator_role_category_delete",
      ];
      const functions = await client.query(
        `SELECT proname, prosecdef FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND proname = ANY($1)
           ORDER BY proname`,
        [expectedFunctions],
      );
      if (functions.rows.length !== expectedFunctions.length) {
        throw new Error(
          `M0014: expected ${expectedFunctions.length} new functions, got ${functions.rows.length}`,
        );
      }
      for (const f of functions.rows) {
        if (f.prosecdef !== false) {
          throw new Error(
            `M0014: function '${f.proname}' has prosecdef=${f.prosecdef} (expected false / SECURITY INVOKER — see CLAUDE.md §7 "5 doors" invariant)`,
          );
        }
      }

      // ---------- The "5 doors" invariant (CLAUDE.md §7) ----------
      //   The codebase MUST have exactly five SECURITY DEFINER functions:
      //   find_user_for_login (M0007), find_session_user (M0009),
      //   consume_onboarding_token (M0010), create_onboarding_token
      //   (M0012), peek_onboarding_token (M0036 — architectural review
      //   2026-06-12). A 6th appearing without architectural review is
      //   a commit-time bug; this assertion catches it.
      const definers = await client.query(
        `SELECT proname FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.prosecdef = true
           ORDER BY proname`,
      );
      const EXPECTED_DEFINERS = [
        "consume_onboarding_token",
        "create_onboarding_token",
        "find_session_user",
        "find_user_for_login",
        "peek_onboarding_token",
      ];
      const actualDefiners = definers.rows.map((r) => r.proname);
      if (
        actualDefiners.length !== EXPECTED_DEFINERS.length ||
        !EXPECTED_DEFINERS.every((d) => actualDefiners.includes(d))
      ) {
        throw new Error(
          `CLAUDE.md §7 "5 doors" invariant broken: SECURITY DEFINER set is ${JSON.stringify(actualDefiners)}, expected ${JSON.stringify(EXPECTED_DEFINERS)}`,
        );
      }

      // ---------- RLS enabled + forced on both new tables ----------
      const rls = await client.query(
        `SELECT relname, relrowsecurity, relforcerowsecurity
           FROM pg_class
          WHERE relname IN ('evaluator_role_categories', 'template_sections')
            AND relnamespace = 'public'::regnamespace
          ORDER BY relname`,
      );
      if (rls.rows.length !== 2) {
        throw new Error("M0014: pg_class for new tables missing");
      }
      for (const r of rls.rows) {
        if (r.relrowsecurity !== true || r.relforcerowsecurity !== true) {
          throw new Error(
            `M0014: ${r.relname} has enable=${r.relrowsecurity} force=${r.relforcerowsecurity} (both must be true — CLAUDE.md §7)`,
          );
        }
      }

      // ---------- 6 policies (3 per new table) ----------
      const policies = await client.query(
        `SELECT tablename, policyname FROM pg_policies
          WHERE schemaname = 'public'
            AND tablename IN ('evaluator_role_categories', 'template_sections')`,
      );
      if (policies.rows.length !== 6) {
        throw new Error(
          `M0014: expected 6 policies (3 per new table), got ${policies.rows.length}`,
        );
      }

      // ---------- Backfill validation ----------
      //   Every existing company has the 6 system categories
      //   (feedback_owner/self/subordinate/peer/leader/manager) at
      //   hierarchy_levels [0, 0, 10, 20, 30, 40] — M0024 added
      //   `subordinate`/"Liderados" and re-leveled the non-self defaults;
      //   M0043 added the structural `feedback_owner` at level 0. Set super_admin context to
      //   bypass per-company RLS for this aggregate read; ROLLBACK at
      //   the end so the session var doesn't leak to subsequent checks.
      await client.query("BEGIN");
      try {
        await client.query(
          "SELECT set_config('app.current_user_role', 'super_admin', true)",
        );
        const backfill = await client.query(
          `SELECT c.id::text AS company_id,
                  COUNT(erc.id) FILTER (WHERE erc.is_system = true)::int AS sys,
                  ARRAY_AGG(erc.hierarchy_level ORDER BY erc.hierarchy_level, erc.slug)
                    FILTER (WHERE erc.is_system = true) AS levels,
                  ARRAY_AGG(erc.slug ORDER BY erc.hierarchy_level, erc.slug)
                    FILTER (WHERE erc.is_system = true) AS slugs
             FROM companies c
             LEFT JOIN evaluator_role_categories erc ON erc.company_id = c.id
            GROUP BY c.id`,
        );
        const EXPECTED_LEVELS = [0, 0, 10, 20, 30, 40];
        const EXPECTED_SLUGS = [
          "feedback_owner",
          "self",
          "subordinate",
          "peer",
          "leader",
          "manager",
        ];
        for (const row of backfill.rows) {
          if (row.sys !== 6) {
            throw new Error(
              `M0024/M0043 backfill: company ${row.company_id} has ${row.sys} system categories (expected 6)`,
            );
          }
          if (
            !Array.isArray(row.levels) ||
            row.levels.length !== EXPECTED_LEVELS.length ||
            !EXPECTED_LEVELS.every((lvl, i) => row.levels[i] === lvl)
          ) {
            throw new Error(
              `M0024/M0043 backfill: company ${row.company_id} hierarchy_levels=${JSON.stringify(row.levels)} (expected [0, 0, 10, 20, 30, 40])`,
            );
          }
          if (
            !Array.isArray(row.slugs) ||
            row.slugs.length !== EXPECTED_SLUGS.length ||
            !EXPECTED_SLUGS.every((slug, i) => row.slugs[i] === slug)
          ) {
            throw new Error(
              `M0024 backfill: company ${row.company_id} system slugs (by level)=${JSON.stringify(row.slugs)} (expected ${JSON.stringify(EXPECTED_SLUGS)})`,
            );
          }
        }
        console.log(
          `M0014/M0024 structural OK: 2 new tables, 4 new columns, ${expectedConstraints.length} new constraints, ${expectedIndexes.length} indexes, ${expectedTriggers.length} triggers, 3 SECURITY INVOKER functions, 6 policies, RLS forced; "5 doors" invariant intact; backfill = ${backfill.rows.length} companies × 6 system categories (feedback_owner/self/subordinate/peer/leader/manager) at [0, 0, 10, 20, 30, 40]`,
        );
      } finally {
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  }

  // 3e. M0015 structural — cycles + 5 snapshot tables, 6 functions
  //     (all SECURITY INVOKER), 9 triggers (including numeric-prefix
  //     ordering on cycles BEFORE UPDATE), 18 policies, RLS forced,
  //     "5 doors" invariant still 4.
  {
    const client = await pool.connect();
    try {
      // ---------- 6 new tables ----------
      const tables = await client.query(
        `SELECT table_name FROM information_schema.tables
          WHERE table_schema = 'public'
            AND table_name IN (
              'cycles',
              'cycle_snapshot_sections',
              'cycle_snapshot_questions',
              'cycle_snapshot_templates',
              'cycle_snapshot_template_sections'
            )`,
        // cycle_snapshot_template_questions was M0015's 6th table and
        // was dropped in M0019 (composition simplified to template →
        // sections with weight; per-template question selection
        // removed).
      );
      if (tables.rows.length !== 5) {
        throw new Error(
          `M0015: expected 5 cycle/snapshot tables (post-M0019), got ${tables.rows.length}`,
        );
      }

      // ---------- cycles CHECK constraints (7) ----------
      const cycleChecks = [
        "cycles_status_valid",
        "cycles_evaluation_period_ordered",
        "cycles_response_window_ordered",
        "cycles_response_after_evaluation",
        "cycles_name_not_empty",
        "cycles_activated_at_consistent",
        "cycles_closed_at_consistent",
      ];
      const checks = await client.query(
        `SELECT constraint_name FROM information_schema.table_constraints
          WHERE table_schema = 'public' AND constraint_type = 'CHECK'
            AND constraint_name = ANY($1)`,
        [cycleChecks],
      );
      if (checks.rows.length !== cycleChecks.length) {
        const found = new Set(checks.rows.map((r) => r.constraint_name));
        const missing = cycleChecks.filter((c) => !found.has(c));
        throw new Error(
          `M0015: cycles CHECK constraints missing: ${JSON.stringify(missing)}`,
        );
      }

      // ---------- 6 new functions, all SECURITY INVOKER ----------
      const newFunctions = [
        "create_cycle_snapshot",
        "validate_cycle_status_transition",
        "set_cycle_transition_timestamps",
        "trigger_create_cycle_snapshot",
        "reject_snapshot_mutation",
        "cycle_run_daily",
      ];
      const functions = await client.query(
        `SELECT proname, prosecdef FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND proname = ANY($1)
           ORDER BY proname`,
        [newFunctions],
      );
      if (functions.rows.length !== newFunctions.length) {
        const found = new Set(functions.rows.map((r) => r.proname));
        const missing = newFunctions.filter((f) => !found.has(f));
        throw new Error(
          `M0015: functions missing: ${JSON.stringify(missing)}`,
        );
      }
      for (const f of functions.rows) {
        if (f.prosecdef !== false) {
          throw new Error(
            `M0015: ${f.proname} has prosecdef=${f.prosecdef} (expected false / INVOKER)`,
          );
        }
      }

      // ---------- "5 doors" invariant still intact ----------
      const definers = await client.query(
        `SELECT proname FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.prosecdef = true`,
      );
      if (definers.rows.length !== 5) {
        throw new Error(
          `CLAUDE.md §7 "5 doors" invariant broken: ${definers.rows.length} SECURITY DEFINER functions (expected 5)`,
        );
      }

      // ---------- 8 new triggers (3 numeric BEFORE on cycles +
      //            1 AFTER on cycles + 4 reject on snapshot tables) ----------
      // M0019 dropped trg_cycle_snapshot_template_questions_reject_mutation
      // when its parent table was removed.
      const expectedTriggers = [
        "trg_cycles_01_validate_status_transition",
        "trg_cycles_02_set_transition_timestamps",
        "trg_cycles_03_set_updated_at",
        "trg_cycles_create_snapshot_on_activate",
        "trg_cycle_snapshot_sections_reject_mutation",
        "trg_cycle_snapshot_questions_reject_mutation",
        "trg_cycle_snapshot_templates_reject_mutation",
        "trg_cycle_snapshot_template_sections_reject_mutation",
      ];
      const triggers = await client.query(
        `SELECT DISTINCT trigger_name FROM information_schema.triggers
          WHERE trigger_schema = 'public' AND trigger_name = ANY($1)`,
        [expectedTriggers],
      );
      if (triggers.rows.length !== expectedTriggers.length) {
        const found = new Set(triggers.rows.map((r) => r.trigger_name));
        const missing = expectedTriggers.filter((t) => !found.has(t));
        throw new Error(
          `M0015: triggers missing: ${JSON.stringify(missing)}`,
        );
      }

      // ---------- RLS enabled + forced on all 6 new tables ----------
      const rls = await client.query(
        `SELECT relname, relrowsecurity, relforcerowsecurity
           FROM pg_class
          WHERE relname IN (
            'cycles', 'cycle_snapshot_sections', 'cycle_snapshot_questions',
            'cycle_snapshot_templates', 'cycle_snapshot_template_sections'
          ) AND relnamespace = 'public'::regnamespace`,
      );
      // M0019 dropped cycle_snapshot_template_questions → 5 tables remain.
      if (rls.rows.length !== 5) {
        throw new Error("M0015: pg_class missing rows for new tables");
      }
      for (const r of rls.rows) {
        if (r.relrowsecurity !== true || r.relforcerowsecurity !== true) {
          throw new Error(
            `M0015: ${r.relname} rls=${r.relrowsecurity} force=${r.relforcerowsecurity} (both required)`,
          );
        }
      }

      // ---------- 15 policies (3 per × 5 tables; M0019 dropped the
      //            6th table with its 3 policies) ----------
      const policies = await client.query(
        `SELECT COUNT(*)::int AS n FROM pg_policies
          WHERE schemaname = 'public'
            AND tablename IN (
              'cycles', 'cycle_snapshot_sections', 'cycle_snapshot_questions',
              'cycle_snapshot_templates', 'cycle_snapshot_template_sections'
            )`,
      );
      if (policies.rows[0].n !== 15) {
        throw new Error(
          `M0015: expected 15 policies (post-M0019), got ${policies.rows[0].n}`,
        );
      }

      console.log(
        `M0015 structural OK: 5 cycle/snapshot tables (post-M0019), ${cycleChecks.length} cycle CHECKs, ${newFunctions.length} SECURITY INVOKER functions, ${expectedTriggers.length} triggers, RLS forced on all 5, 15 policies; "5 doors" invariant intact`,
      );
    } finally {
      client.release();
    }
  }

  // 3f. M0016 structural — cycle_assignments table + has_self_assessment
  //     column on cycles, 5 INVOKER functions, 5 triggers (4 numeric
  //     BEFORE UPDATE/INSERT + 1 BEFORE DELETE), 3 policies, RLS forced,
  //     "5 doors" invariant still 4.
  {
    const client = await pool.connect();
    try {
      // ---------- has_self_assessment column ----------
      const hsa = await client.query(
        `SELECT data_type, is_nullable, column_default
           FROM information_schema.columns
          WHERE table_schema='public' AND table_name='cycles'
            AND column_name='has_self_assessment'`,
      );
      if (
        hsa.rows.length !== 1 ||
        hsa.rows[0].data_type !== "boolean" ||
        hsa.rows[0].is_nullable !== "NO" ||
        !/true/.test(String(hsa.rows[0].column_default))
      ) {
        throw new Error(
          `M0016: cycles.has_self_assessment shape wrong: ${JSON.stringify(hsa.rows[0])}`,
        );
      }

      // ---------- cycle_assignments table ----------
      const ca = await client.query(
        `SELECT table_name FROM information_schema.tables
          WHERE table_schema='public' AND table_name='cycle_assignments'`,
      );
      if (ca.rows.length !== 1) {
        throw new Error("M0016: cycle_assignments table missing");
      }

      // ---------- 5 new functions, all SECURITY INVOKER ----------
      const m16Functions = [
        "validate_cycle_assignment",
        "protect_cycle_assignments_member_columns",
        "set_cycle_assignment_completed_at",
        "reject_member_delete_assignment",
        "populate_cycle_self_assignments",
      ];
      const fns = await client.query(
        `SELECT proname, prosecdef FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname='public' AND proname = ANY($1)`,
        [m16Functions],
      );
      if (fns.rows.length !== m16Functions.length) {
        const found = new Set(fns.rows.map((r) => r.proname));
        const missing = m16Functions.filter((f) => !found.has(f));
        throw new Error(`M0016: functions missing: ${JSON.stringify(missing)}`);
      }
      for (const f of fns.rows) {
        if (f.prosecdef !== false) {
          throw new Error(
            `M0016: ${f.proname} prosecdef=${f.prosecdef} (expected false / INVOKER)`,
          );
        }
      }

      // ---------- "5 doors" invariant still intact ----------
      const def = await client.query(
        `SELECT count(*)::int AS n FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname='public' AND p.prosecdef=true`,
      );
      if (def.rows[0].n !== 5) {
        throw new Error(
          `M0016: SECURITY DEFINER count=${def.rows[0].n} (expected 5 — CLAUDE.md §7 invariant)`,
        );
      }

      // ---------- 5 new triggers on cycle_assignments ----------
      const m16Triggers = [
        "trg_cycle_assignments_01_validate_invariants",
        "trg_cycle_assignments_02_protect_member_columns",
        "trg_cycle_assignments_03_set_completed_at",
        "trg_cycle_assignments_04_set_updated_at",
        "trg_cycle_assignments_reject_member_delete",
      ];
      const trgs = await client.query(
        `SELECT DISTINCT trigger_name FROM information_schema.triggers
          WHERE trigger_schema='public' AND trigger_name = ANY($1)`,
        [m16Triggers],
      );
      if (trgs.rows.length !== m16Triggers.length) {
        const found = new Set(trgs.rows.map((r) => r.trigger_name));
        const missing = m16Triggers.filter((t) => !found.has(t));
        throw new Error(`M0016: triggers missing: ${JSON.stringify(missing)}`);
      }

      // ---------- RLS enabled + forced ----------
      const rls = await client.query(
        `SELECT relrowsecurity, relforcerowsecurity FROM pg_class
          WHERE relname='cycle_assignments' AND relnamespace='public'::regnamespace`,
      );
      if (
        rls.rows.length !== 1 ||
        rls.rows[0].relrowsecurity !== true ||
        rls.rows[0].relforcerowsecurity !== true
      ) {
        throw new Error("M0016: cycle_assignments RLS not enabled+forced");
      }

      // ---------- 3 policies ----------
      const pols = await client.query(
        `SELECT count(*)::int AS n FROM pg_policies
          WHERE schemaname='public' AND tablename='cycle_assignments'`,
      );
      if (pols.rows[0].n !== 3) {
        throw new Error(
          `M0016: expected 3 policies on cycle_assignments, got ${pols.rows[0].n}`,
        );
      }

      console.log(
        `M0016 structural OK: cycle_assignments table + has_self_assessment col, ${m16Functions.length} SECURITY INVOKER functions, ${m16Triggers.length} triggers, RLS forced, 3 policies; "5 doors" invariant intact`,
      );
    } finally {
      client.release();
    }
  }

  // 3g. M0017 structural — pending_submissions + responses, 1
  //     INVOKER function (reject_responses_mutation), 2 triggers,
  //     RLS forced, 2+3 policies. M0023 dropped the SQL cascade +
  //     shuffle functions (compute_cascade_for_evaluatee,
  //     shuffle_pending_to_responses) — that logic moved to TS
  //     (simulateGrouping, vitest-guarded) + the Node shuffle worker.
  {
    const client = await pool.connect();
    try {
      const tables = await client.query(
        `SELECT table_name FROM information_schema.tables
          WHERE table_schema='public'
            AND table_name IN ('pending_submissions', 'responses')`,
      );
      if (tables.rows.length !== 2) {
        throw new Error(
          `M0017: expected 2 new tables, got ${tables.rows.length}`,
        );
      }

      const m17Functions = ["reject_responses_mutation"];
      const fns = await client.query(
        `SELECT proname, prosecdef FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname='public' AND proname = ANY($1)`,
        [m17Functions],
      );
      if (fns.rows.length !== m17Functions.length) {
        const found = new Set(fns.rows.map((r) => r.proname));
        const missing = m17Functions.filter((f) => !found.has(f));
        throw new Error(`M0017: functions missing: ${JSON.stringify(missing)}`);
      }
      for (const f of fns.rows) {
        if (f.prosecdef !== false) {
          throw new Error(
            `M0017: ${f.proname} prosecdef=${f.prosecdef} (expected INVOKER)`,
          );
        }
      }

      const def = await client.query(
        `SELECT count(*)::int AS n FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname='public' AND p.prosecdef=true`,
      );
      if (def.rows[0].n !== 5) {
        throw new Error(
          `M0017: SECURITY DEFINER count=${def.rows[0].n} (expected 5 — CLAUDE.md §7)`,
        );
      }

      const m17Triggers = [
        "trg_responses_reject_update",
        "trg_responses_reject_delete",
      ];
      const trgs = await client.query(
        `SELECT DISTINCT trigger_name FROM information_schema.triggers
          WHERE trigger_schema='public' AND trigger_name = ANY($1)`,
        [m17Triggers],
      );
      if (trgs.rows.length !== m17Triggers.length) {
        const found = new Set(trgs.rows.map((r) => r.trigger_name));
        const missing = m17Triggers.filter((t) => !found.has(t));
        throw new Error(`M0017: triggers missing: ${JSON.stringify(missing)}`);
      }

      const rls = await client.query(
        `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
          WHERE relname IN ('pending_submissions', 'responses')
            AND relnamespace='public'::regnamespace`,
      );
      if (rls.rows.length !== 2) {
        throw new Error("M0017: pg_class rows missing");
      }
      for (const r of rls.rows) {
        if (r.relrowsecurity !== true || r.relforcerowsecurity !== true) {
          throw new Error(
            `M0017: ${r.relname} rls=${r.relrowsecurity} force=${r.relforcerowsecurity}`,
          );
        }
      }

      // M0030 added pending_submissions_admin_insert (admins are cycle
      // participants too), so the count is 3: super_admin ALL + member INSERT +
      // admin INSERT. Verify the admin policy by name too — a bare count would
      // pass if the admin policy were dropped and some other policy added.
      const pPending = await client.query(
        `SELECT policyname FROM pg_policies
          WHERE schemaname='public' AND tablename='pending_submissions'`,
      );
      if (pPending.rows.length !== 3) {
        throw new Error(
          `M0017+M0030: expected 3 policies on pending_submissions, got ${pPending.rows.length}`,
        );
      }
      if (
        !pPending.rows.some(
          (r) => r.policyname === "pending_submissions_admin_insert",
        )
      ) {
        throw new Error(
          "M0030: pending_submissions_admin_insert policy missing",
        );
      }
      const pResponses = await client.query(
        `SELECT count(*)::int AS n FROM pg_policies
          WHERE schemaname='public' AND tablename='responses'`,
      );
      // super_admin + admin + member evaluatee (M0016) + feedback owner (M0042).
      if (pResponses.rows[0].n !== 4) {
        throw new Error(
          `M0017+M0042: expected 4 policies on responses, got ${pResponses.rows[0].n}`,
        );
      }

      console.log(
        `M0017 structural OK: 2 new tables, 1 INVOKER function, 2 triggers, RLS forced, 3+4 policies (pending +M0030 admin INSERT; responses +M0042 feedback owner); M0023 retired the SQL cascade/shuffle (now TS + worker); "5 doors" invariant intact`,
      );
    } finally {
      client.release();
    }
  }

  // 3h. M0018 structural — questions.display_order + 400-char cap.
  {
    const client = await pool.connect();
    try {
      const col = await client.query(
        `SELECT column_default, is_nullable, data_type
           FROM information_schema.columns
          WHERE table_schema='public' AND table_name='questions'
            AND column_name='display_order'`,
      );
      if (col.rows.length !== 1) {
        throw new Error("M0018: questions.display_order column missing");
      }
      if (!String(col.rows[0].column_default ?? "").includes("100")) {
        throw new Error(
          `M0018: display_order default is ${col.rows[0].column_default} (expected 100)`,
        );
      }
      if (col.rows[0].is_nullable !== "NO") {
        throw new Error("M0018: display_order must be NOT NULL");
      }

      const chk = await client.query(
        `SELECT 1 FROM pg_constraint WHERE conname='questions_text_max_length'`,
      );
      if (chk.rows.length !== 1) {
        throw new Error("M0018: questions_text_max_length CHECK missing");
      }

      const idx = await client.query(
        `SELECT 1 FROM pg_indexes
          WHERE schemaname='public'
            AND indexname='questions_section_id_display_order_idx'`,
      );
      if (idx.rows.length !== 1) {
        throw new Error(
          "M0018: questions_section_id_display_order_idx index missing",
        );
      }

      const def = await client.query(
        `SELECT count(*)::int AS n FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname='public' AND p.prosecdef=true`,
      );
      if (def.rows[0].n !== 5) {
        throw new Error(
          `M0018: SECURITY DEFINER count=${def.rows[0].n} (expected 5 — CLAUDE.md §7)`,
        );
      }

      console.log(
        `M0018 structural OK: questions.display_order DEFAULT 100 NOT NULL, questions_text_max_length CHECK, section_id+display_order index present; "5 doors" invariant intact`,
      );
    } finally {
      client.release();
    }
  }

  // 3i. M0025 structural — scales catalog: function-based 5-label CHECK,
  //     view-only system locks, RLS forced with EXACTLY 2 policies (no
  //     member policy, by design — members read the frozen cycles.scale_labels
  //     from M0026, never this live table), seed trigger + backfill. A
  //     behavioral mini-suite (super_admin txn, ROLLBACK) proves the CHECK
  //     and the system locks are structural, not decorative.
  {
    const client = await pool.connect();
    try {
      // ---------- table + labels column is an array ----------
      const labelsCol = await client.query(
        `SELECT data_type FROM information_schema.columns
          WHERE table_schema='public' AND table_name='scales'
            AND column_name='labels'`,
      );
      if (labelsCol.rows.length !== 1 || labelsCol.rows[0].data_type !== "ARRAY") {
        throw new Error(
          `M0025: scales.labels missing or not ARRAY: ${JSON.stringify(labelsCol.rows)}`,
        );
      }

      // ---------- constraints (incl. the function-based labels CHECK) ----------
      const expectedConstraints = [
        "scales_company_id_name_unique",
        "scales_name_not_empty",
        "scales_system_always_active",
        "scales_labels_valid",
      ];
      const constraints = await client.query(
        `SELECT constraint_name FROM information_schema.table_constraints
          WHERE table_schema='public' AND constraint_name = ANY($1)`,
        [expectedConstraints],
      );
      const foundConstraints = new Set(
        constraints.rows.map((r) => r.constraint_name),
      );
      for (const c of expectedConstraints) {
        if (!foundConstraints.has(c)) {
          throw new Error(`M0025: constraint '${c}' missing`);
        }
      }

      // ---------- index ----------
      const idx = await client.query(
        `SELECT 1 FROM pg_indexes
          WHERE schemaname='public' AND indexname='scales_company_id_idx'`,
      );
      if (idx.rows.length !== 1) {
        throw new Error("M0025: scales_company_id_idx index missing");
      }

      // ---------- triggers ----------
      const expectedTriggers = [
        "scales_set_updated_at",
        "scales_prevent_system_delete",
        "companies_seed_scales",
      ];
      const triggers = await client.query(
        `SELECT DISTINCT trigger_name FROM information_schema.triggers
          WHERE trigger_schema='public' AND trigger_name = ANY($1)`,
        [expectedTriggers],
      );
      if (triggers.rows.length !== expectedTriggers.length) {
        const found = new Set(triggers.rows.map((r) => r.trigger_name));
        throw new Error(
          `M0025: triggers missing: ${JSON.stringify(expectedTriggers.filter((t) => !found.has(t)))}`,
        );
      }

      // ---------- 4 new functions, all SECURITY INVOKER ----------
      const expectedFunctions = [
        "scale_labels_valid",
        "prevent_system_scale_delete",
        "seed_default_scales",
        "seed_scales_for_company",
      ];
      const functions = await client.query(
        `SELECT proname, prosecdef FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname='public' AND proname = ANY($1)`,
        [expectedFunctions],
      );
      if (functions.rows.length !== expectedFunctions.length) {
        const found = new Set(functions.rows.map((r) => r.proname));
        throw new Error(
          `M0025: functions missing: ${JSON.stringify(expectedFunctions.filter((f) => !found.has(f)))}`,
        );
      }
      for (const f of functions.rows) {
        if (f.prosecdef !== false) {
          throw new Error(
            `M0025: function '${f.proname}' prosecdef=${f.prosecdef} (expected false / SECURITY INVOKER — CLAUDE.md §7 "5 doors")`,
          );
        }
      }

      // ---------- "5 doors" invariant still intact ----------
      const def = await client.query(
        `SELECT count(*)::int AS n FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname='public' AND p.prosecdef=true`,
      );
      if (def.rows[0].n !== 5) {
        throw new Error(
          `M0025: SECURITY DEFINER count=${def.rows[0].n} (expected 5 — CLAUDE.md §7)`,
        );
      }

      // ---------- RLS enabled + forced ----------
      const rls = await client.query(
        `SELECT relrowsecurity, relforcerowsecurity FROM pg_class
          WHERE relname='scales' AND relnamespace='public'::regnamespace`,
      );
      if (
        rls.rows.length !== 1 ||
        rls.rows[0].relrowsecurity !== true ||
        rls.rows[0].relforcerowsecurity !== true
      ) {
        throw new Error("M0025: scales RLS not enabled+forced");
      }

      // ---------- exactly 2 policies (no member policy by design) ----------
      const pols = await client.query(
        `SELECT policyname FROM pg_policies
          WHERE schemaname='public' AND tablename='scales'`,
      );
      if (pols.rows.length !== 2) {
        throw new Error(
          `M0025: expected 2 policies on scales (super_admin + admin, NO member), got ${pols.rows.length}: ${JSON.stringify(pols.rows.map((r) => r.policyname))}`,
        );
      }

      // ---------- backfill + behavioral (super_admin txn, ROLLBACK) ----------
      await client.query("BEGIN");
      try {
        await client.query(
          "SELECT set_config('app.current_user_role', 'super_admin', true)",
        );

        // Backfill: every company has exactly 3 system scales, 5 labels each.
        const backfill = await client.query(
          `SELECT c.id::text AS company_id,
                  COUNT(s.id) FILTER (WHERE s.is_system)::int AS sys,
                  ARRAY_AGG(s.name ORDER BY s.name)
                    FILTER (WHERE s.is_system) AS names,
                  bool_and(cardinality(s.labels) = 5)
                    FILTER (WHERE s.is_system) AS all_five
             FROM companies c
             LEFT JOIN scales s ON s.company_id = c.id
            GROUP BY c.id`,
        );
        const EXPECTED_NAMES = ["Concordância", "Frequência", "Satisfação"];
        for (const row of backfill.rows) {
          if (row.sys !== 3) {
            throw new Error(
              `M0025 backfill: company ${row.company_id} has ${row.sys} system scales (expected 3)`,
            );
          }
          const names = [...(row.names ?? [])];
          if (
            names.length !== 3 ||
            !EXPECTED_NAMES.every((n) => names.includes(n))
          ) {
            throw new Error(
              `M0025 backfill: company ${row.company_id} system scale names=${JSON.stringify(row.names)} (expected ${JSON.stringify(EXPECTED_NAMES)})`,
            );
          }
          if (row.all_five !== true) {
            throw new Error(
              `M0025 backfill: company ${row.company_id} has a system scale without exactly 5 labels`,
            );
          }
        }

        // Behavioral: a real company exercises the CHECK + the system locks.
        const anyCompany = await client.query(
          "SELECT id FROM companies LIMIT 1",
        );
        if (anyCompany.rows.length === 1) {
          const cid = anyCompany.rows[0].id;

          // 5-label CHECK: a 4-label custom is rejected.
          await client.query("SAVEPOINT m25_a");
          let fourRejected = false;
          try {
            await client.query(
              `INSERT INTO scales (company_id, name, labels)
               VALUES ($1, 'Bad4', ARRAY['a','b','c','d'])`,
              [cid],
            );
          } catch {
            fourRejected = true;
            await client.query("ROLLBACK TO SAVEPOINT m25_a");
          }
          if (!fourRejected) {
            throw new Error(
              "M0025: 4-label scale was NOT rejected by scales_labels_valid",
            );
          }

          // blank-element CHECK: a 5-label with a blank element is rejected.
          await client.query("SAVEPOINT m25_b");
          let blankRejected = false;
          try {
            await client.query(
              `INSERT INTO scales (company_id, name, labels)
               VALUES ($1, 'Bad5', ARRAY['a','b','   ','d','e'])`,
              [cid],
            );
          } catch {
            blankRejected = true;
            await client.query("ROLLBACK TO SAVEPOINT m25_b");
          }
          if (!blankRejected) {
            throw new Error(
              "M0025: 5-label scale with a blank element was NOT rejected",
            );
          }

          // A valid 5-label custom is accepted.
          await client.query(
            `INSERT INTO scales (company_id, name, labels)
             VALUES ($1, 'Custom5', ARRAY['a','b','c','d','e'])`,
            [cid],
          );

          // System soft-delete lock: UPDATE is_active=false rejected.
          await client.query("SAVEPOINT m25_c");
          let softRejected = false;
          try {
            const r = await client.query(
              `UPDATE scales SET is_active=false
                WHERE company_id=$1 AND is_system=true`,
              [cid],
            );
            if (r.rowCount === 0) softRejected = true;
          } catch {
            softRejected = true;
            await client.query("ROLLBACK TO SAVEPOINT m25_c");
          }
          if (!softRejected) {
            throw new Error(
              "M0025: soft-deleting a system scale was NOT rejected (CHECK scales_system_always_active)",
            );
          }

          // System hard-delete lock: DELETE rejected by trigger.
          await client.query("SAVEPOINT m25_d");
          let hardRejected = false;
          try {
            await client.query(
              `DELETE FROM scales WHERE company_id=$1 AND is_system=true`,
              [cid],
            );
          } catch {
            hardRejected = true;
            await client.query("ROLLBACK TO SAVEPOINT m25_d");
          }
          if (!hardRejected) {
            throw new Error(
              "M0025: hard-deleting a system scale was NOT rejected (BEFORE DELETE trigger)",
            );
          }
        }

        console.log(
          `M0025 structural OK: scales catalog, ${expectedConstraints.length} constraints (incl. function-based scales_labels_valid), ${expectedTriggers.length} triggers, ${expectedFunctions.length} SECURITY INVOKER functions, RLS forced, 2 policies (no member by design); "5 doors" invariant intact; backfill = ${backfill.rows.length} companies × 3 system scales (5 labels each); CHECK + system locks behaviorally rejected`,
        );
      } finally {
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  }

  // 3j. M0026 structural + behavioral — cycles.scale_id + frozen
  //     scale_name/scale_labels, the BEFORE-UPDATE freeze trigger
  //     (freeze_cycle_scale_on_activate), and the CHECK
  //     cycles_scale_frozen_when_active. Behavioral (super_admin txn,
  //     ROLLBACK): activating a draft WITH a scale freezes the labels;
  //     activating WITHOUT a scale is rejected.
  {
    const client = await pool.connect();
    try {
      // ---------- 3 new columns, all nullable (null while draft) ----------
      const cols = await client.query(
        `SELECT column_name, data_type, is_nullable
           FROM information_schema.columns
          WHERE table_schema='public' AND table_name='cycles'
            AND column_name IN ('scale_id','scale_name','scale_labels')`,
      );
      if (cols.rows.length !== 3) {
        throw new Error(
          `M0026: expected 3 new cycles columns, got ${cols.rows.length}: ${JSON.stringify(cols.rows.map((r) => r.column_name))}`,
        );
      }
      const labelsCol = cols.rows.find((r) => r.column_name === "scale_labels");
      if (labelsCol.data_type !== "ARRAY") {
        throw new Error(
          `M0026: cycles.scale_labels data_type=${labelsCol.data_type} (expected ARRAY)`,
        );
      }
      for (const r of cols.rows) {
        if (r.is_nullable !== "YES") {
          throw new Error(
            `M0026: cycles.${r.column_name} is_nullable=${r.is_nullable} (expected YES — frozen at activation, null while draft)`,
          );
        }
      }

      // ---------- FK + CHECK ----------
      const fk = await client.query(
        `SELECT 1 FROM information_schema.table_constraints
          WHERE table_schema='public'
            AND constraint_name='cycles_scale_id_scales_id_fk'`,
      );
      if (fk.rows.length !== 1) {
        throw new Error("M0026: FK cycles_scale_id_scales_id_fk missing");
      }
      const chk = await client.query(
        `SELECT 1 FROM information_schema.table_constraints
          WHERE table_schema='public' AND constraint_type='CHECK'
            AND constraint_name='cycles_scale_frozen_when_active'`,
      );
      if (chk.rows.length !== 1) {
        throw new Error("M0026: CHECK cycles_scale_frozen_when_active missing");
      }

      // ---------- freeze function (INVOKER) + trigger ----------
      const fn = await client.query(
        `SELECT prosecdef FROM pg_proc p
            JOIN pg_namespace n ON n.oid=p.pronamespace
           WHERE n.nspname='public' AND proname='freeze_cycle_scale_on_activate'`,
      );
      if (fn.rows.length !== 1) {
        throw new Error("M0026: function freeze_cycle_scale_on_activate missing");
      }
      if (fn.rows[0].prosecdef !== false) {
        throw new Error(
          `M0026: freeze_cycle_scale_on_activate prosecdef=${fn.rows[0].prosecdef} (expected false / INVOKER)`,
        );
      }
      const trg = await client.query(
        `SELECT 1 FROM information_schema.triggers
          WHERE trigger_schema='public'
            AND trigger_name='trg_cycles_02b_freeze_scale'`,
      );
      if (trg.rows.length < 1) {
        throw new Error("M0026: trigger trg_cycles_02b_freeze_scale missing");
      }

      // ---------- "5 doors" invariant still intact ----------
      const def = await client.query(
        `SELECT count(*)::int AS n FROM pg_proc p
            JOIN pg_namespace n ON n.oid=p.pronamespace
           WHERE n.nspname='public' AND p.prosecdef=true`,
      );
      if (def.rows[0].n !== 5) {
        throw new Error(
          `M0026: SECURITY DEFINER count=${def.rows[0].n} (expected 5 — CLAUDE.md §7)`,
        );
      }

      // ---------- behavioral (super_admin txn, ROLLBACK) ----------
      await client.query("BEGIN");
      try {
        await client.query(
          "SELECT set_config('app.current_user_role', 'super_admin', true)",
        );
        const co = await client.query(
          `SELECT c.id AS company_id, s.id AS scale_id
             FROM companies c
             JOIN scales s ON s.company_id=c.id
               AND s.name='Concordância' AND s.is_system=true
            LIMIT 1`,
        );
        if (co.rows.length === 1) {
          const { company_id, scale_id } = co.rows[0];

          // Activate a draft WITH a scale → labels freeze on the cycle row.
          const ins = await client.query(
            `INSERT INTO cycles (company_id, name, status,
                evaluation_period_start, evaluation_period_end,
                response_window_start, response_window_end, scale_id)
             VALUES ($1, 'M0026 freeze test', 'draft',
                now() - interval '20 days', now() - interval '10 days',
                now() - interval '5 days',  now() + interval '5 days', $2)
             RETURNING id`,
            [company_id, scale_id],
          );
          const cycleId = ins.rows[0].id;
          await client.query(`UPDATE cycles SET status='active' WHERE id=$1`, [
            cycleId,
          ]);
          const frozen = await client.query(
            `SELECT scale_name, cardinality(scale_labels) AS n
               FROM cycles WHERE id=$1`,
            [cycleId],
          );
          if (
            frozen.rows[0].scale_name !== "Concordância" ||
            frozen.rows[0].n !== 5
          ) {
            throw new Error(
              `M0026: freeze failed — scale_name=${frozen.rows[0].scale_name}, labels=${frozen.rows[0].n} (expected Concordância / 5)`,
            );
          }

          // Activating a draft WITHOUT a scale is rejected by the trigger.
          const ins2 = await client.query(
            `INSERT INTO cycles (company_id, name, status,
                evaluation_period_start, evaluation_period_end,
                response_window_start, response_window_end)
             VALUES ($1, 'M0026 no-scale test', 'draft',
                now() - interval '20 days', now() - interval '10 days',
                now() - interval '5 days',  now() + interval '5 days')
             RETURNING id`,
            [company_id],
          );
          await client.query("SAVEPOINT m26_noscale");
          let noScaleRejected = false;
          try {
            await client.query(
              `UPDATE cycles SET status='active' WHERE id=$1`,
              [ins2.rows[0].id],
            );
          } catch {
            noScaleRejected = true;
            await client.query("ROLLBACK TO SAVEPOINT m26_noscale");
          }
          if (!noScaleRejected) {
            throw new Error(
              "M0026: activating a cycle with scale_id=NULL was NOT rejected",
            );
          }

          console.log(
            'M0026 structural OK: cycles.scale_id + frozen scale_name/scale_labels, FK + CHECK cycles_scale_frozen_when_active, freeze trigger (INVOKER); "5 doors" intact; behavioral: draft→active froze Concordância (5 labels), activation without a scale rejected',
          );
        } else {
          console.log(
            'M0026 structural OK: columns + FK + CHECK + freeze trigger present; "5 doors" intact (behavioral skipped — no company fixture)',
          );
        }
      } finally {
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  }

  // 3k. M0027 structural — cycles.last_reminded_at (reminder cron throttle).
  {
    const client = await pool.connect();
    try {
      const col = await client.query(
        `SELECT data_type, is_nullable
           FROM information_schema.columns
          WHERE table_schema='public' AND table_name='cycles'
            AND column_name='last_reminded_at'`,
      );
      if (col.rows.length !== 1) {
        throw new Error("M0027: cycles.last_reminded_at column missing");
      }
      if (
        !/timestamp/.test(String(col.rows[0].data_type)) ||
        col.rows[0].is_nullable !== "YES"
      ) {
        throw new Error(
          `M0027: cycles.last_reminded_at shape wrong: ${JSON.stringify(col.rows[0])}`,
        );
      }
      console.log(
        "M0027 structural OK: cycles.last_reminded_at (timestamptz, nullable) — reminder cron throttle",
      );
    } finally {
      client.release();
    }
  }

  // 3l. M0038 structural + behavioral — cycles.self_assessment_disclosed:
  //     default TRUE for new cycles, fixed at creation by a trigger (flipping
  //     it would expose self comments written under the anonymity notice).
  {
    const client = await pool.connect();
    try {
      const col = await client.query(
        `SELECT data_type, is_nullable, column_default
           FROM information_schema.columns
          WHERE table_schema='public' AND table_name='cycles'
            AND column_name='self_assessment_disclosed'`,
      );
      const shape = col.rows[0];
      if (
        !shape ||
        shape.data_type !== "boolean" ||
        shape.is_nullable !== "NO" ||
        shape.column_default !== "true"
      ) {
        throw new Error(
          `M0038: cycles.self_assessment_disclosed shape wrong: ${JSON.stringify(shape)}`,
        );
      }
      const trigger = await client.query(
        `SELECT 1 FROM pg_trigger
          WHERE tgname='trg_cycles_00_self_assessment_disclosed_fixed'
            AND NOT tgisinternal`,
      );
      if (trigger.rows.length !== 1) {
        throw new Error(
          "M0038: trigger trg_cycles_00_self_assessment_disclosed_fixed missing",
        );
      }

      await client.query("BEGIN");
      try {
        await client.query(
          "SELECT set_config('app.current_user_role', 'super_admin', true)",
        );
        const co = await client.query(`SELECT id FROM companies LIMIT 1`);
        if (co.rows.length === 1) {
          const ins = await client.query(
            `INSERT INTO cycles (company_id, name, status,
                evaluation_period_start, evaluation_period_end,
                response_window_start, response_window_end)
             VALUES ($1, 'M0038 disclosure test', 'draft',
                now() - interval '20 days', now() - interval '10 days',
                now() - interval '5 days',  now() + interval '5 days')
             RETURNING id, self_assessment_disclosed`,
            [co.rows[0].id],
          );
          if (ins.rows[0].self_assessment_disclosed !== true) {
            throw new Error("M0038: a new cycle did not default to disclosed");
          }
          // Even super_admin cannot flip it (the guarantee covers operators).
          await client.query("SAVEPOINT m38_flip");
          let flipRejected = false;
          try {
            await client.query(
              `UPDATE cycles SET self_assessment_disclosed=false WHERE id=$1`,
              [ins.rows[0].id],
            );
          } catch {
            flipRejected = true;
            await client.query("ROLLBACK TO SAVEPOINT m38_flip");
          }
          if (!flipRejected) {
            throw new Error(
              "M0038: changing cycles.self_assessment_disclosed was NOT rejected",
            );
          }
          console.log(
            "M0038 OK: cycles.self_assessment_disclosed (boolean, NOT NULL, default true); new cycle defaults to disclosed; super_admin flip rejected by trg_cycles_00_self_assessment_disclosed_fixed",
          );
        } else {
          console.log(
            "M0038 structural OK: column + trigger present (behavioral skipped — no company fixture)",
          );
        }
      } finally {
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  }

  // 3m. M0039 structural + behavioral — questions.description ("como
  //     interpretar esta pergunta"), length CHECK, and create_cycle_snapshot
  //     copying it into cycle_snapshot_questions at activation.
  {
    const client = await pool.connect();
    try {
      const cols = await client.query(
        `SELECT table_name, is_nullable
           FROM information_schema.columns
          WHERE table_schema='public' AND column_name='description'
            AND table_name IN ('questions', 'cycle_snapshot_questions')`,
      );
      if (
        cols.rows.length !== 2 ||
        cols.rows.some((row) => row.is_nullable !== "YES")
      ) {
        throw new Error(
          `M0039: description columns wrong: ${JSON.stringify(cols.rows)}`,
        );
      }
      const check = await client.query(
        `SELECT 1 FROM pg_constraint WHERE conname='questions_description_length'`,
      );
      if (check.rows.length !== 1) {
        throw new Error("M0039: CHECK questions_description_length missing");
      }

      await client.query("BEGIN");
      try {
        await client.query(
          "SELECT set_config('app.current_user_role', 'super_admin', true)",
        );
        const co = await client.query(
          `SELECT c.id AS company_id, s.id AS scale_id
             FROM companies c
             JOIN scales s ON s.company_id=c.id AND s.is_system=true
            LIMIT 1`,
        );
        if (co.rows.length === 1) {
          const { company_id, scale_id } = co.rows[0];
          const section = await client.query(
            `INSERT INTO sections (company_id, name)
             VALUES ($1, 'M0039 section') RETURNING id`,
            [company_id],
          );
          const sectionId = section.rows[0].id;

          // The CHECK: over 1000 chars and whitespace-only are rejected.
          for (const [label, value] of [
            ["1001 chars", "x".repeat(1001)],
            ["whitespace-only", "   "],
          ]) {
            await client.query("SAVEPOINT m39_check");
            let rejected = false;
            try {
              await client.query(
                `INSERT INTO questions (section_id, text, description)
                 VALUES ($1, 'M0039 bad', $2)`,
                [sectionId, value],
              );
            } catch {
              rejected = true;
              await client.query("ROLLBACK TO SAVEPOINT m39_check");
            }
            if (!rejected) {
              throw new Error(`M0039: a ${label} description was NOT rejected`);
            }
          }

          const question = await client.query(
            `INSERT INTO questions (section_id, text, description)
             VALUES ($1, 'M0039 question', 'Considere o último semestre.')
             RETURNING id`,
            [sectionId],
          );
          const cycle = await client.query(
            `INSERT INTO cycles (company_id, name, status,
                evaluation_period_start, evaluation_period_end,
                response_window_start, response_window_end, scale_id)
             VALUES ($1, 'M0039 snapshot test', 'draft',
                now() - interval '20 days', now() - interval '10 days',
                now() - interval '5 days',  now() + interval '5 days', $2)
             RETURNING id`,
            [company_id, scale_id],
          );
          await client.query(`UPDATE cycles SET status='active' WHERE id=$1`, [
            cycle.rows[0].id,
          ]);
          const snapshot = await client.query(
            `SELECT description FROM cycle_snapshot_questions
              WHERE cycle_id=$1 AND original_question_id=$2`,
            [cycle.rows[0].id, question.rows[0].id],
          );
          if (snapshot.rows[0]?.description !== "Considere o último semestre.") {
            throw new Error(
              `M0039: activation did not copy the description: ${JSON.stringify(snapshot.rows)}`,
            );
          }
          console.log(
            "M0039 OK: questions.description + cycle_snapshot_questions.description (nullable); CHECK rejects >1000 chars and whitespace-only; activation copies the description into the snapshot",
          );
        } else {
          console.log(
            "M0039 structural OK: columns + CHECK present (behavioral skipped — no company/scale fixture)",
          );
        }
      } finally {
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  }

  // 3n. M0040 structural + behavioral — users.job_title / direct_leader_id
  //     (CHECKs, same-company trigger) and cycle_evaluatees (RLS, grants,
  //     job title frozen at activation, member reads only own/evaluated).
  {
    const client = await pool.connect();
    try {
      const cols = await client.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema='public' AND table_name='users'
            AND column_name IN ('job_title', 'direct_leader_id')`,
      );
      if (cols.rows.length !== 2) {
        throw new Error("M0040: users.job_title / direct_leader_id missing");
      }
      const rls = await client.query(
        `SELECT relrowsecurity, relforcerowsecurity FROM pg_class
          WHERE relname='cycle_evaluatees' AND relnamespace='public'::regnamespace`,
      );
      if (!rls.rows[0]?.relrowsecurity || !rls.rows[0]?.relforcerowsecurity) {
        throw new Error("M0040: cycle_evaluatees RLS not ENABLE + FORCE");
      }
      const privileges = await client.query(
        `SELECT privilege_type FROM information_schema.table_privileges
          WHERE grantee='sonar_app' AND table_name='cycle_evaluatees'
          ORDER BY privilege_type`,
      );
      const granted = privileges.rows.map((r) => r.privilege_type).join(",");
      if (granted !== "INSERT,SELECT") {
        throw new Error(
          `M0040: cycle_evaluatees grants=${granted} (expected INSERT,SELECT)`,
        );
      }

      await client.query("BEGIN");
      try {
        await client.query(
          "SELECT set_config('app.current_user_role', 'super_admin', true)",
        );
        // A company with a system scale, a peer category and 3 users.
        const fixture = await client.query(
          `SELECT c.id AS company_id, s.id AS scale_id, erc.id AS peer_id,
                  (SELECT array_agg(u.id ORDER BY u.created_at)
                     FROM users u WHERE u.company_id = c.id) AS user_ids,
                  (SELECT u.id FROM users u
                    WHERE u.company_id IS DISTINCT FROM c.id
                      AND u.company_id IS NOT NULL LIMIT 1) AS foreign_user_id
             FROM companies c
             JOIN scales s ON s.company_id = c.id AND s.is_system = true
             JOIN evaluator_role_categories erc
               ON erc.company_id = c.id AND erc.slug = 'peer' AND erc.is_system = true
            WHERE (SELECT count(*) FROM users u WHERE u.company_id = c.id) >= 3
            LIMIT 1`,
        );
        if (fixture.rows.length === 0) {
          console.log(
            "M0040 structural OK: columns, RLS, grants (behavioral skipped — no company with 3 users)",
          );
        } else {
          const { company_id, scale_id, peer_id, user_ids, foreign_user_id } =
            fixture.rows[0];
          const [evaluator, evaluatee, outsider] = user_ids;

          const expectRejected = async (label, statement, params) => {
            await client.query("SAVEPOINT m40_reject");
            let rejected = false;
            try {
              await client.query(statement, params);
            } catch {
              rejected = true;
              await client.query("ROLLBACK TO SAVEPOINT m40_reject");
            }
            if (!rejected) throw new Error(`M0040: ${label} was NOT rejected`);
          };
          await expectRejected(
            "a 101-char job title",
            `UPDATE users SET job_title=$2 WHERE id=$1`,
            [evaluatee, "x".repeat(101)],
          );
          await expectRejected(
            "a user as their own leader",
            `UPDATE users SET direct_leader_id=id WHERE id=$1`,
            [evaluatee],
          );
          if (foreign_user_id) {
            await expectRejected(
              "a leader from another company",
              `UPDATE users SET direct_leader_id=$2 WHERE id=$1`,
              [evaluatee, foreign_user_id],
            );
          }
          await client.query(
            `UPDATE users SET direct_leader_id=$2, job_title='Analista M0040'
              WHERE id=$1`,
            [evaluatee, evaluator],
          );

          // Activation freezes the evaluatee's title in cycle_evaluatees.
          const template = await client.query(
            `INSERT INTO templates (company_id, name, description)
             VALUES ($1, 'M0040 template', '') RETURNING id`,
            [company_id],
          );
          const cycle = await client.query(
            `INSERT INTO cycles (company_id, name, status,
                evaluation_period_start, evaluation_period_end,
                response_window_start, response_window_end, scale_id)
             VALUES ($1, 'M0040 freeze test', 'draft',
                now() - interval '20 days', now() - interval '10 days',
                now() - interval '5 days',  now() + interval '5 days', $2)
             RETURNING id`,
            [company_id, scale_id],
          );
          const cycleId = cycle.rows[0].id;
          await client.query(
            `INSERT INTO cycle_assignments (cycle_id, evaluator_id, evaluatee_id,
                evaluator_role_category_id, template_id)
             VALUES ($1, $2, $3, $4, $5)`,
            [cycleId, evaluator, evaluatee, peer_id, template.rows[0].id],
          );
          await client.query(`UPDATE cycles SET status='active' WHERE id=$1`, [
            cycleId,
          ]);
          await client.query(
            `UPDATE users SET job_title='Gerente M0040' WHERE id=$1`,
            [evaluatee],
          );
          const frozen = await client.query(
            `SELECT evaluatee_id, job_title FROM cycle_evaluatees WHERE cycle_id=$1`,
            [cycleId],
          );
          if (
            frozen.rows.length !== 1 ||
            frozen.rows[0].evaluatee_id !== evaluatee ||
            frozen.rows[0].job_title !== "Analista M0040"
          ) {
            throw new Error(
              `M0040: activation did not freeze the title: ${JSON.stringify(frozen.rows)}`,
            );
          }

          // Member RLS: the evaluator reads the row, an outsider does not.
          const memberRows = async (userId) => {
            await client.query(
              `SELECT set_config('app.current_user_role', 'member', true),
                      set_config('app.current_user_id', $1, true),
                      set_config('app.current_company_id', $2, true)`,
              [userId, company_id],
            );
            const r = await client.query(
              `SELECT 1 FROM cycle_evaluatees WHERE cycle_id=$1`,
              [cycleId],
            );
            return r.rows.length;
          };
          const evaluatorSees = await memberRows(evaluator);
          const evaluateeSees = await memberRows(evaluatee);
          const outsiderSees = await memberRows(outsider);
          if (evaluatorSees !== 1 || evaluateeSees !== 1 || outsiderSees !== 0) {
            throw new Error(
              `M0040: member RLS wrong — evaluator ${evaluatorSees}, evaluatee ${evaluateeSees}, outsider ${outsiderSees} (expected 1/1/0)`,
            );
          }
          console.log(
            "M0040 OK: users.job_title (≤100) + direct_leader_id (not self, same company); cycle_evaluatees RLS forced, SELECT+INSERT only; activation froze the title (a later change does not reach it); member sees own/evaluated rows only",
          );
        }
      } finally {
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  }

  // 3o. M0042 — feedback owner: never the evaluatee, and reads the report
  //     from the close, before the evaluatee's release date; other members
  //     do not. (Until M0045 the owner was also kept out of the evaluators;
  //     3q covers what replaced that.)
  {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      try {
        await client.query(
          "SELECT set_config('app.current_user_role', 'super_admin', true)",
        );
        const fixture = await client.query(
          `SELECT c.id AS company_id, s.id AS scale_id, erc.id AS peer_id,
                  (SELECT array_agg(u.id ORDER BY u.created_at)
                     FROM users u WHERE u.company_id = c.id) AS user_ids
             FROM companies c
             JOIN scales s ON s.company_id = c.id AND s.is_system = true
             JOIN evaluator_role_categories erc
               ON erc.company_id = c.id AND erc.slug = 'peer' AND erc.is_system = true
            WHERE (SELECT count(*) FROM users u WHERE u.company_id = c.id) >= 4
              AND EXISTS (SELECT 1 FROM questions q
                            JOIN sections sec ON sec.id = q.section_id
                           WHERE sec.company_id = c.id AND q.is_active AND sec.is_active)
            LIMIT 1`,
        );
        if (fixture.rows.length === 0) {
          console.log(
            "M0042 skipped: no company with 4 users and an active question",
          );
        } else {
          const { company_id, scale_id, peer_id, user_ids } = fixture.rows[0];
          const [evaluator, evaluatee, owner, outsider] = user_ids;
          const template = await client.query(
            `INSERT INTO templates (company_id, name, description)
             VALUES ($1, 'M0042 template', '') RETURNING id`,
            [company_id],
          );
          const cycle = await client.query(
            `INSERT INTO cycles (company_id, name, status,
                evaluation_period_start, evaluation_period_end,
                response_window_start, response_window_end, scale_id)
             VALUES ($1, 'M0042 owner test', 'draft',
                now() - interval '20 days', now() - interval '10 days',
                now() - interval '5 days',  now() + interval '5 days', $2)
             RETURNING id`,
            [company_id, scale_id],
          );
          const cycleId = cycle.rows[0].id;
          const assign = (who) =>
            client.query(
              `INSERT INTO cycle_assignments (cycle_id, evaluator_id, evaluatee_id,
                  evaluator_role_category_id, template_id)
               VALUES ($1, $2, $3, $4, $5)`,
              [cycleId, who, evaluatee, peer_id, template.rows[0].id],
            );
          const expectRejected = async (label, run) => {
            await client.query("SAVEPOINT m42_reject");
            let rejected = false;
            try {
              await run();
            } catch {
              rejected = true;
              await client.query("ROLLBACK TO SAVEPOINT m42_reject");
            }
            if (!rejected) throw new Error(`M0042: ${label} was NOT rejected`);
          };

          await assign(evaluator);
          await expectRejected("the evaluatee as their own feedback owner", () =>
            client.query(
              `INSERT INTO cycle_evaluatees (cycle_id, evaluatee_id, feedback_owner_id)
               VALUES ($1, $2, $2)`,
              [cycleId, evaluatee],
            ),
          );
          await client.query(
            `INSERT INTO cycle_evaluatees (cycle_id, evaluatee_id, feedback_owner_id)
             VALUES ($1, $2, $3)`,
            [cycleId, evaluatee, owner],
          );

          // Activate, close, and give the evaluatee a release date ahead.
          await client.query(`UPDATE cycles SET status='active' WHERE id=$1`, [cycleId]);
          await client.query(`UPDATE cycles SET status='closed' WHERE id=$1`, [cycleId]);
          await client.query(
            `UPDATE cycles SET report_release_at = response_window_end + interval '1 day'
              WHERE id=$1`,
            [cycleId],
          );
          const question = await client.query(
            `SELECT id FROM cycle_snapshot_questions WHERE cycle_id=$1 LIMIT 1`,
            [cycleId],
          );
          await client.query(
            `INSERT INTO responses (cycle_id, evaluatee_id, snapshot_question_id,
                evaluator_role, score)
             VALUES ($1, $2, $3, 'general', 4)`,
            [cycleId, evaluatee, question.rows[0].id],
          );
          await client.query(
            `INSERT INTO cycle_report_meta (cycle_id, evaluatee_id,
                non_self_respondent_count, final_score)
             VALUES ($1, $2, 2, 80)`,
            [cycleId, evaluatee],
          );

          const memberSees = async (userId, table) => {
            await client.query(
              `SELECT set_config('app.current_user_role', 'member', true),
                      set_config('app.current_user_id', $1, true),
                      set_config('app.current_company_id', $2, true)`,
              [userId, company_id],
            );
            const r = await client.query(
              `SELECT count(*)::int AS n FROM ${table}
                WHERE cycle_id=$1 AND evaluatee_id=$2`,
              [cycleId, evaluatee],
            );
            return r.rows[0].n;
          };
          const seen = {
            ownerResponses: await memberSees(owner, "responses"),
            ownerMeta: await memberSees(owner, "cycle_report_meta"),
            ownerRow: await memberSees(owner, "cycle_evaluatees"),
            evaluateeResponses: await memberSees(evaluatee, "responses"),
            outsiderResponses: await memberSees(outsider, "responses"),
            outsiderMeta: await memberSees(outsider, "cycle_report_meta"),
          };
          const expected = {
            ownerResponses: 1,
            ownerMeta: 1,
            ownerRow: 1,
            evaluateeResponses: 0,
            outsiderResponses: 0,
            outsiderMeta: 0,
          };
          if (JSON.stringify(seen) !== JSON.stringify(expected)) {
            throw new Error(
              `M0042: owner RLS wrong: ${JSON.stringify(seen)} (expected ${JSON.stringify(expected)})`,
            );
          }
          console.log(
            "M0042 OK: the feedback owner is never the evaluatee; before the release date the owner reads the evaluatee's responses and meta while the evaluatee and other members read nothing",
          );
        }
      } finally {
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  }

  // 3p. M0043 — the identified evaluation by the feedback owner (cycles
  //     started before M0045): the `feedback_owner` category is reserved to
  //     the evaluatee's owner, and the M0037 "rated" rule ignores that
  //     identified evaluation.
  {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      try {
        await client.query(
          "SELECT set_config('app.current_user_role', 'super_admin', true)",
        );
        const fixture = await client.query(
          `SELECT c.id AS company_id, s.id AS scale_id,
                  (SELECT id FROM evaluator_role_categories
                    WHERE company_id = c.id AND slug = 'peer') AS peer_id,
                  (SELECT id FROM evaluator_role_categories
                    WHERE company_id = c.id AND slug = 'feedback_owner') AS owner_cat_id,
                  (SELECT array_agg(u.id ORDER BY u.created_at)
                     FROM users u WHERE u.company_id = c.id) AS user_ids
             FROM companies c
             JOIN scales s ON s.company_id = c.id AND s.is_system = true
            WHERE (SELECT count(*) FROM users u WHERE u.company_id = c.id) >= 4
              AND EXISTS (SELECT 1 FROM questions q
                            JOIN sections sec ON sec.id = q.section_id
                           WHERE sec.company_id = c.id AND q.is_active AND sec.is_active)
            LIMIT 1`,
        );
        if (fixture.rows.length === 0) {
          console.log("M0043 skipped: no company with 4 users and an active question");
        } else {
          const { company_id, scale_id, peer_id, owner_cat_id, user_ids } =
            fixture.rows[0];
          if (!owner_cat_id) throw new Error("M0043: feedback_owner category not seeded");
          const [rater, evaluatee, owner, rater2] = user_ids;
          const template = await client.query(
            `INSERT INTO templates (company_id, name, description)
             VALUES ($1, 'M0043 template', '') RETURNING id`,
            [company_id],
          );
          const cycle = await client.query(
            `INSERT INTO cycles (company_id, name, status,
                evaluation_period_start, evaluation_period_end,
                response_window_start, response_window_end, scale_id)
             VALUES ($1, 'M0043 owner evaluation', 'draft',
                now() - interval '20 days', now() - interval '10 days',
                now() - interval '5 days',  now() + interval '5 days', $2)
             RETURNING id`,
            [company_id, scale_id],
          );
          const cycleId = cycle.rows[0].id;
          await client.query(
            `INSERT INTO cycle_evaluatees (cycle_id, evaluatee_id, feedback_owner_id)
             VALUES ($1, $2, $3)`,
            [cycleId, evaluatee, owner],
          );
          const assign = (who, categoryId) =>
            client.query(
              `INSERT INTO cycle_assignments (cycle_id, evaluator_id, evaluatee_id,
                  evaluator_role_category_id, template_id)
               VALUES ($1, $2, $3, $4, $5)`,
              [cycleId, who, evaluatee, categoryId, template.rows[0].id],
            );
          const expectRejected = async (label, run) => {
            await client.query("SAVEPOINT m43_reject");
            let rejected = false;
            try {
              await run();
            } catch {
              rejected = true;
              await client.query("ROLLBACK TO SAVEPOINT m43_reject");
            }
            if (!rejected) throw new Error(`M0043: ${label} was NOT rejected`);
          };
          await expectRejected("someone else under feedback_owner", () =>
            assign(rater, owner_cat_id),
          );
          await assign(rater, peer_id);
          await assign(rater2, peer_id);
          await assign(owner, owner_cat_id);
          await client.query(
            `UPDATE cycle_assignments SET is_completed = true
              WHERE cycle_id = $1 AND evaluator_id = ANY($2)`,
            [cycleId, [rater, owner]],
          );

          await client.query(`UPDATE cycles SET status='active' WHERE id=$1`, [cycleId]);
          await client.query(`UPDATE cycles SET status='closed' WHERE id=$1`, [cycleId]);
          const question = await client.query(
            `SELECT id FROM cycle_snapshot_questions WHERE cycle_id=$1 LIMIT 1`,
            [cycleId],
          );
          for (const role of ["general", "general", "feedback_owner"]) {
            await client.query(
              `INSERT INTO responses (cycle_id, evaluatee_id, snapshot_question_id,
                  evaluator_role, score)
               VALUES ($1, $2, $3, $4, 4)`,
              [cycleId, evaluatee, question.rows[0].id, role],
            );
          }
          await client.query(
            `INSERT INTO cycle_report_meta (cycle_id, evaluatee_id,
                non_self_respondent_count, final_score)
             VALUES ($1, $2, 2, 80)`,
            [cycleId, evaluatee],
          );

          const adminSees = async (userId, table) => {
            await client.query(
              `SELECT set_config('app.current_user_role', 'admin', true),
                      set_config('app.current_user_id', $1, true),
                      set_config('app.current_company_id', $2, true)`,
              [userId, company_id],
            );
            const r = await client.query(
              `SELECT count(*)::int AS n FROM ${table}
                WHERE cycle_id=$1 AND evaluatee_id=$2`,
              [cycleId, evaluatee],
            );
            return r.rows[0].n;
          };
          const seen = {
            ownerResponses: await adminSees(owner, "responses"),
            ownerMeta: await adminSees(owner, "cycle_report_meta"),
            raterResponses: await adminSees(rater, "responses"),
            raterMeta: await adminSees(rater, "cycle_report_meta"),
          };
          const expected = { ownerResponses: 3, ownerMeta: 1, raterResponses: 0, raterMeta: 0 };
          if (JSON.stringify(seen) !== JSON.stringify(expected)) {
            throw new Error(
              `M0043: admin RLS wrong: ${JSON.stringify(seen)} (expected ${JSON.stringify(expected)})`,
            );
          }
          console.log(
            "M0043 OK: feedback_owner seeded and reserved to the evaluatee's owner; an admin owner who answered under it still reads the report, while an admin who rated anonymously (2 raters) does not (M0037)",
          );
        }
      } finally {
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  }

  // 3q. M0045 — every evaluator anonymous. The feedback owner may be one of
  //     the anonymous evaluators (in both write orders); `feedback_owner`
  //     stays reserved to the owner and one person holds a single
  //     assignment per evaluatee; cycle_report_meta carries the quorum
  //     verdict, false by default; and an admin who is the evaluatee's
  //     feedback owner reads the report of someone they rated anonymously,
  //     while any other admin rater still does not (M0037).
  {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      try {
        await client.query(
          "SELECT set_config('app.current_user_role', 'super_admin', true)",
        );
        const column = await client.query(
          `SELECT data_type, is_nullable, column_default
             FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = 'cycle_report_meta'
              AND column_name = 'quorum_met'`,
        );
        const quorumColumn = column.rows[0];
        if (
          !quorumColumn ||
          quorumColumn.data_type !== "boolean" ||
          quorumColumn.is_nullable !== "NO" ||
          quorumColumn.column_default !== "false"
        ) {
          throw new Error(
            `M0045: cycle_report_meta.quorum_met must be boolean NOT NULL DEFAULT false, got ${JSON.stringify(quorumColumn)}`,
          );
        }
        const fixture = await client.query(
          `SELECT c.id AS company_id, s.id AS scale_id,
                  (SELECT id FROM evaluator_role_categories
                    WHERE company_id = c.id AND slug = 'peer') AS peer_id,
                  (SELECT id FROM evaluator_role_categories
                    WHERE company_id = c.id AND slug = 'feedback_owner') AS owner_cat_id,
                  (SELECT array_agg(u.id ORDER BY u.created_at)
                     FROM users u WHERE u.company_id = c.id) AS user_ids
             FROM companies c
             JOIN scales s ON s.company_id = c.id AND s.is_system = true
            WHERE (SELECT count(*) FROM users u WHERE u.company_id = c.id) >= 4
              AND EXISTS (SELECT 1 FROM questions q
                            JOIN sections sec ON sec.id = q.section_id
                           WHERE sec.company_id = c.id AND q.is_active AND sec.is_active)
            LIMIT 1`,
        );
        if (fixture.rows.length === 0) {
          console.log("M0045 skipped: no company with 4 users and an active question");
        } else {
          const { company_id, scale_id, peer_id, owner_cat_id, user_ids } =
            fixture.rows[0];
          const [rater, evaluatee, owner, evaluatee2] = user_ids;
          const template = await client.query(
            `INSERT INTO templates (company_id, name, description)
             VALUES ($1, 'M0045 template', '') RETURNING id`,
            [company_id],
          );
          const cycle = await client.query(
            `INSERT INTO cycles (company_id, name, status,
                evaluation_period_start, evaluation_period_end,
                response_window_start, response_window_end, scale_id)
             VALUES ($1, 'M0045 anonymous owner', 'draft',
                now() - interval '20 days', now() - interval '10 days',
                now() - interval '5 days',  now() + interval '5 days', $2)
             RETURNING id`,
            [company_id, scale_id],
          );
          const cycleId = cycle.rows[0].id;
          const assign = (who, whom, categoryId) =>
            client.query(
              `INSERT INTO cycle_assignments (cycle_id, evaluator_id, evaluatee_id,
                  evaluator_role_category_id, template_id)
               VALUES ($1, $2, $3, $4, $5)`,
              [cycleId, who, whom, categoryId, template.rows[0].id],
            );
          const nameOwner = (whom) =>
            client.query(
              `INSERT INTO cycle_evaluatees (cycle_id, evaluatee_id, feedback_owner_id)
               VALUES ($1, $2, $3)`,
              [cycleId, whom, owner],
            );
          const expectRejected = async (label, run) => {
            await client.query("SAVEPOINT m45_reject");
            let rejected = false;
            try {
              await run();
            } catch {
              rejected = true;
              await client.query("ROLLBACK TO SAVEPOINT m45_reject");
            }
            if (!rejected) throw new Error(`M0045: ${label} was NOT rejected`);
          };

          // Order A: the owner already evaluates anonymously, then is named.
          await assign(owner, evaluatee, peer_id);
          await nameOwner(evaluatee);
          // Order B: named first, then given an anonymous assignment.
          await nameOwner(evaluatee2);
          await assign(owner, evaluatee2, peer_id);

          await expectRejected("someone else under feedback_owner", () =>
            assign(rater, evaluatee, owner_cat_id),
          );
          await expectRejected(
            "the owner under feedback_owner on top of their anonymous assignment",
            () => assign(owner, evaluatee, owner_cat_id),
          );

          // Two anonymous respondents: the owner and one other rater.
          await assign(rater, evaluatee, peer_id);
          await client.query(
            `UPDATE cycle_assignments SET is_completed = true
              WHERE cycle_id = $1 AND evaluatee_id = $2 AND evaluator_id = ANY($3)`,
            [cycleId, evaluatee, [rater, owner]],
          );
          await client.query(`UPDATE cycles SET status='active' WHERE id=$1`, [cycleId]);
          await client.query(`UPDATE cycles SET status='closed' WHERE id=$1`, [cycleId]);
          const question = await client.query(
            `SELECT id FROM cycle_snapshot_questions WHERE cycle_id=$1 LIMIT 1`,
            [cycleId],
          );
          for (let i = 0; i < 2; i += 1) {
            await client.query(
              `INSERT INTO responses (cycle_id, evaluatee_id, snapshot_question_id,
                  evaluator_role, score)
               VALUES ($1, $2, $3, 'general', 4)`,
              [cycleId, evaluatee, question.rows[0].id],
            );
          }
          // No quorum_met in the INSERT: the default must be "no report".
          await client.query(
            `INSERT INTO cycle_report_meta (cycle_id, evaluatee_id,
                non_self_respondent_count, final_score)
             VALUES ($1, $2, 2, 80)`,
            [cycleId, evaluatee],
          );
          const verdict = await client.query(
            `SELECT quorum_met FROM cycle_report_meta
              WHERE cycle_id=$1 AND evaluatee_id=$2`,
            [cycleId, evaluatee],
          );
          if (verdict.rows[0].quorum_met !== false) {
            throw new Error("M0045: quorum_met must default to false");
          }

          const adminSees = async (userId, table) => {
            await client.query(
              `SELECT set_config('app.current_user_role', 'admin', true),
                      set_config('app.current_user_id', $1, true),
                      set_config('app.current_company_id', $2, true)`,
              [userId, company_id],
            );
            const r = await client.query(
              `SELECT count(*)::int AS n FROM ${table}
                WHERE cycle_id=$1 AND evaluatee_id=$2`,
              [cycleId, evaluatee],
            );
            return r.rows[0].n;
          };
          const seen = {
            ownerResponses: await adminSees(owner, "responses"),
            ownerMeta: await adminSees(owner, "cycle_report_meta"),
            raterResponses: await adminSees(rater, "responses"),
            raterMeta: await adminSees(rater, "cycle_report_meta"),
          };
          const expected = { ownerResponses: 2, ownerMeta: 1, raterResponses: 0, raterMeta: 0 };
          if (JSON.stringify(seen) !== JSON.stringify(expected)) {
            throw new Error(
              `M0045: admin RLS wrong: ${JSON.stringify(seen)} (expected ${JSON.stringify(expected)})`,
            );
          }
          console.log(
            "M0045 OK: quorum_met is boolean NOT NULL DEFAULT false; the feedback owner may evaluate anonymously (named before or after the assignment); feedback_owner stays reserved to the owner and never stacks on an anonymous assignment; an admin owner who rated anonymously reads the responses and the meta, another admin rater (2 raters) reads neither",
          );
        }
      } finally {
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  }

  // 3r. M0046 — a comment at the end of each section. cycles carries the
  //     setting (new cycles: 'optional'); pending_submissions and responses
  //     admit exactly two shapes of row — a question answer (question +
  //     score) or a section comment (section + text, no score) — and a
  //     respondent's INSERT policy covers the new shape as it is.
  {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      try {
        await client.query(
          "SELECT set_config('app.current_user_role', 'super_admin', true)",
        );
        const columns = await client.query(
          `SELECT table_name, column_name, data_type, is_nullable, column_default
             FROM information_schema.columns
            WHERE table_schema = 'public'
              AND (table_name, column_name) IN (
                ('cycles', 'section_comments'),
                ('pending_submissions', 'snapshot_question_id'),
                ('pending_submissions', 'snapshot_section_id'),
                ('pending_submissions', 'score'),
                ('responses', 'snapshot_question_id'),
                ('responses', 'snapshot_section_id'),
                ('responses', 'score'))`,
        );
        const columnOf = (table, name) =>
          columns.rows.find(
            (c) => c.table_name === table && c.column_name === name,
          );
        const setting = columnOf("cycles", "section_comments");
        if (
          !setting ||
          setting.data_type !== "text" ||
          setting.is_nullable !== "NO" ||
          !String(setting.column_default).startsWith("'optional'")
        ) {
          throw new Error(
            `M0046: cycles.section_comments must be text NOT NULL DEFAULT 'optional', got ${JSON.stringify(setting)}`,
          );
        }
        for (const table of ["pending_submissions", "responses"]) {
          for (const name of ["snapshot_question_id", "snapshot_section_id", "score"]) {
            const column = columnOf(table, name);
            if (!column || column.is_nullable !== "YES") {
              throw new Error(
                `M0046: ${table}.${name} must exist and be nullable, got ${JSON.stringify(column)}`,
              );
            }
          }
        }
        const constraints = await client.query(
          `SELECT conname FROM pg_constraint
            WHERE conname IN ('cycles_section_comments_valid',
                              'pending_submissions_question_or_section',
                              'responses_question_or_section')`,
        );
        if (constraints.rows.length !== 3) {
          throw new Error(
            `M0046: expected the 3 CHECK constraints, found ${JSON.stringify(constraints.rows.map((r) => r.conname))}`,
          );
        }

        const fixture = await client.query(
          `SELECT c.id AS company_id, s.id AS scale_id,
                  (SELECT id FROM evaluator_role_categories
                    WHERE company_id = c.id AND slug = 'peer') AS peer_id,
                  (SELECT array_agg(u.id ORDER BY u.created_at)
                     FROM users u WHERE u.company_id = c.id) AS user_ids
             FROM companies c
             JOIN scales s ON s.company_id = c.id AND s.is_system = true
            WHERE (SELECT count(*) FROM users u WHERE u.company_id = c.id) >= 4
              AND EXISTS (SELECT 1 FROM questions q
                            JOIN sections sec ON sec.id = q.section_id
                           WHERE sec.company_id = c.id AND q.is_active AND sec.is_active)
            LIMIT 1`,
        );
        if (fixture.rows.length === 0) {
          console.log(
            "M0046 structural OK; behavior skipped: no company with 4 users and an active question",
          );
        } else {
          const { company_id, scale_id, peer_id, user_ids } = fixture.rows[0];
          const [rater, evaluatee, rater2] = user_ids;
          const template = await client.query(
            `INSERT INTO templates (company_id, name, description)
             VALUES ($1, 'M0046 template', '') RETURNING id`,
            [company_id],
          );
          const cycle = await client.query(
            `INSERT INTO cycles (company_id, name, status,
                evaluation_period_start, evaluation_period_end,
                response_window_start, response_window_end, scale_id)
             VALUES ($1, 'M0046 section comments', 'draft',
                now() - interval '20 days', now() - interval '10 days',
                now() - interval '5 days',  now() + interval '5 days', $2)
             RETURNING id, section_comments`,
            [company_id, scale_id],
          );
          const cycleId = cycle.rows[0].id;
          if (cycle.rows[0].section_comments !== "optional") {
            throw new Error(
              `M0046: a new cycle must default to 'optional', got ${cycle.rows[0].section_comments}`,
            );
          }
          const expectRejected = async (label, run) => {
            await client.query("SAVEPOINT m46_reject");
            let rejected = false;
            try {
              await run();
            } catch {
              rejected = true;
              await client.query("ROLLBACK TO SAVEPOINT m46_reject");
            }
            if (!rejected) throw new Error(`M0046: ${label} was NOT rejected`);
          };
          await expectRejected("an unknown section_comments value", () =>
            client.query(
              `UPDATE cycles SET section_comments = 'sometimes' WHERE id = $1`,
              [cycleId],
            ),
          );
          for (const who of [rater, rater2]) {
            await client.query(
              `INSERT INTO cycle_assignments (cycle_id, evaluator_id, evaluatee_id,
                  evaluator_role_category_id, template_id)
               VALUES ($1, $2, $3, $4, $5)`,
              [cycleId, who, evaluatee, peer_id, template.rows[0].id],
            );
          }
          await client.query(`UPDATE cycles SET status='active' WHERE id=$1`, [cycleId]);
          const question = await client.query(
            `SELECT id, snapshot_section_id FROM cycle_snapshot_questions
              WHERE cycle_id=$1 LIMIT 1`,
            [cycleId],
          );
          const questionId = question.rows[0].id;
          const sectionId = question.rows[0].snapshot_section_id;

          // [question, section, score, comment]
          const insertPending = ([q, sec, score, comment]) =>
            client.query(
              `INSERT INTO pending_submissions (cycle_id, evaluatee_id,
                  snapshot_question_id, snapshot_section_id,
                  evaluator_role_slug, hierarchy_level, score, comment)
               VALUES ($1, $2, $3, $4, 'peer', 20, $5, $6)`,
              [cycleId, evaluatee, q, sec, score, comment],
            );
          const insertResponse = ([q, sec, score, comment]) =>
            client.query(
              `INSERT INTO responses (cycle_id, evaluatee_id,
                  snapshot_question_id, snapshot_section_id,
                  evaluator_role, score, comment)
               VALUES ($1, $2, $3, $4, 'general', $5, $6)`,
              [cycleId, evaluatee, q, sec, score, comment],
            );
          const TEXT = "Comentário sobre a seção inteira.";
          const refused = [
            ["a row with a question and a section", [questionId, sectionId, 4, TEXT]],
            ["a row with neither question nor section", [null, null, 4, TEXT]],
            ["a section comment with a score", [null, sectionId, 4, TEXT]],
            ["a section comment without text", [null, sectionId, null, null]],
            ["a section comment with blank text", [null, sectionId, null, "   "]],
            ["a question answer without a score", [questionId, null, null, TEXT]],
          ];

          await insertPending([questionId, null, 4, null]);
          await insertPending([null, sectionId, null, TEXT]);
          for (const [label, row] of refused) {
            await expectRejected(`pending_submissions: ${label}`, () =>
              insertPending(row),
            );
          }

          // A respondent's INSERT policy covers a section comment: it checks
          // the assignment, not the shape of the row.
          await client.query(
            `SELECT set_config('app.current_user_role', 'member', true),
                    set_config('app.current_user_id', $1, true),
                    set_config('app.current_company_id', $2, true)`,
            [rater, company_id],
          );
          await insertPending([null, sectionId, null, TEXT]);
          await client.query(
            `SELECT set_config('app.current_user_role', 'super_admin', true),
                    set_config('app.current_user_id', '', true),
                    set_config('app.current_company_id', '', true)`,
          );

          await client.query(`UPDATE cycles SET status='closed' WHERE id=$1`, [cycleId]);
          await insertResponse([questionId, null, 4, null]);
          await insertResponse([null, sectionId, null, TEXT]);
          for (const [label, row] of refused) {
            await expectRejected(`responses: ${label}`, () => insertResponse(row));
          }
          console.log(
            "M0046 OK: cycles.section_comments defaults to 'optional' and refuses unknown values; pending_submissions and responses accept a question answer or a section comment and refuse the six mixed or empty shapes; a respondent's INSERT policy admits a section comment",
          );
        }
      } finally {
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  }

  // 3s. M0047 — early release by the feedback owner. report_releases is
  //     append-only (RLS forced, SELECT + INSERT); only the evaluatee's
  //     feedback owner inserts, as themself, with the cycle closed and its
  //     release date still ahead; a release opens the evaluatee's OWN rows
  //     before the date (as a member, and as an admin about themself) and
  //     opens nothing to anyone else.
  {
    const client = await pool.connect();
    try {
      const marker = await client.query(
        `SELECT data_type, is_nullable FROM information_schema.columns
          WHERE table_schema='public' AND table_name='cycles'
            AND column_name='last_feedback_reminder_at'`,
      );
      if (
        marker.rows[0]?.data_type !== "timestamp with time zone" ||
        marker.rows[0]?.is_nullable !== "YES"
      ) {
        throw new Error(
          `M0047: cycles.last_feedback_reminder_at must be a nullable timestamptz, got ${JSON.stringify(marker.rows[0])}`,
        );
      }
      const rls = await client.query(
        `SELECT relrowsecurity, relforcerowsecurity FROM pg_class
          WHERE relname='report_releases' AND relnamespace='public'::regnamespace`,
      );
      if (!rls.rows[0]?.relrowsecurity || !rls.rows[0]?.relforcerowsecurity) {
        throw new Error("M0047: report_releases RLS not ENABLE + FORCE");
      }
      const privileges = await client.query(
        `SELECT privilege_type FROM information_schema.table_privileges
          WHERE grantee='sonar_app' AND table_name='report_releases'
          ORDER BY privilege_type`,
      );
      const granted = privileges.rows.map((r) => r.privilege_type).join(",");
      if (granted !== "INSERT,SELECT") {
        throw new Error(
          `M0047: report_releases grants=${granted} (expected INSERT,SELECT)`,
        );
      }
      // Exactly these four: three SELECTs and ONE INSERT. A fifth policy (a
      // super_admin FOR ALL, say) would be a second way to release.
      const policies = await client.query(
        `SELECT policyname, cmd FROM pg_policies
          WHERE schemaname='public' AND tablename='report_releases'
          ORDER BY policyname`,
      );
      const policyList = policies.rows
        .map((r) => `${r.policyname}:${r.cmd}`)
        .join(",");
      const expectedPolicies = [
        "report_releases_admin_company_select:SELECT",
        "report_releases_feedback_owner_insert:INSERT",
        "report_releases_member_select:SELECT",
        "report_releases_super_admin_select:SELECT",
      ].join(",");
      if (policyList !== expectedPolicies) {
        throw new Error(
          `M0047: report_releases policies=${policyList} (expected ${expectedPolicies})`,
        );
      }

      await client.query("BEGIN");
      try {
        await client.query(
          "SELECT set_config('app.current_user_role', 'super_admin', true)",
        );
        const fixture = await client.query(
          `SELECT c.id AS company_id, s.id AS scale_id, erc.id AS peer_id,
                  (SELECT array_agg(u.id ORDER BY u.created_at)
                     FROM users u WHERE u.company_id = c.id) AS user_ids
             FROM companies c
             JOIN scales s ON s.company_id = c.id AND s.is_system = true
             JOIN evaluator_role_categories erc
               ON erc.company_id = c.id AND erc.slug = 'peer' AND erc.is_system = true
            WHERE (SELECT count(*) FROM users u WHERE u.company_id = c.id) >= 4
              AND EXISTS (SELECT 1 FROM questions q
                            JOIN sections sec ON sec.id = q.section_id
                           WHERE sec.company_id = c.id AND q.is_active AND sec.is_active)
            LIMIT 1`,
        );
        if (fixture.rows.length === 0) {
          console.log(
            "M0047 structural OK; behavior skipped: no company with 4 users and an active question",
          );
        } else {
          const { company_id, scale_id, peer_id, user_ids } = fixture.rows[0];
          const [evaluator, evaluatee, owner, outsider] = user_ids;
          const template = await client.query(
            `INSERT INTO templates (company_id, name, description)
             VALUES ($1, 'M0047 template', '') RETURNING id`,
            [company_id],
          );
          // The release date is ahead from the start (window end + 1 day).
          const cycle = await client.query(
            `INSERT INTO cycles (company_id, name, status,
                evaluation_period_start, evaluation_period_end,
                response_window_start, response_window_end, scale_id,
                report_release_at)
             VALUES ($1, 'M0047 early release', 'draft',
                now() - interval '20 days', now() - interval '10 days',
                now() - interval '5 days',  now() + interval '5 days', $2,
                now() + interval '6 days')
             RETURNING id`,
            [company_id, scale_id],
          );
          const cycleId = cycle.rows[0].id;
          await client.query(
            `INSERT INTO cycle_assignments (cycle_id, evaluator_id, evaluatee_id,
                evaluator_role_category_id, template_id)
             VALUES ($1, $2, $3, $4, $5)`,
            [cycleId, evaluator, evaluatee, peer_id, template.rows[0].id],
          );
          await client.query(
            `INSERT INTO cycle_evaluatees (cycle_id, evaluatee_id, feedback_owner_id)
             VALUES ($1, $2, $3)`,
            [cycleId, evaluatee, owner],
          );

          const asSuperAdmin = () =>
            client.query(
              "SELECT set_config('app.current_user_role', 'super_admin', true)",
            );
          // Session variables are set before every statement that depends on
          // them: a ROLLBACK TO SAVEPOINT also undoes a set_config made
          // inside the savepoint.
          const actAs = (role, userId) =>
            client.query(
              `SELECT set_config('app.current_user_role', $1, true),
                      set_config('app.current_user_id', $2, true),
                      set_config('app.current_company_id', $3, true)`,
              [role, userId, company_id],
            );
          const release = async (role, actor, releasedBy = actor) => {
            if (role === "super_admin") await asSuperAdmin();
            else await actAs(role, actor);
            return client.query(
              `INSERT INTO report_releases (cycle_id, evaluatee_id, released_by)
               VALUES ($1, $2, $3) RETURNING id`,
              [cycleId, evaluatee, releasedBy],
            );
          };
          const expectRejected = async (label, run) => {
            await client.query("SAVEPOINT m47_reject");
            let rejected = false;
            try {
              await run();
            } catch {
              rejected = true;
              await client.query("ROLLBACK TO SAVEPOINT m47_reject");
            }
            if (!rejected) throw new Error(`M0047: ${label} was NOT rejected`);
          };
          const sees = async (role, userId, table) => {
            await actAs(role, userId);
            const r = await client.query(
              `SELECT count(*)::int AS n FROM ${table}
                WHERE cycle_id=$1 AND evaluatee_id=$2`,
              [cycleId, evaluatee],
            );
            return r.rows[0].n;
          };
          const expectSeen = (label, seen, expected) => {
            if (JSON.stringify(seen) !== JSON.stringify(expected)) {
              throw new Error(
                `M0047: ${label}: ${JSON.stringify(seen)} (expected ${JSON.stringify(expected)})`,
              );
            }
          };

          // Not while the cycle is still collecting answers.
          await asSuperAdmin();
          await client.query(`UPDATE cycles SET status='active' WHERE id=$1`, [cycleId]);
          await expectRejected("a release with the cycle still active", () =>
            release("member", owner),
          );

          await asSuperAdmin();
          await client.query(`UPDATE cycles SET status='closed' WHERE id=$1`, [cycleId]);
          const question = await client.query(
            `SELECT id FROM cycle_snapshot_questions WHERE cycle_id=$1 LIMIT 1`,
            [cycleId],
          );
          await client.query(
            `INSERT INTO responses (cycle_id, evaluatee_id, snapshot_question_id,
                evaluator_role, score)
             VALUES ($1, $2, $3, 'general', 4)`,
            [cycleId, evaluatee, question.rows[0].id],
          );
          await client.query(
            `INSERT INTO cycle_report_meta (cycle_id, evaluatee_id,
                non_self_respondent_count, final_score, quorum_met)
             VALUES ($1, $2, 3, 80, true)`,
            [cycleId, evaluatee],
          );

          // Before the date and before any release: the evaluatee reads
          // nothing about themself, as a member or as an admin.
          expectSeen(
            "before the release",
            {
              memberResponses: await sees("member", evaluatee, "responses"),
              memberMeta: await sees("member", evaluatee, "cycle_report_meta"),
              adminResponses: await sees("admin", evaluatee, "responses"),
              adminMeta: await sees("admin", evaluatee, "cycle_report_meta"),
            },
            { memberResponses: 0, memberMeta: 0, adminResponses: 0, adminMeta: 0 },
          );

          // Only the feedback owner, as themself.
          await expectRejected("a release by a member who is not the owner", () =>
            release("member", outsider),
          );
          await expectRejected("a release in the owner's name by someone else", () =>
            release("member", outsider, owner),
          );
          await expectRejected("a release by the evaluatee", () =>
            release("member", evaluatee),
          );
          await expectRejected("a release by an admin who is not the owner", () =>
            release("admin", outsider),
          );
          await expectRejected("a release from the super_admin context", () =>
            release("super_admin", null, owner),
          );

          // A cycle with no release date (pre-M0041) released at close:
          // there is nothing to release early.
          await asSuperAdmin();
          await client.query(`UPDATE cycles SET report_release_at = NULL WHERE id=$1`, [cycleId]);
          await expectRejected("a release in a cycle with no release date", () =>
            release("member", owner),
          );
          // After the date the evaluatee already reads; a row would only
          // blur what the table means ("released before the date").
          await asSuperAdmin();
          await client.query(
            `UPDATE cycles SET response_window_start = now() - interval '9 days',
                               response_window_end = now() - interval '8 days',
                               report_release_at = now() - interval '1 day'
              WHERE id=$1`,
            [cycleId],
          );
          await expectRejected("a release after the release date", () =>
            release("member", owner),
          );
          await asSuperAdmin();
          await client.query(
            `UPDATE cycles SET response_window_start = now() - interval '5 days',
                               response_window_end = now() + interval '5 days',
                               report_release_at = now() + interval '6 days'
              WHERE id=$1`,
            [cycleId],
          );

          // An admin who is the owner releases too (tried and undone, so the
          // member path below is the one that stays).
          await client.query("SAVEPOINT m47_admin_owner");
          const byAdmin = await release("admin", owner);
          if (byAdmin.rows.length !== 1) {
            throw new Error("M0047: the admin owner's release returned no row");
          }
          await client.query("ROLLBACK TO SAVEPOINT m47_admin_owner");

          const byMember = await release("member", owner);
          if (byMember.rows.length !== 1) {
            throw new Error("M0047: the member owner's release returned no row");
          }
          await expectRejected("a second release of the same evaluatee", () =>
            release("member", owner),
          );

          // The release opens the evaluatee's own rows and nobody else's.
          expectSeen(
            "after the release",
            {
              memberResponses: await sees("member", evaluatee, "responses"),
              memberMeta: await sees("member", evaluatee, "cycle_report_meta"),
              memberRelease: await sees("member", evaluatee, "report_releases"),
              adminResponses: await sees("admin", evaluatee, "responses"),
              adminMeta: await sees("admin", evaluatee, "cycle_report_meta"),
              ownerRelease: await sees("member", owner, "report_releases"),
              outsiderResponses: await sees("member", outsider, "responses"),
              outsiderMeta: await sees("member", outsider, "cycle_report_meta"),
              outsiderRelease: await sees("member", outsider, "report_releases"),
            },
            {
              memberResponses: 1,
              memberMeta: 1,
              memberRelease: 1,
              adminResponses: 1,
              adminMeta: 1,
              ownerRelease: 1,
              outsiderResponses: 0,
              outsiderMeta: 0,
              outsiderRelease: 0,
            },
          );

          // Append-only: nobody undoes or re-dates a release through the
          // application's connection, whatever the session says it is.
          for (const [who, role, actor] of [
            ["the owner", "member", owner],
            ["the super_admin context", "super_admin", null],
          ]) {
            const actAsWho = () =>
              role === "super_admin" ? asSuperAdmin() : actAs(role, actor);
            await expectRejected(`an UPDATE of a release by ${who}`, async () => {
              await actAsWho();
              await client.query(
                `UPDATE report_releases SET released_at = now() WHERE cycle_id=$1`,
                [cycleId],
              );
            });
            await expectRejected(`a DELETE of a release by ${who}`, async () => {
              await actAsWho();
              await client.query(`DELETE FROM report_releases WHERE cycle_id=$1`, [cycleId]);
            });
          }

          // Deleting the cycle takes its releases with it.
          await asSuperAdmin();
          await client.query(`DELETE FROM cycles WHERE id=$1`, [cycleId]);
          const left = await client.query(
            `SELECT count(*)::int AS n FROM report_releases WHERE cycle_id=$1`,
            [cycleId],
          );
          if (left.rows[0].n !== 0) {
            throw new Error(
              `M0047: the cycle DELETE left ${left.rows[0].n} release rows`,
            );
          }

          console.log(
            "M0047 OK: report_releases RLS forced, SELECT+INSERT only, 3 SELECT policies and 1 INSERT; only the feedback owner releases, as themself (member or admin), with the cycle closed and a release date ahead; not the evaluatee, another member, another admin or the super_admin context; one release per evaluatee, never updated or deleted; it opens the evaluatee's own responses and meta before the date (as member and as admin) and nothing to others; a cycle DELETE cascades",
          );
        }
      } finally {
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  }

  // 4. RLS isolation — seed + walkthrough across roles, ROLLBACK at end.
  //
  // The raw `client.query(...)` calls here are equivalent to what
  // `dbPublic` and `withTenant` do under the hood (same Pool, same
  // set_config) — we exercise the mechanism directly without depending
  // on the TS layer.
  {
    const COMPANY_A = "11111111-1111-4111-8111-111111111111";
    const COMPANY_B = "22222222-2222-4222-8222-222222222222";
    const A1_ID = "aaaa1111-aaaa-4111-8aaa-111111111111";
    const A2_ID = "aaaa2222-aaaa-4222-8aaa-222222222222";
    const B1_ID = "bbbb1111-bbbb-4111-8bbb-111111111111";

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
      const changesFailClosed = await client.query(
        "SELECT count(*)::int AS n FROM company_changes",
      );
      if (changesFailClosed.rows[0].n !== 0) {
        throw new Error(
          `fail-closed company_changes SELECT returned ${changesFailClosed.rows[0].n} rows (expected 0)`,
        );
      }
      const tokensFailClosed = await client.query(
        "SELECT count(*)::int AS n FROM onboarding_tokens",
      );
      if (tokensFailClosed.rows[0].n !== 0) {
        throw new Error(
          `fail-closed onboarding_tokens SELECT returned ${tokensFailClosed.rows[0].n} rows (expected 0)`,
        );
      }

      // 4b. Seed as super_admin (companies + 3 users with fixed IDs).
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
        `INSERT INTO users (id, company_id, email, password_hash, name, role) VALUES
           ($1, $4, 'a1@rls.test', 'x', 'A1', 'admin'),
           ($2, $4, 'a2@rls.test', 'x', 'A2', 'member'),
           ($3, $5, 'b1@rls.test', 'x', 'B1', 'admin')`,
        [A1_ID, A2_ID, B1_ID, COMPANY_A, COMPANY_B],
      );

      // 4c. super_admin sees all 3 seeded users (fixture-scoped — see
      //     RLS assertions principle at top of file).
      const superSees = await client.query(
        "SELECT count(*)::int AS n FROM users WHERE id::text = ANY($1)",
        [[A1_ID, A2_ID, B1_ID]],
      );
      if (superSees.rows[0].n !== 3) {
        throw new Error(
          `super_admin SELECT users (fixture-scoped) returned ${superSees.rows[0].n} (expected 3)`,
        );
      }

      // 4c-bis. M0011 behavioral — onboarding_completed defaults to
      //     false on INSERT (the seed above does not set it) and is
      //     writable. Fixture-scoped to the seeded ids, so it asserts
      //     column semantics without coupling to live bootstrap rows.
      const pendingDefault = await client.query(
        "SELECT count(*)::int AS n FROM users WHERE id::text = ANY($1) AND onboarding_completed = false",
        [[A1_ID, A2_ID, B1_ID]],
      );
      if (pendingDefault.rows[0].n !== 3) {
        throw new Error(
          `M0011: seeded users with onboarding_completed=false (default) = ${pendingDefault.rows[0].n}, expected 3`,
        );
      }
      await client.query(
        "UPDATE users SET onboarding_completed = true WHERE id::text = $1",
        [A1_ID],
      );
      const completedOne = await client.query(
        "SELECT count(*)::int AS n FROM users WHERE id::text = ANY($1) AND onboarding_completed = true",
        [[A1_ID, A2_ID, B1_ID]],
      );
      if (completedOne.rows[0].n !== 1) {
        throw new Error(
          `M0011: after flipping one fixture, onboarding_completed=true count = ${completedOne.rows[0].n}, expected 1`,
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
        "SELECT count(*)::int AS n FROM users WHERE id::text = ANY($1)",
        [[A1_ID, A2_ID, B1_ID]],
      );
      if (adminSees.rows[0].n !== 2) {
        throw new Error(
          `admin@A SELECT users (fixture-scoped) returned ${adminSees.rows[0].n} (expected 2)`,
        );
      }

      // 4e. admin@A INSERT into company B is rejected by WITH CHECK.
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

      // ---------- company_changes ----------
      // Switch back to super_admin to seed (super_admin has INSERT policy
      // on this table; admin/member do not).
      await client.query(
        "SELECT set_config('app.current_user_role', $1, true)",
        ["super_admin"],
      );

      // 4g. super_admin INSERT 2 company_changes (one per company).
      await client.query(
        `INSERT INTO company_changes (company_id, changed_by, field_name, new_value) VALUES
           ($1, $2, 'max_users', '50'),
           ($3, $4, 'max_users', '50')`,
        [COMPANY_A, A1_ID, COMPANY_B, B1_ID],
      );

      // 4h. super_admin SELECT sees both changes (fixture-scoped).
      const superChanges = await client.query(
        "SELECT count(*)::int AS n FROM company_changes WHERE company_id::text = ANY($1)",
        [[COMPANY_A, COMPANY_B]],
      );
      if (superChanges.rows[0].n !== 2) {
        throw new Error(
          `super_admin SELECT company_changes (fixture-scoped) returned ${superChanges.rows[0].n} (expected 2)`,
        );
      }

      // 4i. super_admin UPDATE on company_changes is rejected
      //     (no UPDATE policy + no UPDATE GRANT → append-only).
      await client.query("SAVEPOINT before_changes_update");
      let changesUpdateRejected = false;
      try {
        const result = await client.query(
          "UPDATE company_changes SET new_value = 'tampered' WHERE company_id = $1",
          [COMPANY_A],
        );
        // If no error but 0 rows affected, that also counts as rejected
        // (the missing policy filtered the USING clause to no rows).
        if (result.rowCount === 0) {
          changesUpdateRejected = true;
        }
      } catch {
        changesUpdateRejected = true;
        await client.query("ROLLBACK TO SAVEPOINT before_changes_update");
      }
      if (!changesUpdateRejected) {
        throw new Error(
          "super_admin UPDATE on company_changes succeeded — append-only is broken",
        );
      }

      // 4j. super_admin DELETE on company_changes is rejected.
      await client.query("SAVEPOINT before_changes_delete");
      let changesDeleteRejected = false;
      try {
        const result = await client.query(
          "DELETE FROM company_changes WHERE company_id = $1",
          [COMPANY_A],
        );
        if (result.rowCount === 0) {
          changesDeleteRejected = true;
        }
      } catch {
        changesDeleteRejected = true;
        await client.query("ROLLBACK TO SAVEPOINT before_changes_delete");
      }
      if (!changesDeleteRejected) {
        throw new Error(
          "super_admin DELETE on company_changes succeeded — append-only is broken",
        );
      }

      // 4k. admin@A SELECT company_changes — sees only company A's row.
      await client.query(
        "SELECT set_config('app.current_user_role', $1, true)",
        ["admin"],
      );
      await client.query(
        "SELECT set_config('app.current_company_id', $1, true)",
        [COMPANY_A],
      );
      const adminChanges = await client.query(
        "SELECT count(*)::int AS n FROM company_changes WHERE company_id::text = ANY($1)",
        [[COMPANY_A, COMPANY_B]],
      );
      if (adminChanges.rows[0].n !== 1) {
        throw new Error(
          `admin@A SELECT company_changes (fixture-scoped) returned ${adminChanges.rows[0].n} (expected 1)`,
        );
      }

      // 4l. admin@A INSERT into company_changes is rejected
      //     (no admin INSERT policy).
      await client.query("SAVEPOINT before_admin_changes_insert");
      let adminChangesInsertRejected = false;
      try {
        await client.query(
          `INSERT INTO company_changes (company_id, changed_by, field_name, new_value)
           VALUES ($1, $2, 'is_active', 'false')`,
          [COMPANY_A, A1_ID],
        );
      } catch {
        adminChangesInsertRejected = true;
        await client.query("ROLLBACK TO SAVEPOINT before_admin_changes_insert");
      }
      if (!adminChangesInsertRejected) {
        throw new Error(
          "admin@A INSERT into company_changes was NOT rejected — only super_admin should INSERT",
        );
      }

      // 4m. member@A SELECT company_changes — sees own company's row
      //     (tenant_read policy admits non-super_admin).
      await client.query(
        "SELECT set_config('app.current_user_role', $1, true)",
        ["member"],
      );
      const memberChanges = await client.query(
        "SELECT count(*)::int AS n FROM company_changes WHERE company_id::text = ANY($1)",
        [[COMPANY_A, COMPANY_B]],
      );
      if (memberChanges.rows[0].n !== 1) {
        throw new Error(
          `member@A SELECT company_changes (fixture-scoped) returned ${memberChanges.rows[0].n} (expected 1)`,
        );
      }

      // ---------- onboarding_tokens ----------
      // No INSERT policy exists for any role; all writes go through
      // SECURITY DEFINER (Sprint 1). We can only verify the rejection
      // behavior here — seeded SELECT tests will land once
      // create_onboarding_token() exists.

      // 4n. super_admin INSERT into onboarding_tokens is rejected
      //     (no INSERT policy + no INSERT grant on sonar_app).
      await client.query(
        "SELECT set_config('app.current_user_role', $1, true)",
        ["super_admin"],
      );
      await client.query("SAVEPOINT before_super_tokens_insert");
      let superTokensInsertRejected = false;
      try {
        await client.query(
          `INSERT INTO onboarding_tokens (user_id, token_hash, expires_at)
           VALUES ($1, 'fake-hash', now() + interval '7 days')`,
          [A1_ID],
        );
      } catch {
        superTokensInsertRejected = true;
        await client.query("ROLLBACK TO SAVEPOINT before_super_tokens_insert");
      }
      if (!superTokensInsertRejected) {
        throw new Error(
          "super_admin INSERT into onboarding_tokens was NOT rejected — all writes must go via SECURITY DEFINER",
        );
      }

      // 4o. admin@A INSERT into onboarding_tokens is rejected.
      await client.query(
        "SELECT set_config('app.current_user_role', $1, true)",
        ["admin"],
      );
      await client.query(
        "SELECT set_config('app.current_company_id', $1, true)",
        [COMPANY_A],
      );
      await client.query("SAVEPOINT before_admin_tokens_insert");
      let adminTokensInsertRejected = false;
      try {
        await client.query(
          `INSERT INTO onboarding_tokens (user_id, token_hash, expires_at)
           VALUES ($1, 'fake-hash', now() + interval '7 days')`,
          [A1_ID],
        );
      } catch {
        adminTokensInsertRejected = true;
        await client.query("ROLLBACK TO SAVEPOINT before_admin_tokens_insert");
      }
      if (!adminTokensInsertRejected) {
        throw new Error(
          "admin@A INSERT into onboarding_tokens was NOT rejected",
        );
      }

      // ---------- cycle structure (M0006) ----------
      // sections + questions + templates + template_questions. Tests
      // include direct cross-tenant rejections AND the explicit RLS
      // recursiva cases (ANONYMITY.md §3.8.1) — admin trying to write
      // via a cross-tenant parent reference (section_id of another
      // company, or question_id of another company in a junction row).

      const SECTION_A = "cccc1111-1111-4111-8ccc-111111111111";
      const SECTION_B = "dddd1111-1111-4111-8ddd-111111111111";
      const QUESTION_A = "cccc2222-2222-4222-8ccc-222222222222";
      const QUESTION_B = "dddd2222-2222-4222-8ddd-222222222222";
      const TEMPLATE_A = "cccc3333-3333-4333-8ccc-333333333333";
      const TEMPLATE_B = "dddd3333-3333-4333-8ddd-333333333333";

      // Helper — rejects with a SAVEPOINT so the failing INSERT
      // doesn't abort the surrounding transaction.
      let spCounter = 0;
      const expectRejected = async (label, sql, params) => {
        spCounter += 1;
        const sp = `sp_${spCounter}`;
        await client.query(`SAVEPOINT ${sp}`);
        let rejected = false;
        try {
          await client.query(sql, params);
        } catch {
          rejected = true;
          await client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
        }
        if (!rejected) {
          throw new Error(`${label}: query should have been rejected`);
        }
      };

      // Fixture-scoped (see RLS assertions principle at top of file).
      // idColumn is a controlled internal constant, not user input —
      // same trust level as `table`, which is already interpolated.
      const expectCount = async (label, table, idColumn, ids, expected) => {
        const r = await client.query(
          `SELECT count(*)::int AS n FROM "${table}" WHERE ${idColumn}::text = ANY($1)`,
          [ids],
        );
        if (r.rows[0].n !== expected) {
          throw new Error(
            `${label}: SELECT ${table} (fixture-scoped) returned ${r.rows[0].n} (expected ${expected})`,
          );
        }
      };

      // 4p. Seed under super_admin (still set from 4n).
      await client.query(
        "SELECT set_config('app.current_user_role', $1, true)",
        ["super_admin"],
      );
      await client.query(
        `INSERT INTO sections (id, company_id, name) VALUES
           ($1, $3, 'Sect A'),
           ($2, $4, 'Sect B')`,
        [SECTION_A, SECTION_B, COMPANY_A, COMPANY_B],
      );
      await client.query(
        `INSERT INTO questions (id, section_id, text) VALUES
           ($1, $3, 'Q A'),
           ($2, $4, 'Q B')`,
        [QUESTION_A, QUESTION_B, SECTION_A, SECTION_B],
      );
      await client.query(
        `INSERT INTO templates (id, company_id, name) VALUES
           ($1, $3, 'T A'),
           ($2, $4, 'T B')`,
        [TEMPLATE_A, TEMPLATE_B, COMPANY_A, COMPANY_B],
      );
      // template_questions was seeded here before M0019. Post-M0019
      // the junction no longer exists; recursive RLS coverage on the
      // template-junction axis is provided by template_sections,
      // exercised in the M0014 block (search "INSERT INTO template_sections").

      // Cycle-structure fixtures: which column scopes each table to
      // the rows seeded above.
      const cycleFixtures = [
        ["sections", "id", [SECTION_A, SECTION_B]],
        ["questions", "id", [QUESTION_A, QUESTION_B]],
        ["templates", "id", [TEMPLATE_A, TEMPLATE_B]],
      ];

      // 4q. super_admin sees all 3 tables × 2 rows each.
      for (const [tbl, col, ids] of cycleFixtures) {
        await expectCount("super_admin", tbl, col, ids, 2);
      }

      // 4r. admin@A — SELECTs each table, sees 1 row (own company).
      await client.query(
        "SELECT set_config('app.current_user_role', $1, true)",
        ["admin"],
      );
      await client.query(
        "SELECT set_config('app.current_company_id', $1, true)",
        [COMPANY_A],
      );
      for (const [tbl, col, ids] of cycleFixtures) {
        await expectCount("admin@A", tbl, col, ids, 1);
      }

      // 4s. admin@A direct cross-tenant INSERT rejected (sections / templates
      //     carry company_id, so the WITH CHECK with company_id comparison
      //     fails directly — no subquery needed).
      await expectRejected(
        "admin@A cross-tenant INSERT sections",
        "INSERT INTO sections (company_id, name) VALUES ($1, 'x')",
        [COMPANY_B],
      );
      await expectRejected(
        "admin@A cross-tenant INSERT templates",
        "INSERT INTO templates (company_id, name) VALUES ($1, 'x')",
        [COMPANY_B],
      );

      // 4t. EXPLICIT RLS recursiva tests — the property §3.8.1 promises.
      //
      // 4t.1: admin@A INSERT question with section_id from B. The
      // WITH CHECK runs EXISTS(SELECT 1 FROM sections WHERE id=NEW.section_id
      // AND ...company A...); the inner sections SELECT is RLS-filtered
      // to admin@A's company, so SECTION_B is invisible and EXISTS is
      // false → rejected.
      await expectRejected(
        "admin@A recursive cross-tenant: question with section of B",
        "INSERT INTO questions (section_id, text) VALUES ($1, 'x')",
        [SECTION_B],
      );

      // (Pre-M0019 there were two more recursive RLS cases here
      // exercising template_questions on both axes — template-of-B
      // and question-of-B. The junction was dropped in M0019;
      // equivalent recursive coverage on the template-junction axis
      // lives in the M0014 template_sections fixtures (search
      // "INSERT INTO template_sections"). The questions-axis case
      // (4t.1 above) still exercises the same RLS-recursive property
      // on questions.section_id, which is the canonical example
      // documented in ANONYMITY.md §3.8.1.)

      // 4u. member@A SELECT — also sees 1 of each (member policy admits).
      await client.query(
        "SELECT set_config('app.current_user_role', $1, true)",
        ["member"],
      );
      for (const [tbl, col, ids] of cycleFixtures) {
        await expectCount("member@A", tbl, col, ids, 1);
      }

      // 4v. member@A INSERT rejected for all three — no member INSERT policy.
      await expectRejected(
        "member@A INSERT sections",
        "INSERT INTO sections (company_id, name) VALUES ($1, 'x')",
        [COMPANY_A],
      );
      await expectRejected(
        "member@A INSERT questions",
        "INSERT INTO questions (section_id, text) VALUES ($1, 'x')",
        [SECTION_A],
      );
      await expectRejected(
        "member@A INSERT templates",
        "INSERT INTO templates (company_id, name) VALUES ($1, 'x')",
        [COMPANY_A],
      );
      // (M0019 removed template_questions; member INSERT rejection
      // on the template-junction axis is covered by template_sections
      // tests in the M0014 block.)

      // ---------- find_user_for_login (M0007) ----------
      // Two cases against the same seeded users — proves COALESCE
      // differentiates correctly and the SECURITY DEFINER bypasses RLS
      // to find rows it would otherwise be blocked from reading.

      // The seeded password_hash for A1 is literal 'x' (not bcrypt-
      // formatted — bcrypt format only matters at the application
      // side where bcrypt.compare runs; the function and the table
      // don't validate). Using a fixed sentinel makes the equality
      // assertion below unambiguous.
      const A1_SEEDED_HASH = "x";
      const FAKE_HASH =
        "$2b$12$oOS9ZEwifFVCJ7MttKg6DuZjb6pK0IrrnkAX/6tFWbc/sntiWBbJ2";

      // 4w. Existing email → real seeded hash returned (COALESCE passes
      //     through u.password_hash because the LEFT JOIN matched).
      //     Also confirms SECURITY DEFINER works: the function reads
      //     users despite the calling session role (currently 'member')
      //     not having read access to the row in the policy.
      const realLookup = await client.query(
        "SELECT * FROM find_user_for_login($1)",
        ["a1@rls.test"],
      );
      if (realLookup.rows.length !== 1) {
        throw new Error(
          `find_user_for_login (existing) returned ${realLookup.rows.length} rows (expected 1)`,
        );
      }
      const real = realLookup.rows[0];
      if (real.password_hash !== A1_SEEDED_HASH) {
        throw new Error(
          `find_user_for_login (existing) password_hash=${real.password_hash}, expected '${A1_SEEDED_HASH}' (the seeded value — COALESCE should pass through, not substitute)`,
        );
      }
      if (real.user_is_active !== true) {
        throw new Error(
          `find_user_for_login (existing) user_is_active=${real.user_is_active}, expected true`,
        );
      }
      if (real.company_is_active !== true) {
        throw new Error(
          `find_user_for_login (existing) company_is_active=${real.company_is_active}, expected true`,
        );
      }
      if (real.role !== "admin") {
        throw new Error(
          `find_user_for_login (existing) role=${real.role}, expected 'admin'`,
        );
      }
      // M0019: name is now returned (topbar display). Existing user
      // has a real name threaded through.
      if (typeof real.name !== "string" || real.name.length === 0) {
        throw new Error(
          `find_user_for_login (existing) name=${JSON.stringify(real.name)}, expected a non-empty string (M0019)`,
        );
      }

      // 4x. Nonexistent email → FAKE_PASSWORD_HASH returned (COALESCE
      //     substitutes because the LEFT JOIN missed). Proves the
      //     timing-side-channel defense works: caller always gets a
      //     hash to bcrypt.compare against.
      const fakeLookup = await client.query(
        "SELECT * FROM find_user_for_login($1)",
        ["does-not-exist@nowhere.test"],
      );
      if (fakeLookup.rows.length !== 1) {
        throw new Error(
          `find_user_for_login (nonexistent) returned ${fakeLookup.rows.length} rows (expected 1)`,
        );
      }
      const fake = fakeLookup.rows[0];
      if (fake.password_hash !== FAKE_HASH) {
        throw new Error(
          `find_user_for_login (nonexistent) password_hash=${fake.password_hash}, expected the constant FAKE_PASSWORD_HASH '${FAKE_HASH}' (COALESCE should substitute when LEFT JOIN misses)`,
        );
      }
      if (fake.user_is_active !== false) {
        throw new Error(
          `find_user_for_login (nonexistent) user_is_active=${fake.user_is_active}, expected false (COALESCE default for unknown user)`,
        );
      }
      if (fake.company_is_active !== true) {
        throw new Error(
          `find_user_for_login (nonexistent) company_is_active=${fake.company_is_active}, expected true (COALESCE default — app must not branch on this)`,
        );
      }
      if (fake.role !== null) {
        throw new Error(
          `find_user_for_login (nonexistent) role=${fake.role}, expected NULL`,
        );
      }
      if (fake.id !== null) {
        throw new Error(
          `find_user_for_login (nonexistent) id=${fake.id}, expected NULL`,
        );
      }
      // M0019: name NULL for a miss (LEFT JOIN), like id/role.
      if (fake.name !== null) {
        throw new Error(
          `find_user_for_login (nonexistent) name=${JSON.stringify(fake.name)}, expected NULL`,
        );
      }

      // ---------- find_session_user (M0009) ----------
      // Two cases against a seeded session row — proves the function
      // joins sessions ↔ users correctly under SECURITY DEFINER
      // (sessions has no RLS but users does; the JOIN would be
      // blocked without the bypass) and returns 0 rows when the
      // token is unknown.

      const SESSION_TOKEN_A = "session-token-a1-fixed-for-testing";
      const SESSION_EXPIRES = new Date(Date.now() + 24 * 60 * 60 * 1000);

      // Switch to super_admin so we can INSERT into sessions
      // without leaning on adapter-shaped writes. sessions has no
      // RLS (per src/db/schema/sessions.ts), but sonar_app needs the
      // DML grant — confirmed by 5b's grant count.
      await client.query(
        "SELECT set_config('app.current_user_role', $1, true)",
        ["super_admin"],
      );
      await client.query(
        `INSERT INTO sessions (session_token, user_id, expires)
         VALUES ($1, $2, $3)`,
        [SESSION_TOKEN_A, A1_ID, SESSION_EXPIRES],
      );

      // 4z. Existing session token → 1 row with joined session +
      //     user fields. Confirms SECURITY DEFINER bypasses RLS:
      //     even though the calling session role here is super_admin
      //     (which would see users anyway), the test still proves
      //     the JOIN works — and the production path runs with
      //     dbPublic having no tenant context at all, which is
      //     where RLS would otherwise drop rows.
      const sessionLookup = await client.query(
        "SELECT * FROM find_session_user($1)",
        [SESSION_TOKEN_A],
      );
      if (sessionLookup.rows.length !== 1) {
        throw new Error(
          `find_session_user (existing) returned ${sessionLookup.rows.length} rows (expected 1)`,
        );
      }
      const session = sessionLookup.rows[0];
      if (session.session_token !== SESSION_TOKEN_A) {
        throw new Error(
          `find_session_user (existing) session_token=${session.session_token}, expected '${SESSION_TOKEN_A}'`,
        );
      }
      if (session.user_id !== A1_ID) {
        throw new Error(
          `find_session_user (existing) user_id=${session.user_id}, expected '${A1_ID}'`,
        );
      }
      if (session.user_email !== "a1@rls.test") {
        throw new Error(
          `find_session_user (existing) user_email=${session.user_email}, expected 'a1@rls.test'`,
        );
      }
      if (session.user_role !== "admin") {
        throw new Error(
          `find_session_user (existing) user_role=${session.user_role}, expected 'admin'`,
        );
      }
      if (session.user_company_id !== COMPANY_A) {
        throw new Error(
          `find_session_user (existing) user_company_id=${session.user_company_id}, expected '${COMPANY_A}'`,
        );
      }
      if (session.user_is_active !== true) {
        throw new Error(
          `find_session_user (existing) user_is_active=${session.user_is_active}, expected true`,
        );
      }
      // No password_hash column — the function returns the narrow
      // hydration shape, not the full user record. This assertion
      // is structural (a SELECT * surfaces every column the function
      // returns).
      if ("password_hash" in session) {
        throw new Error(
          "find_session_user (existing) leaked password_hash — function shape must stay narrow",
        );
      }

      // 4aa. Nonexistent token → 0 rows (not 1 row of NULLs — this
      //      is INNER JOIN behavior, distinct from find_user_for_login
      //      which always returns one row by design). No timing
      //      defense here: session tokens are unguessable, so 0-vs-1
      //      timing leak is not a meaningful threat.
      const missingLookup = await client.query(
        "SELECT * FROM find_session_user($1)",
        ["nonexistent-token"],
      );
      if (missingLookup.rows.length !== 0) {
        throw new Error(
          `find_session_user (nonexistent) returned ${missingLookup.rows.length} rows (expected 0)`,
        );
      }

      // 4ab. consume_onboarding_token with a nonexistent raw token.
      //      The only consume path exercisable in M0010: it needs no
      //      seeded fixture (the token simply doesn't exist). It
      //      proves three things at once:
      //        - the anchored LEFT JOIN returns exactly ONE row even
      //          for an invalid token (the F4 fix — the prompt's
      //          original INNER JOIN would have returned zero);
      //        - sonar_app can EXECUTE the SECURITY DEFINER (the
      //          M0010 GRANT works — a missing grant errors here
      //          before any value is returned);
      //        - the return shape is consistent (user_id NULL, not a
      //          missing column).
      //      success / already_used now run as T1 / T3 in the M0012
      //      block below; expired is documentation-only by design
      //      (see header NOTE + the M0012 block).
      const consumeInvalid = await client.query(
        "SELECT * FROM consume_onboarding_token($1, $2)",
        ["not-a-real-token", "fake-hash"],
      );
      if (consumeInvalid.rows.length !== 1) {
        throw new Error(
          `consume_onboarding_token (invalid) returned ${consumeInvalid.rows.length} rows (expected 1 — anchored LEFT JOIN must always return one row)`,
        );
      }
      const consumeRow = consumeInvalid.rows[0];
      if (consumeRow.success !== false) {
        throw new Error(
          `consume_onboarding_token (invalid) success=${consumeRow.success}, expected false`,
        );
      }
      if (consumeRow.error_reason !== "invalid_token") {
        throw new Error(
          `consume_onboarding_token (invalid) error_reason=${consumeRow.error_reason}, expected 'invalid_token'`,
        );
      }
      if (consumeRow.user_id !== null) {
        throw new Error(
          `consume_onboarding_token (invalid) user_id=${consumeRow.user_id}, expected null`,
        );
      }

      // ── M0012 — create_onboarding_token + consume fix (T1,T3-T8) ──
      //
      // One big transaction (BEGIN ~L150, single ROLLBACK below) —
      // NOT rollback-per-test. Per-test isolation is by DISTINCT
      // fixture UUIDs (ONB1..ONB6 + a never-seeded id for T4), so a
      // failure in one test cannot cascade into another. The
      // create/consume functions are SECURITY DEFINER (owned by
      // neondb_owner, rolbypassrls=true) so they write through FORCE
      // RLS regardless of session role; we still set super_admin
      // context here because the FIXTURE seeding (INSERT users) and
      // the ASSERTIONS (SELECT onboarding_tokens) run as sonar_app
      // and need the super_admin policies.
      //
      // T2 (expired) is intentionally NOT here: db:check is
      // sonar_app-only and there is no granted path to create an
      // expired token in a single transaction (NOW() is constant per
      // txn; create_onboarding_token guards p_ttl_hours > 0). That
      // impossibility is itself the security property of the
      // write-restricted token model — see the M0012 migration
      // header. Pattern established in M0010: the sonar_app-only
      // db:check invariant prevails over completeness; the expired
      // branch is covered by structural identity + the claim's
      // expires_at re-check + human review.
      await client.query(
        "SELECT set_config('app.current_user_role', 'super_admin', true)",
      );

      const ONB1 = "eeee0001-eeee-4001-8eee-000000000001";
      const ONB2 = "eeee0002-eeee-4002-8eee-000000000002";
      const ONB3 = "eeee0003-eeee-4003-8eee-000000000003";
      const ONB4 = "eeee0004-eeee-4004-8eee-000000000004";
      const ONB5 = "eeee0005-eeee-4005-8eee-000000000005";
      const ONB6 = "eeee0006-eeee-4006-8eee-000000000006";
      const ONB_ABSENT = "eeee9999-eeee-4999-8eee-000000000999";

      // Seed dedicated members in COMPANY_A. is_active /
      // onboarding_completed are set per the test the row serves.
      await client.query(
        `INSERT INTO users (id, company_id, email, password_hash, name, role, is_active, onboarding_completed) VALUES
          ($1,  $7, 'onb1@m0012.test', 'prov', 'ONB1', 'member', true,  false),
          ($2,  $7, 'onb2@m0012.test', 'prov', 'ONB2', 'member', true,  true),
          ($3,  $7, 'onb3@m0012.test', 'prov', 'ONB3', 'member', false, false),
          ($4,  $7, 'onb4@m0012.test', 'prov', 'ONB4', 'member', true,  false),
          ($5,  $7, 'onb5@m0012.test', 'prov', 'ONB5', 'member', true,  false),
          ($6,  $7, 'onb6@m0012.test', 'prov', 'ONB6', 'member', true,  false)`,
        [ONB1, ONB2, ONB3, ONB4, ONB5, ONB6, COMPANY_A],
      );

      const sha256Hex = async (raw) =>
        (
          await client.query(
            "SELECT encode(sha256(convert_to($1, 'UTF8')), 'hex') AS h",
            [raw],
          )
        ).rows[0].h;

      // ── T1 — consume success ──────────────────────────────────
      const raw1 = randomBytes(32).toString("hex");
      const c1 = await client.query(
        "SELECT * FROM create_onboarding_token($1, $2, $3)",
        [ONB1, raw1, 72],
      );
      if (c1.rows[0].success !== true) {
        throw new Error(
          `T1 create_onboarding_token success=${c1.rows[0].success}, expected true (error_reason=${c1.rows[0].error_reason})`,
        );
      }
      const t1 = await client.query(
        "SELECT * FROM consume_onboarding_token($1, $2)",
        [raw1, "NEWHASH1"],
      );
      if (t1.rows[0].success !== true) {
        throw new Error(
          `T1 consume success=${t1.rows[0].success}, expected true (error_reason=${t1.rows[0].error_reason})`,
        );
      }
      const u1 = await client.query(
        "SELECT password_hash, onboarding_completed, email_verified FROM users WHERE id = $1",
        [ONB1],
      );
      if (u1.rows[0].password_hash !== "NEWHASH1") {
        throw new Error(
          `T1 password_hash=${u1.rows[0].password_hash}, expected 'NEWHASH1' (provisional must be overwritten)`,
        );
      }
      if (u1.rows[0].onboarding_completed !== true) {
        throw new Error(
          `T1 onboarding_completed=${u1.rows[0].onboarding_completed}, expected true`,
        );
      }
      if (u1.rows[0].email_verified === null) {
        throw new Error("T1 email_verified is null, expected a timestamp");
      }
      const tok1 = await client.query(
        "SELECT consumed_at FROM onboarding_tokens WHERE user_id = $1",
        [ONB1],
      );
      if (tok1.rows.length !== 1 || tok1.rows[0].consumed_at === null) {
        throw new Error(
          `T1 onboarding_tokens row not consumed (rows=${tok1.rows.length}, consumed_at=${tok1.rows[0]?.consumed_at})`,
        );
      }

      // ── T3 — consume already_used (dedicated ONB6) ────────────
      const raw6 = randomBytes(32).toString("hex");
      await client.query(
        "SELECT * FROM create_onboarding_token($1, $2, $3)",
        [ONB6, raw6, 72],
      );
      const t3first = await client.query(
        "SELECT * FROM consume_onboarding_token($1, $2)",
        [raw6, "H6"],
      );
      if (t3first.rows[0].success !== true) {
        throw new Error(
          `T3 first consume success=${t3first.rows[0].success}, expected true`,
        );
      }
      const t3second = await client.query(
        "SELECT * FROM consume_onboarding_token($1, $2)",
        [raw6, "H6"],
      );
      if (
        t3second.rows[0].success !== false ||
        t3second.rows[0].error_reason !== "already_used"
      ) {
        throw new Error(
          `T3 second consume: success=${t3second.rows[0].success} error_reason=${t3second.rows[0].error_reason}, expected false/already_used`,
        );
      }

      // ── T4 — create user_not_found ────────────────────────────
      const t4 = await client.query(
        "SELECT * FROM create_onboarding_token($1, $2, $3)",
        [ONB_ABSENT, randomBytes(32).toString("hex"), 72],
      );
      if (
        t4.rows[0].success !== false ||
        t4.rows[0].error_reason !== "user_not_found"
      ) {
        throw new Error(
          `T4: success=${t4.rows[0].success} error_reason=${t4.rows[0].error_reason}, expected false/user_not_found`,
        );
      }

      // ── T5 — create already_onboarded (ONB2) ──────────────────
      const t5 = await client.query(
        "SELECT * FROM create_onboarding_token($1, $2, $3)",
        [ONB2, randomBytes(32).toString("hex"), 72],
      );
      if (
        t5.rows[0].success !== false ||
        t5.rows[0].error_reason !== "already_onboarded"
      ) {
        throw new Error(
          `T5: success=${t5.rows[0].success} error_reason=${t5.rows[0].error_reason}, expected false/already_onboarded`,
        );
      }

      // ── T6 — create user_inactive (ONB3) ──────────────────────
      const t6 = await client.query(
        "SELECT * FROM create_onboarding_token($1, $2, $3)",
        [ONB3, randomBytes(32).toString("hex"), 72],
      );
      if (
        t6.rows[0].success !== false ||
        t6.rows[0].error_reason !== "user_inactive"
      ) {
        throw new Error(
          `T6: success=${t6.rows[0].success} error_reason=${t6.rows[0].error_reason}, expected false/user_inactive`,
        );
      }

      // ── T7 — create success: row + hash + expiry (±1min) ──────
      const raw7 = randomBytes(32).toString("hex");
      const t7 = await client.query(
        "SELECT * FROM create_onboarding_token($1, $2, $3)",
        [ONB4, raw7, 72],
      );
      if (t7.rows[0].success !== true) {
        throw new Error(
          `T7: success=${t7.rows[0].success}, expected true (error_reason=${t7.rows[0].error_reason})`,
        );
      }
      const tok7 = await client.query(
        `SELECT token_hash, consumed_at,
                (expires_at BETWEEN NOW() + interval '72 hours' - interval '1 minute'
                                AND NOW() + interval '72 hours' + interval '1 minute') AS ttl_ok
         FROM onboarding_tokens WHERE user_id = $1`,
        [ONB4],
      );
      if (tok7.rows.length !== 1) {
        throw new Error(
          `T7 onboarding_tokens rows=${tok7.rows.length}, expected 1`,
        );
      }
      if (tok7.rows[0].token_hash !== (await sha256Hex(raw7))) {
        throw new Error("T7 token_hash != sha256(raw7)");
      }
      if (tok7.rows[0].consumed_at !== null) {
        throw new Error("T7 consumed_at not null on a fresh token");
      }
      if (tok7.rows[0].ttl_ok !== true) {
        throw new Error("T7 expires_at not within now+72h ±1min");
      }

      // ── T8 — create invalidates previous (ONB5) ───────────────
      const raw8a = randomBytes(32).toString("hex");
      const raw8b = randomBytes(32).toString("hex");
      await client.query(
        "SELECT * FROM create_onboarding_token($1, $2, $3)",
        [ONB5, raw8a, 72],
      );
      await client.query(
        "SELECT * FROM create_onboarding_token($1, $2, $3)",
        [ONB5, raw8b, 72],
      );
      const tok8 = await client.query(
        "SELECT token_hash, consumed_at FROM onboarding_tokens WHERE user_id = $1",
        [ONB5],
      );
      if (tok8.rows.length !== 2) {
        throw new Error(
          `T8 onboarding_tokens rows=${tok8.rows.length}, expected 2 (prior kept as audit trail)`,
        );
      }
      const hash8a = await sha256Hex(raw8a);
      const hash8b = await sha256Hex(raw8b);
      const row8a = tok8.rows.find((r) => r.token_hash === hash8a);
      const row8b = tok8.rows.find((r) => r.token_hash === hash8b);
      if (!row8a || row8a.consumed_at === null) {
        throw new Error(
          "T8 first token not invalidated (consumed_at should be set by the 2nd create)",
        );
      }
      if (!row8b || row8b.consumed_at !== null) {
        throw new Error("T8 second token should be live (consumed_at null)");
      }

      // ── M0036 — peek_onboarding_token (P1–P6) ─────────────────
      //
      // Reuses the M0012 fixtures above (the peek door reads the same
      // onboarding_tokens rows the create/consume tests minted).
      // Boolean-only contract: every assertion is on a bare
      // true/false — there is nothing else the function may return,
      // which is itself the anti-enumeration property under test.
      const peek = async (raw) =>
        (await client.query("SELECT peek_onboarding_token($1) AS ok", [raw]))
          .rows[0].ok;

      // P1 — nonexistent raw token → false.
      if ((await peek(randomBytes(32).toString("hex"))) !== false) {
        throw new Error("P1: peek(nonexistent) returned true, expected false");
      }

      // P2 — live token (raw8b, minted in T8, never consumed) → true.
      if ((await peek(raw8b)) !== true) {
        throw new Error("P2: peek(live token) returned false, expected true");
      }

      // P3 — consumed token (raw6, consumed in T3) → false.
      if ((await peek(raw6)) !== false) {
        throw new Error("P3: peek(consumed) returned true, expected false");
      }

      // P4 — resend-invalidated token (raw8a, superseded in T8) → false.
      if ((await peek(raw8a)) !== false) {
        throw new Error("P4: peek(invalidated) returned true, expected false");
      }

      // P5 — user deactivated AFTER the token was minted (ONB4/raw7,
      // live from T7): peek flips to false, and back to true on
      // reactivation — proves the predicate reads USER state, not just
      // token state. The UPDATEs run as sonar_app under the
      // super_admin session var (users_super_admin_all, M0001);
      // RETURNING asserts the policy actually admitted the row instead
      // of silently filtering it.
      const p5off = await client.query(
        "UPDATE users SET is_active = false WHERE id = $1 RETURNING id",
        [ONB4],
      );
      if (p5off.rows.length !== 1) {
        throw new Error("P5: fixture UPDATE (deactivate ONB4) hit 0 rows");
      }
      if ((await peek(raw7)) !== false) {
        throw new Error(
          "P5: peek(user inactive) returned true, expected false",
        );
      }
      const p5on = await client.query(
        "UPDATE users SET is_active = true WHERE id = $1 RETURNING id",
        [ONB4],
      );
      if (p5on.rows.length !== 1) {
        throw new Error("P5: fixture UPDATE (reactivate ONB4) hit 0 rows");
      }
      if ((await peek(raw7)) !== true) {
        throw new Error(
          "P5: peek(user reactivated) returned false, expected true",
        );
      }

      // P6 — user already onboarded (flip onboarding_completed on
      // ONB4) → false. Restored afterwards so the fixture ends in its
      // T7 state.
      await client.query(
        "UPDATE users SET onboarding_completed = true WHERE id = $1",
        [ONB4],
      );
      if ((await peek(raw7)) !== false) {
        throw new Error(
          "P6: peek(already onboarded) returned true, expected false",
        );
      }
      await client.query(
        "UPDATE users SET onboarding_completed = false WHERE id = $1",
        [ONB4],
      );

      // ── M0044 — password reset on the token machinery (R1–R9) ──
      //
      // Same transaction and super_admin fixture context as M0012/M0036.
      // The three functions take a purpose; a token works only for its
      // own purpose, reset is only for onboarded non-super_admin users,
      // and a new token invalidates only the same purpose's live tokens.
      const RST1 = "eeee0101-eeee-4101-8eee-000000000101"; // onboarded member
      const RST2 = "eeee0102-eeee-4102-8eee-000000000102"; // super_admin
      const RST3 = "eeee0103-eeee-4103-8eee-000000000103"; // pending member
      await client.query(
        `INSERT INTO users (id, company_id, email, password_hash, name, role, is_active, onboarding_completed) VALUES
          ($1, $4,   'rst1@m0044.test', 'OLD1', 'RST1', 'member',      true, true),
          ($2, NULL, 'rst2@m0044.test', 'OLD2', 'RST2', 'super_admin', true, true),
          ($3, $4,   'rst3@m0044.test', 'OLD3', 'RST3', 'member',      true, false)`,
        [RST1, RST2, RST3, COMPANY_A],
      );
      const createFor = async (userId, raw, ttl, purpose) =>
        (
          await client.query(
            "SELECT * FROM create_onboarding_token($1, $2, $3, $4)",
            [userId, raw, ttl, purpose],
          )
        ).rows[0];
      const consumeFor = async (raw, passwordHash, purpose) =>
        (
          await client.query(
            "SELECT * FROM consume_onboarding_token($1, $2, $3)",
            [raw, passwordHash, purpose],
          )
        ).rows[0];
      const peekFor = async (raw, purpose) =>
        (
          await client.query(
            "SELECT peek_onboarding_token($1, $2) AS ok",
            [raw, purpose],
          )
        ).rows[0].ok;

      // R1 — reset token for an onboarded member: 1h, purpose stored.
      const rawR1 = randomBytes(32).toString("hex");
      const r1 = await createFor(RST1, rawR1, 1, "password_reset");
      if (r1.success !== true) {
        throw new Error(`M0044 R1: create reset success=${r1.success} (${r1.error_reason}), expected true`);
      }
      const r1row = await client.query(
        `SELECT purpose,
                abs(extract(epoch FROM (expires_at - (now() + interval '1 hour')))) < 60 AS one_hour
           FROM onboarding_tokens WHERE token_hash = $1`,
        [await sha256Hex(rawR1)],
      );
      if (r1row.rows[0]?.purpose !== "password_reset" || r1row.rows[0]?.one_hour !== true) {
        throw new Error(`M0044 R1: token row purpose=${r1row.rows[0]?.purpose} one_hour=${r1row.rows[0]?.one_hour}`);
      }

      // R2 — peek is per purpose.
      if ((await peekFor(rawR1, "password_reset")) !== true) {
        throw new Error("M0044 R2: peek(reset token, password_reset) returned false, expected true");
      }
      if ((await peekFor(rawR1, "onboarding")) !== false) {
        throw new Error("M0044 R2: peek(reset token, onboarding) returned true, expected false");
      }

      // R3 — a reset token consumed as onboarding is an unknown token:
      // invalid_token, no user data, token left untouched.
      const r3 = await consumeFor(rawR1, "WRONG", "onboarding");
      if (r3.success !== false || r3.error_reason !== "invalid_token" || r3.user_id !== null || r3.user_email !== null) {
        throw new Error(
          `M0044 R3: cross-purpose consume success=${r3.success} reason=${r3.error_reason} user_id=${r3.user_id}, expected false/invalid_token/null`,
        );
      }

      // R4 — consume as password_reset: password replaced, single use.
      const r4 = await consumeFor(rawR1, "NEWRST1", "password_reset");
      if (r4.success !== true || r4.user_email !== "rst1@m0044.test") {
        throw new Error(`M0044 R4: reset consume success=${r4.success} reason=${r4.error_reason}`);
      }
      const r4user = await client.query(
        "SELECT password_hash FROM users WHERE id = $1",
        [RST1],
      );
      if (r4user.rows[0].password_hash !== "NEWRST1") {
        throw new Error("M0044 R4: password_hash not replaced by the reset");
      }
      const r4again = await consumeFor(rawR1, "AGAIN", "password_reset");
      if (r4again.success !== false || r4again.error_reason !== "already_used") {
        throw new Error(`M0044 R4: second consume reason=${r4again.error_reason}, expected already_used`);
      }

      // R5 — a new reset request invalidates the previous reset link.
      const rawR5a = randomBytes(32).toString("hex");
      const rawR5b = randomBytes(32).toString("hex");
      await createFor(RST1, rawR5a, 1, "password_reset");
      await createFor(RST1, rawR5b, 1, "password_reset");
      if ((await peekFor(rawR5a, "password_reset")) !== false || (await peekFor(rawR5b, "password_reset")) !== true) {
        throw new Error("M0044 R5: the newer reset link must supersede the older one");
      }

      // R6 — pending member: no reset (the app sends an onboarding link).
      const r6 = await createFor(RST3, randomBytes(32).toString("hex"), 1, "password_reset");
      if (r6.success !== false || r6.error_reason !== "not_onboarded") {
        throw new Error(`M0044 R6: reset for pending user reason=${r6.error_reason}, expected not_onboarded`);
      }

      // R7 — super_admin is never reset through the portal.
      const r7 = await createFor(RST2, randomBytes(32).toString("hex"), 1, "password_reset");
      if (r7.success !== false || r7.error_reason !== "not_allowed") {
        throw new Error(`M0044 R7: reset for super_admin reason=${r7.error_reason}, expected not_allowed`);
      }

      // R8 — unknown purpose rejected.
      const r8 = await createFor(RST1, randomBytes(32).toString("hex"), 1, "bogus");
      if (r8.success !== false || r8.error_reason !== "invalid_purpose") {
        throw new Error(`M0044 R8: bogus purpose reason=${r8.error_reason}, expected invalid_purpose`);
      }

      // R9 — invalidation is scoped to the purpose: RST3's live
      // onboarding token survives a reset token minted after RST3
      // finishes onboarding.
      const rawR9 = randomBytes(32).toString("hex");
      await createFor(RST3, rawR9, 72, "onboarding");
      await client.query(
        "UPDATE users SET onboarding_completed = true WHERE id = $1",
        [RST3],
      );
      const r9 = await createFor(RST3, randomBytes(32).toString("hex"), 1, "password_reset");
      if (r9.success !== true) {
        throw new Error(`M0044 R9: reset create success=${r9.success} (${r9.error_reason})`);
      }
      const r9row = await client.query(
        "SELECT consumed_at FROM onboarding_tokens WHERE token_hash = $1",
        [await sha256Hex(rawR9)],
      );
      if (r9row.rows[0]?.consumed_at !== null) {
        throw new Error("M0044 R9: a reset token invalidated an onboarding token (must be per purpose)");
      }

      // R10 — catalog: column + CHECK, the new signatures only, EXECUTE
      // for sonar_app and not for PUBLIC.
      const r10col = await client.query(
        `SELECT is_nullable, column_default FROM information_schema.columns
          WHERE table_name = 'onboarding_tokens' AND column_name = 'purpose'`,
      );
      if (r10col.rows[0]?.is_nullable !== "NO" || !String(r10col.rows[0]?.column_default).includes("onboarding")) {
        throw new Error("M0044 R10: onboarding_tokens.purpose missing, nullable or without the 'onboarding' default");
      }
      const r10check = await client.query(
        "SELECT 1 FROM pg_constraint WHERE conname = 'onboarding_tokens_purpose_valid'",
      );
      if (r10check.rows.length !== 1) {
        throw new Error("M0044 R10: CHECK onboarding_tokens_purpose_valid missing");
      }
      const r10sigs = await client.query(
        `SELECT p.oid::regprocedure::text AS sig,
                has_function_privilege('sonar_app', p.oid, 'EXECUTE') AS app_exec,
                has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public'
            AND p.proname IN ('create_onboarding_token', 'consume_onboarding_token', 'peek_onboarding_token')
          ORDER BY 1`,
      );
      const r10expected = [
        "consume_onboarding_token(text,text,text)",
        "create_onboarding_token(uuid,text,integer,text)",
        "peek_onboarding_token(text,text)",
      ];
      const r10got = r10sigs.rows.map((r) => r.sig);
      if (JSON.stringify(r10got) !== JSON.stringify(r10expected)) {
        throw new Error(`M0044 R10: token function signatures ${JSON.stringify(r10got)}, expected ${JSON.stringify(r10expected)}`);
      }
      for (const r of r10sigs.rows) {
        if (r.app_exec !== true || r.public_exec !== false) {
          throw new Error(`M0044 R10: ${r.sig} sonar_app EXECUTE=${r.app_exec} PUBLIC EXECUTE=${r.public_exec}, expected true/false`);
        }
      }

      // 4z. M0014 behavioral — AFTER INSERT trigger seeds new companies
      //     (proven by the fixture A/B inserted in 4b), BEFORE DELETE
      //     trigger and CHECK constraint protect system rows, RLS
      //     isolates evaluator_role_categories across tenants.
      await client.query(
        "SELECT set_config('app.current_user_role', 'super_admin', true)",
      );

      // 4z-1. The AFTER INSERT trigger fired during 4b: both fixture
      //       companies should have exactly 6 system categories
      //       (M0024 added 'subordinate'/Liderados; M0043 'feedback_owner').
      const seededCount = await client.query(
        `SELECT company_id::text AS company_id, COUNT(*)::int AS n
           FROM evaluator_role_categories
          WHERE company_id::text = ANY($1) AND is_system = true
          GROUP BY company_id`,
        [[COMPANY_A, COMPANY_B]],
      );
      if (
        seededCount.rows.length !== 2 ||
        !seededCount.rows.every((r) => r.n === 6)
      ) {
        throw new Error(
          `M0014 trigger: expected each fixture company to have 6 system categories, got ${JSON.stringify(seededCount.rows)}`,
        );
      }

      // 4z-2. BEFORE DELETE trigger rejects DELETE of is_system rows.
      await client.query("SAVEPOINT before_m0014_system_delete");
      let systemDeleteRejected = false;
      try {
        await client.query(
          `DELETE FROM evaluator_role_categories
            WHERE company_id::text = $1 AND slug = 'self'`,
          [COMPANY_A],
        );
      } catch (err) {
        if (/Cannot delete system role category/.test(String(err))) {
          systemDeleteRejected = true;
        } else {
          throw err;
        }
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0014_system_delete");
      if (!systemDeleteRejected) {
        throw new Error(
          "M0014: BEFORE DELETE trigger did not reject system row removal",
        );
      }

      // 4z-3. CHECK constraint rejects soft-delete of is_system rows.
      await client.query("SAVEPOINT before_m0014_system_softdelete");
      let systemSoftDeleteRejected = false;
      try {
        await client.query(
          `UPDATE evaluator_role_categories SET is_active = false
            WHERE company_id::text = $1 AND slug = 'manager'`,
          [COMPANY_A],
        );
      } catch (err) {
        if (/system_always_active|check constraint/i.test(String(err))) {
          systemSoftDeleteRejected = true;
        } else {
          throw err;
        }
      }
      await client.query(
        "ROLLBACK TO SAVEPOINT before_m0014_system_softdelete",
      );
      if (!systemSoftDeleteRejected) {
        throw new Error(
          "M0014: CHECK evaluator_role_categories_system_always_active did not reject soft-delete of system row",
        );
      }

      // 4z-4. RLS: admin@A sees only A's 5 categories, not B's.
      await client.query(
        "SELECT set_config('app.current_user_role', $1, true)",
        ["admin"],
      );
      await client.query(
        "SELECT set_config('app.current_company_id', $1, true)",
        [COMPANY_A],
      );
      const adminASees = await client.query(
        "SELECT COUNT(*)::int AS n FROM evaluator_role_categories",
      );
      if (adminASees.rows[0].n !== 6) {
        throw new Error(
          `M0014 RLS: admin@A sees ${adminASees.rows[0].n} categories (expected 6 — own company only)`,
        );
      }

      // 4z-5. Cross-tenant INSERT rejected by RLS WITH CHECK clause.
      await client.query("SAVEPOINT before_m0014_cross_tenant");
      let crossTenantRejected = false;
      try {
        await client.query(
          `INSERT INTO evaluator_role_categories
             (company_id, slug, display_name, hierarchy_level, is_system)
           VALUES ($1, 'cross-tenant-injection', 'X', 100, false)`,
          [COMPANY_B],
        );
      } catch (err) {
        if (/row.level security|new row violates/i.test(String(err))) {
          crossTenantRejected = true;
        } else {
          throw err;
        }
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0014_cross_tenant");
      if (!crossTenantRejected) {
        throw new Error(
          "M0014 RLS: cross-tenant category INSERT was not rejected",
        );
      }

      // 4z-6. Member can SELECT own company's categories but not INSERT.
      await client.query(
        "SELECT set_config('app.current_user_role', $1, true)",
        ["member"],
      );
      const memberSees = await client.query(
        "SELECT COUNT(*)::int AS n FROM evaluator_role_categories",
      );
      if (memberSees.rows[0].n !== 6) {
        throw new Error(
          `M0014 RLS: member@A sees ${memberSees.rows[0].n} categories (expected 6)`,
        );
      }

      await client.query("SAVEPOINT before_m0014_member_insert");
      let memberInsertRejected = false;
      try {
        await client.query(
          `INSERT INTO evaluator_role_categories
             (company_id, slug, display_name, hierarchy_level, is_system)
           VALUES ($1, 'mem-attempt', 'X', 30, false)`,
          [COMPANY_A],
        );
      } catch (err) {
        if (/row.level security|new row violates|permission denied/i.test(String(err))) {
          memberInsertRejected = true;
        } else {
          throw err;
        }
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0014_member_insert");
      if (!memberInsertRejected) {
        throw new Error(
          "M0014 RLS: member INSERT was not rejected (members must be SELECT-only)",
        );
      }

      // 4aa. M0015 behavioral — state machine transitions, snapshot
      //      creation trigger, immutability + super_admin bypass,
      //      idempotency, cron orchestrator, CHECK constraints.
      //      15 sub-tests as enumerated in the M0015 pre-impl spec.
      await client.query(
        "SELECT set_config('app.current_user_role', 'super_admin', true)",
      );

      // Reuses the M0006 fixture (SECTION_A / QUESTION_A / TEMPLATE_A in
      // COMPANY_A, seeded at 4p) plus a fresh template_sections junction
      // — the snapshot of M0015's cycles will pick those up.
      await client.query(
        `INSERT INTO template_sections (template_id, section_id, display_order)
         VALUES ($1, $2, 100)`,
        [TEMPLATE_A, SECTION_A],
      );

      // ---- Fixture cycles
      const CYCLE_DIRECT = "22222222-aaaa-4222-8222-000000000001"; // tests 5-11
      const CYCLE_FOR_CRON_ACTIVATE = "22222222-aaaa-4222-8222-000000000002";
      const CYCLE_FOR_CRON_CLOSE = "22222222-aaaa-4222-8222-000000000003";
      const CYCLE_FOR_CASCADE = "22222222-aaaa-4222-8222-000000000004";

      // Direct test cycle — far future, will be activated/closed manually.
      await client.query(
        `INSERT INTO cycles (
           id, company_id, name, scale_id,
           evaluation_period_start, evaluation_period_end,
           response_window_start, response_window_end
         ) VALUES (
           $1, $2, 'M0015 direct',
           (SELECT id FROM scales WHERE company_id = $2 AND name = 'Concordância' AND is_system = true),
           now() + interval '60 days', now() + interval '90 days',
           now() + interval '91 days', now() + interval '120 days'
         )`,
        [CYCLE_DIRECT, COMPANY_A],
      );

      // Cron-activation cycle — response_window_start in the past so
      // cycle_run_daily picks it up.
      await client.query(
        `INSERT INTO cycles (
           id, company_id, name, scale_id,
           evaluation_period_start, evaluation_period_end,
           response_window_start, response_window_end
         ) VALUES (
           $1, $2, 'M0015 cron-activate',
           (SELECT id FROM scales WHERE company_id = $2 AND name = 'Concordância' AND is_system = true),
           now() - interval '90 days', now() - interval '30 days',
           now() - interval '29 days', now() + interval '30 days'
         )`,
        [CYCLE_FOR_CRON_ACTIVATE, COMPANY_A],
      );

      // Cron-close cycle — inserted directly as 'active' with past
      // response_window_end so cycle_run_daily picks it up to close.
      // activated_at must be set (CHECK constraint).
      await client.query(
        `INSERT INTO cycles (
           id, company_id, name, status, activated_at,
           scale_id, scale_name, scale_labels,
           evaluation_period_start, evaluation_period_end,
           response_window_start, response_window_end
         ) VALUES (
           $1, $2, 'M0015 cron-close', 'active', now() - interval '20 days',
           (SELECT id FROM scales WHERE company_id = $2 AND name = 'Concordância' AND is_system = true),
           'Concordância',
           (SELECT labels FROM scales WHERE company_id = $2 AND name = 'Concordância' AND is_system = true),
           now() - interval '120 days', now() - interval '60 days',
           now() - interval '59 days', now() - interval '10 days'
         )`,
        [CYCLE_FOR_CRON_CLOSE, COMPANY_A],
      );

      // Cascade-delete cycle — will be activated to get a snapshot,
      // then deleted by super_admin to test cascade with the bypass.
      await client.query(
        `INSERT INTO cycles (
           id, company_id, name, scale_id,
           evaluation_period_start, evaluation_period_end,
           response_window_start, response_window_end
         ) VALUES (
           $1, $2, 'M0015 cascade',
           (SELECT id FROM scales WHERE company_id = $2 AND name = 'Concordância' AND is_system = true),
           now() + interval '60 days', now() + interval '90 days',
           now() + interval '91 days', now() + interval '120 days'
         )`,
        [CYCLE_FOR_CASCADE, COMPANY_A],
      );

      // ============================================================
      // Tests 8, 9: draft -> active triggers snapshot AND fills
      //             activated_at
      // ============================================================
      await client.query(
        `UPDATE cycles SET status = 'active' WHERE id = $1`,
        [CYCLE_DIRECT],
      );
      const afterActivate = await client.query(
        `SELECT status, activated_at FROM cycles WHERE id = $1`,
        [CYCLE_DIRECT],
      );
      if (afterActivate.rows[0].status !== "active") {
        throw new Error(`M0015 test 8: status not active after UPDATE`);
      }
      if (afterActivate.rows[0].activated_at === null) {
        throw new Error(`M0015 test 9: activated_at not auto-filled`);
      }
      const snapshotCheck = await client.query(
        `SELECT
           (SELECT count(*) FROM cycle_snapshot_sections WHERE cycle_id = $1)::int AS s,
           (SELECT count(*) FROM cycle_snapshot_questions WHERE cycle_id = $1)::int AS q,
           (SELECT count(*) FROM cycle_snapshot_templates WHERE cycle_id = $1)::int AS t`,
        [CYCLE_DIRECT],
      );
      if (
        snapshotCheck.rows[0].s !== 1 ||
        snapshotCheck.rows[0].q !== 1 ||
        snapshotCheck.rows[0].t !== 1
      ) {
        throw new Error(
          `M0015 test 8: snapshot not created correctly: ${JSON.stringify(snapshotCheck.rows[0])}`,
        );
      }

      // ============================================================
      // Test 10: active -> closed fills closed_at
      // ============================================================
      await client.query(
        `UPDATE cycles SET status = 'closed' WHERE id = $1`,
        [CYCLE_DIRECT],
      );
      const afterClose = await client.query(
        `SELECT status, closed_at FROM cycles WHERE id = $1`,
        [CYCLE_DIRECT],
      );
      if (
        afterClose.rows[0].status !== "closed" ||
        afterClose.rows[0].closed_at === null
      ) {
        throw new Error(
          `M0015 test 10: closed_at not auto-filled, got ${JSON.stringify(afterClose.rows[0])}`,
        );
      }

      // ============================================================
      // Test 7: closed -> anything rejected
      // ============================================================
      await client.query("SAVEPOINT before_m0015_closed_back_to_active");
      let closedToActiveRejected = false;
      try {
        await client.query(
          `UPDATE cycles SET status = 'active' WHERE id = $1`,
          [CYCLE_DIRECT],
        );
      } catch (err) {
        if (/Invalid cycle status transition/.test(String(err))) {
          closedToActiveRejected = true;
        } else {
          throw err;
        }
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0015_closed_back_to_active");
      if (!closedToActiveRejected) {
        throw new Error("M0015 test 7: closed -> active was not rejected");
      }

      // ============================================================
      // Test 11: create_cycle_snapshot called 2nd time fails (idempotency)
      // ============================================================
      await client.query("SAVEPOINT before_m0015_idempotency");
      let secondCallRejected = false;
      try {
        await client.query(`SELECT create_cycle_snapshot($1)`, [CYCLE_DIRECT]);
      } catch (err) {
        if (/Snapshot already exists/.test(String(err))) {
          secondCallRejected = true;
        } else {
          throw err;
        }
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0015_idempotency");
      if (!secondCallRejected) {
        throw new Error("M0015 test 11: 2nd create_cycle_snapshot was not rejected");
      }

      // ============================================================
      // Test 5: draft -> closed direct rejected
      // ============================================================
      await client.query("SAVEPOINT before_m0015_draft_to_closed");
      let draftToClosedRejected = false;
      try {
        await client.query(
          `UPDATE cycles SET status = 'closed' WHERE id = $1`,
          [CYCLE_FOR_CRON_ACTIVATE], // still draft
        );
      } catch (err) {
        if (/Invalid cycle status transition/.test(String(err))) {
          draftToClosedRejected = true;
        } else {
          throw err;
        }
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0015_draft_to_closed");
      if (!draftToClosedRejected) {
        throw new Error("M0015 test 5: draft -> closed direct was not rejected");
      }

      // ============================================================
      // Test 6: active -> draft rejected
      // ============================================================
      await client.query("SAVEPOINT before_m0015_active_to_draft");
      let activeToDraftRejected = false;
      try {
        await client.query(
          `UPDATE cycles SET status = 'draft' WHERE id = $1`,
          [CYCLE_FOR_CRON_CLOSE], // still active
        );
      } catch (err) {
        if (/Invalid cycle status transition/.test(String(err))) {
          activeToDraftRejected = true;
        } else {
          throw err;
        }
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0015_active_to_draft");
      if (!activeToDraftRejected) {
        throw new Error("M0015 test 6: active -> draft was not rejected");
      }

      // ============================================================
      // Tests 12, 13: cycle_run_daily ONLY closes (M0029 — draft auto-
      // activation removed; activation is wizard-only). The past-window draft
      // CYCLE_FOR_CRON_ACTIVATE must be LEFT draft; CYCLE_FOR_CRON_CLOSE closes.
      // ============================================================
      const cronResult = await client.query(`SELECT cycle_run_daily() AS j`);
      const j = cronResult.rows[0].j;
      if (j.closed_cycles < 1) {
        throw new Error(
          `M0015 test 13: cycle_run_daily closed_cycles=${j.closed_cycles} (expected >= 1)`,
        );
      }
      if (j.activated_cycles !== undefined) {
        throw new Error(
          `M0029: cycle_run_daily must no longer auto-activate (return still has activated_cycles=${j.activated_cycles})`,
        );
      }
      const cronStateAfter = await client.query(
        `SELECT id::text AS id, status FROM cycles
          WHERE id::text IN ($1, $2)
          ORDER BY id`,
        [CYCLE_FOR_CRON_ACTIVATE, CYCLE_FOR_CRON_CLOSE],
      );
      const stateByCycle = Object.fromEntries(
        cronStateAfter.rows.map((r) => [r.id, r.status]),
      );
      if (stateByCycle[CYCLE_FOR_CRON_ACTIVATE] !== "draft") {
        throw new Error(
          `M0029 test 12: CYCLE_FOR_CRON_ACTIVATE status=${stateByCycle[CYCLE_FOR_CRON_ACTIVATE]} (expected draft — the cron must NOT activate drafts)`,
        );
      }
      if (stateByCycle[CYCLE_FOR_CRON_CLOSE] !== "closed") {
        throw new Error(
          `M0015 test 13: CYCLE_FOR_CRON_CLOSE status=${stateByCycle[CYCLE_FOR_CRON_CLOSE]} (expected closed)`,
        );
      }

      // The cron no longer activates, but the M0016 cross-cycle test below
      // needs a snapshot_template from another cycle. Activate
      // CYCLE_FOR_CRON_ACTIVATE directly here — the snapshot trigger fires on
      // draft→active, the same effect the wizard's activateCycle has.
      await client.query(
        `UPDATE cycles SET status='active', response_window_start=now()
          WHERE id::text = $1`,
        [CYCLE_FOR_CRON_ACTIVATE],
      );

      // ============================================================
      // Test 14: response_window_start < evaluation_period_end rejected
      // ============================================================
      await client.query("SAVEPOINT before_m0015_check_response_before_eval");
      let checkResponseBeforeEvalRejected = false;
      try {
        await client.query(
          `INSERT INTO cycles (
             company_id, name,
             evaluation_period_start, evaluation_period_end,
             response_window_start, response_window_end
           ) VALUES (
             $1, 'M0015 bad-dates-1',
             now(), now() + interval '30 days',
             now() + interval '15 days', now() + interval '20 days'
           )`,
          [COMPANY_A],
        );
      } catch (err) {
        if (/cycles_response_after_evaluation/.test(String(err))) {
          checkResponseBeforeEvalRejected = true;
        } else {
          throw err;
        }
      }
      await client.query(
        "ROLLBACK TO SAVEPOINT before_m0015_check_response_before_eval",
      );
      if (!checkResponseBeforeEvalRejected) {
        throw new Error(
          "M0015 test 14: cycles_response_after_evaluation CHECK did not reject",
        );
      }

      // ============================================================
      // Test 15: response_window_end < response_window_start rejected
      // ============================================================
      await client.query("SAVEPOINT before_m0015_check_response_inverted");
      let checkResponseInvertedRejected = false;
      try {
        await client.query(
          `INSERT INTO cycles (
             company_id, name,
             evaluation_period_start, evaluation_period_end,
             response_window_start, response_window_end
           ) VALUES (
             $1, 'M0015 bad-dates-2',
             now(), now() + interval '10 days',
             now() + interval '20 days', now() + interval '15 days'
           )`,
          [COMPANY_A],
        );
      } catch (err) {
        if (/cycles_response_window_ordered/.test(String(err))) {
          checkResponseInvertedRejected = true;
        } else {
          throw err;
        }
      }
      await client.query(
        "ROLLBACK TO SAVEPOINT before_m0015_check_response_inverted",
      );
      if (!checkResponseInvertedRejected) {
        throw new Error(
          "M0015 test 15: cycles_response_window_ordered CHECK did not reject",
        );
      }

      // ============================================================
      // Activate CYCLE_FOR_CASCADE to give it a snapshot for tests 1-4
      // ============================================================
      await client.query(
        `UPDATE cycles SET status = 'active' WHERE id = $1`,
        [CYCLE_FOR_CASCADE],
      );
      const cascadeSnapshot = await client.query(
        `SELECT id FROM cycle_snapshot_sections WHERE cycle_id = $1 LIMIT 1`,
        [CYCLE_FOR_CASCADE],
      );
      if (cascadeSnapshot.rows.length !== 1) {
        throw new Error(
          "M0015: failed to create snapshot for CYCLE_FOR_CASCADE",
        );
      }
      const cascadeSnapshotSectionId = cascadeSnapshot.rows[0].id;

      // ============================================================
      // Tests 2, 3: admin UPDATE/DELETE on snapshot row rejected loud
      // ============================================================
      await client.query(
        "SELECT set_config('app.current_user_role', 'admin', true)",
      );
      await client.query(
        "SELECT set_config('app.current_company_id', $1, true)",
        [COMPANY_A],
      );

      await client.query("SAVEPOINT before_m0015_admin_snapshot_update");
      let adminUpdateRejected = false;
      try {
        await client.query(
          `UPDATE cycle_snapshot_sections SET name = 'hack' WHERE id = $1`,
          [cascadeSnapshotSectionId],
        );
      } catch (err) {
        if (/Snapshot tables are immutable/.test(String(err))) {
          adminUpdateRejected = true;
        } else {
          throw err;
        }
      }
      await client.query(
        "ROLLBACK TO SAVEPOINT before_m0015_admin_snapshot_update",
      );
      if (!adminUpdateRejected) {
        throw new Error(
          "M0015 test 2: admin UPDATE on snapshot was not rejected",
        );
      }

      await client.query("SAVEPOINT before_m0015_admin_snapshot_delete");
      let adminDeleteRejected = false;
      try {
        await client.query(
          `DELETE FROM cycle_snapshot_sections WHERE id = $1`,
          [cascadeSnapshotSectionId],
        );
      } catch (err) {
        if (/Snapshot tables are immutable/.test(String(err))) {
          adminDeleteRejected = true;
        } else {
          throw err;
        }
      }
      await client.query(
        "ROLLBACK TO SAVEPOINT before_m0015_admin_snapshot_delete",
      );
      if (!adminDeleteRejected) {
        throw new Error(
          "M0015 test 3: admin DELETE on snapshot was not rejected",
        );
      }

      // ============================================================
      // Test 4: member UPDATE/DELETE — silently 0 rows (no policy)
      // ============================================================
      await client.query(
        "SELECT set_config('app.current_user_role', 'member', true)",
      );
      const memberSnapshotUpdate = await client.query(
        `UPDATE cycle_snapshot_sections SET name = 'hack' WHERE id = $1`,
        [cascadeSnapshotSectionId],
      );
      if (memberSnapshotUpdate.rowCount !== 0) {
        throw new Error(
          `M0015 test 4: member UPDATE affected ${memberSnapshotUpdate.rowCount} rows (expected 0 — RLS fails-closed)`,
        );
      }
      const memberSnapshotDelete = await client.query(
        `DELETE FROM cycle_snapshot_sections WHERE id = $1`,
        [cascadeSnapshotSectionId],
      );
      if (memberSnapshotDelete.rowCount !== 0) {
        throw new Error(
          `M0015 test 4: member DELETE affected ${memberSnapshotDelete.rowCount} rows (expected 0 — RLS fails-closed)`,
        );
      }

      // ============================================================
      // Test 1: super_admin can delete cycle with snapshots (cascade
      //         works because reject trigger has super_admin bypass).
      // ============================================================
      await client.query(
        "SELECT set_config('app.current_user_role', 'super_admin', true)",
      );
      const beforeCascade = await client.query(
        `SELECT count(*)::int AS n FROM cycle_snapshot_sections WHERE cycle_id = $1`,
        [CYCLE_FOR_CASCADE],
      );
      if (beforeCascade.rows[0].n < 1) {
        throw new Error(
          "M0015 test 1: precondition failed — no snapshot rows to cascade",
        );
      }
      await client.query(`DELETE FROM cycles WHERE id = $1`, [CYCLE_FOR_CASCADE]);
      const afterCascadeCycles = await client.query(
        `SELECT count(*)::int AS n FROM cycles WHERE id = $1`,
        [CYCLE_FOR_CASCADE],
      );
      if (afterCascadeCycles.rows[0].n !== 0) {
        throw new Error(
          "M0015 test 1: cycle still exists after super_admin DELETE",
        );
      }
      const afterCascadeSnapshots = await client.query(
        `SELECT count(*)::int AS n FROM cycle_snapshot_sections WHERE cycle_id = $1`,
        [CYCLE_FOR_CASCADE],
      );
      if (afterCascadeSnapshots.rows[0].n !== 0) {
        throw new Error(
          `M0015 test 1: ON DELETE CASCADE didn't propagate (${afterCascadeSnapshots.rows[0].n} snapshot rows remain)`,
        );
      }

      console.log("M0015 behavioral OK:");
      console.log("  - state machine (5): draft->closed direct rejected, active->draft rejected, closed->* rejected");
      console.log("  - transitions (8,9,10): draft->active fires snapshot + sets activated_at; active->closed sets closed_at");
      console.log("  - idempotency (11): 2nd create_cycle_snapshot rejected");
      console.log("  - cron orchestrator (12,13): cycle_run_daily ONLY closes (M0029 — activation is wizard-only); the past-window draft was left draft");
      console.log("  - CHECK constraints (14,15): response_after_evaluation + response_window_ordered rejected bad inserts");
      console.log("  - immutability (2,3,4): admin UPDATE/DELETE rejected loud; member silently 0 rows (RLS fail-closed)");
      console.log("  - cascade (1): super_admin DELETE cycle removed snapshots via bypass");

      // 4ab. M0016 behavioral — cycle_assignments validate invariants
      //      (4), trigger chain bypass, member protect, snapshot
      //      trigger side effects, populate_cycle_self_assignments.
      //      20 sub-tests as enumerated in the M0016 pre-impl spec.
      await client.query(
        "SELECT set_config('app.current_user_role', 'super_admin', true)",
      );

      // ---- Fixtures specific to M0016 ----
      // Reuses the existing pool (M0006 fixture: SECTION_A,
      // QUESTION_A, TEMPLATE_A in COMPANY_A; SECTION_B / TEMPLATE_B
      // in COMPANY_B; template_sections row for TEMPLATE_A from
      // 4aa). Users: A1 (admin/A), A2 (member/A), B1 (admin/B).
      // Need a member in COMPANY_B for some cross-tenant scenarios
      // — seed a fresh one.
      const B2_ID = "bbbb2222-bbbb-4222-8bbb-222222222222";
      await client.query(
        `INSERT INTO users (id, company_id, email, password_hash, name, role)
         VALUES ($1, $2, 'b2@rls.test', 'x', 'B2', 'member')`,
        [B2_ID, COMPANY_B],
      );

      // Fresh cycle in COMPANY_A for the INSERT tests (still draft).
      const CYCLE_M16 = "33333333-aaaa-4333-8333-000000000001";
      const CYCLE_M16_NO_SELF = "33333333-aaaa-4333-8333-000000000002";
      const CYCLE_M16_FOR_TRIGGER = "33333333-aaaa-4333-8333-000000000003";

      await client.query(
        `INSERT INTO cycles (
           id, company_id, name, scale_id,
           evaluation_period_start, evaluation_period_end,
           response_window_start, response_window_end
         ) VALUES (
           $1, $2, 'M0016 draft',
           (SELECT id FROM scales WHERE company_id = $2 AND name = 'Concordância' AND is_system = true),
           now() + interval '60 days', now() + interval '90 days',
           now() + interval '91 days', now() + interval '120 days'
         )`,
        [CYCLE_M16, COMPANY_A],
      );

      // has_self_assessment=false cycle (tests 6 + 18).
      await client.query(
        `INSERT INTO cycles (
           id, company_id, name, has_self_assessment, scale_id,
           evaluation_period_start, evaluation_period_end,
           response_window_start, response_window_end
         ) VALUES (
           $1, $2, 'M0016 no-self', false,
           (SELECT id FROM scales WHERE company_id = $2 AND name = 'Concordância' AND is_system = true),
           now() + interval '60 days', now() + interval '90 days',
           now() + interval '91 days', now() + interval '120 days'
         )`,
        [CYCLE_M16_NO_SELF, COMPANY_A],
      );

      // Cycle that will be activated to test trigger side effects
      // (tests 17, 19, 20).
      await client.query(
        `INSERT INTO cycles (
           id, company_id, name, scale_id,
           evaluation_period_start, evaluation_period_end,
           response_window_start, response_window_end
         ) VALUES (
           $1, $2, 'M0016 for-trigger',
           (SELECT id FROM scales WHERE company_id = $2 AND name = 'Concordância' AND is_system = true),
           now() + interval '60 days', now() + interval '90 days',
           now() + interval '91 days', now() + interval '120 days'
         )`,
        [CYCLE_M16_FOR_TRIGGER, COMPANY_A],
      );

      // Role category UUIDs for both companies (system-seeded by
      // M0014 trigger).
      const peerCatA = await client.query(
        `SELECT id FROM evaluator_role_categories
          WHERE company_id::text = $1 AND slug = 'peer' AND is_system = true`,
        [COMPANY_A],
      );
      const peerCatB = await client.query(
        `SELECT id FROM evaluator_role_categories
          WHERE company_id::text = $1 AND slug = 'peer' AND is_system = true`,
        [COMPANY_B],
      );
      const selfCatA = await client.query(
        `SELECT id FROM evaluator_role_categories
          WHERE company_id::text = $1 AND slug = 'self' AND is_system = true`,
        [COMPANY_A],
      );
      const PEER_A = peerCatA.rows[0].id;
      const PEER_B = peerCatB.rows[0].id;
      const SELF_A = selfCatA.rows[0].id;

      // A snapshot_template_id from a DIFFERENT cycle — for test 4.
      // CYCLE_FOR_CRON_ACTIVATE was activated directly in the M0015 block
      // above (M0029: the cron no longer activates), so its snapshot exists.
      const otherSnap = await client.query(
        `SELECT id FROM cycle_snapshot_templates
          WHERE cycle_id::text = $1 LIMIT 1`,
        [CYCLE_FOR_CRON_ACTIVATE],
      );
      const OTHER_CYCLE_SNAPSHOT_TEMPLATE_ID = otherSnap.rows[0]?.id;
      if (!OTHER_CYCLE_SNAPSHOT_TEMPLATE_ID) {
        throw new Error(
          "M0016: precondition failed — no snapshot template exists for cross-cycle test 4",
        );
      }

      // ============================================================
      // Test 1: INSERT with evaluator from another company rejected
      //         (B1 is admin in COMPANY_B, cycle is in COMPANY_A)
      // ============================================================
      await client.query("SAVEPOINT before_m0016_t1");
      let t1Rejected = false;
      try {
        await client.query(
          `INSERT INTO cycle_assignments (
             cycle_id, evaluator_id, evaluatee_id,
             evaluator_role_category_id, template_id
           ) VALUES ($1, $2, $3, $4, $5)`,
          [CYCLE_M16, B1_ID, A2_ID, PEER_A, TEMPLATE_A],
        );
      } catch (err) {
        if (/Company mismatch.*evaluator/.test(String(err))) t1Rejected = true;
        else throw err;
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0016_t1");
      if (!t1Rejected) {
        throw new Error("M0016 test 1: cross-tenant evaluator not rejected");
      }

      // ============================================================
      // Test 2: INSERT with template from another company rejected
      // ============================================================
      await client.query("SAVEPOINT before_m0016_t2");
      let t2Rejected = false;
      try {
        await client.query(
          `INSERT INTO cycle_assignments (
             cycle_id, evaluator_id, evaluatee_id,
             evaluator_role_category_id, template_id
           ) VALUES ($1, $2, $3, $4, $5)`,
          [CYCLE_M16, A1_ID, A2_ID, PEER_A, TEMPLATE_B],
        );
      } catch (err) {
        if (/Company mismatch.*template/.test(String(err))) t2Rejected = true;
        else throw err;
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0016_t2");
      if (!t2Rejected) {
        throw new Error("M0016 test 2: cross-tenant template not rejected");
      }

      // ============================================================
      // Test 3: INSERT with role category from another company rejected
      // ============================================================
      await client.query("SAVEPOINT before_m0016_t3");
      let t3Rejected = false;
      try {
        await client.query(
          `INSERT INTO cycle_assignments (
             cycle_id, evaluator_id, evaluatee_id,
             evaluator_role_category_id, template_id
           ) VALUES ($1, $2, $3, $4, $5)`,
          [CYCLE_M16, A1_ID, A2_ID, PEER_B, TEMPLATE_A],
        );
      } catch (err) {
        if (/Company mismatch.*role/.test(String(err))) t3Rejected = true;
        else throw err;
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0016_t3");
      if (!t3Rejected) {
        throw new Error("M0016 test 3: cross-tenant role not rejected");
      }

      // ============================================================
      // Test 4: INSERT with snapshot_template_id from another cycle rejected
      // ============================================================
      await client.query("SAVEPOINT before_m0016_t4");
      let t4Rejected = false;
      try {
        await client.query(
          `INSERT INTO cycle_assignments (
             cycle_id, evaluator_id, evaluatee_id,
             evaluator_role_category_id, template_id, snapshot_template_id
           ) VALUES ($1, $2, $3, $4, $5, $6)`,
          [CYCLE_M16, A1_ID, A2_ID, PEER_A, TEMPLATE_A, OTHER_CYCLE_SNAPSHOT_TEMPLATE_ID],
        );
      } catch (err) {
        if (/snapshot_template_id belongs to cycle/.test(String(err))) t4Rejected = true;
        else throw err;
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0016_t4");
      if (!t4Rejected) {
        throw new Error("M0016 test 4: cross-cycle snapshot not rejected");
      }

      // ============================================================
      // Test 5: INSERT evaluator=evaluatee with non-self role rejected
      // ============================================================
      await client.query("SAVEPOINT before_m0016_t5");
      let t5Rejected = false;
      try {
        await client.query(
          `INSERT INTO cycle_assignments (
             cycle_id, evaluator_id, evaluatee_id,
             evaluator_role_category_id, template_id
           ) VALUES ($1, $2, $2, $3, $4)`,
          [CYCLE_M16, A2_ID, PEER_A, TEMPLATE_A],
        );
      } catch (err) {
        const errStr = String(err);
        const matched = /Self assignment requires role slug/.test(errStr);
        if (matched) t5Rejected = true;
        else throw err;
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0016_t5");
      if (!t5Rejected) {
        throw new Error("M0016 test 5: evaluator=evaluatee with non-self role not rejected");
      }

      // ============================================================
      // Test 6: INSERT self into cycle with has_self_assessment=false rejected
      // ============================================================
      await client.query("SAVEPOINT before_m0016_t6");
      let t6Rejected = false;
      try {
        await client.query(
          `INSERT INTO cycle_assignments (
             cycle_id, evaluator_id, evaluatee_id,
             evaluator_role_category_id, template_id
           ) VALUES ($1, $2, $2, $3, $4)`,
          [CYCLE_M16_NO_SELF, A2_ID, SELF_A, TEMPLATE_A],
        );
      } catch (err) {
        if (/does not allow self-assessment/.test(String(err))) t6Rejected = true;
        else {
          throw err;
        }
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0016_t6");
      if (!t6Rejected) {
        throw new Error("M0016 test 6: self in has_self_assessment=false cycle not rejected");
      }

      // ============================================================
      // Test 7: INSERT role=self with evaluator≠evaluatee rejected
      // ============================================================
      await client.query("SAVEPOINT before_m0016_t7");
      let t7Rejected = false;
      try {
        await client.query(
          `INSERT INTO cycle_assignments (
             cycle_id, evaluator_id, evaluatee_id,
             evaluator_role_category_id, template_id
           ) VALUES ($1, $2, $3, $4, $5)`,
          [CYCLE_M16, A1_ID, A2_ID, SELF_A, TEMPLATE_A],
        );
      } catch (err) {
        if (/slug='self' requires evaluator_id = evaluatee_id/.test(String(err))) t7Rejected = true;
        else {
          throw err;
        }
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0016_t7");
      if (!t7Rejected) {
        throw new Error("M0016 test 7: self role with different evaluator/evaluatee not rejected");
      }

      // ============================================================
      // Test 8: admin INSERT in active cycle rejected
      //         Uses CYCLE_FOR_CRON_ACTIVATE (now active from cycle_run_daily)
      // ============================================================
      await client.query(
        "SELECT set_config('app.current_user_role', 'admin', true)",
      );
      await client.query(
        "SELECT set_config('app.current_company_id', $1, true)",
        [COMPANY_A],
      );
      await client.query("SAVEPOINT before_m0016_t8");
      let t8Rejected = false;
      try {
        await client.query(
          `INSERT INTO cycle_assignments (
             cycle_id, evaluator_id, evaluatee_id,
             evaluator_role_category_id, template_id
           ) VALUES ($1, $2, $3, $4, $5)`,
          [CYCLE_FOR_CRON_ACTIVATE, A1_ID, A2_ID, PEER_A, TEMPLATE_A],
        );
      } catch (err) {
        if (/Cannot insert assignments after cycle is active/.test(String(err))) t8Rejected = true;
        else {
          throw err;
        }
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0016_t8");
      if (!t8Rejected) {
        throw new Error("M0016 test 8: admin INSERT in active cycle not rejected");
      }

      // ============================================================
      // Test 9: super_admin INSERT in active cycle permitted
      // ============================================================
      await client.query(
        "SELECT set_config('app.current_user_role', 'super_admin', true)",
      );
      const t9Insert = await client.query(
        `INSERT INTO cycle_assignments (
           cycle_id, evaluator_id, evaluatee_id,
           evaluator_role_category_id, template_id
         ) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [CYCLE_FOR_CRON_ACTIVATE, A1_ID, A2_ID, PEER_A, TEMPLATE_A],
      );
      if (t9Insert.rowCount !== 1) {
        throw new Error("M0016 test 9: super_admin INSERT in active failed");
      }
      // Clean up — super_admin DELETE works on the row (no
      // SAVEPOINT/ROLLBACK pattern because @neondatabase/serverless's
      // WS driver appears to surface a stale error from earlier
      // SAVEPOINTs when one savepoint cycle wraps a successful query;
      // explicit DELETE bypasses that path.
      await client.query(
        `DELETE FROM cycle_assignments WHERE id = $1`,
        [t9Insert.rows[0].id],
      );

      // ============================================================
      // Test 15: UNIQUE (cycle, evaluator, evaluatee) prevents duplicates
      // ============================================================
      // Insert one assignment, try to insert again — second fails.
      const dupA = await client.query(
        `INSERT INTO cycle_assignments (
           cycle_id, evaluator_id, evaluatee_id,
           evaluator_role_category_id, template_id
         ) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [CYCLE_M16, A1_ID, A2_ID, PEER_A, TEMPLATE_A],
      );
      if (dupA.rowCount !== 1) {
        throw new Error("M0016 test 15: precondition INSERT failed");
      }
      await client.query("SAVEPOINT before_m0016_t15");
      let t15Rejected = false;
      try {
        await client.query(
          `INSERT INTO cycle_assignments (
             cycle_id, evaluator_id, evaluatee_id,
             evaluator_role_category_id, template_id
           ) VALUES ($1, $2, $3, $4, $5)`,
          [CYCLE_M16, A1_ID, A2_ID, PEER_A, TEMPLATE_A],
        );
      } catch (err) {
        if (/cycle_assignments_cycle_evaluator_evaluatee_unique/.test(String(err))) t15Rejected = true;
        else {
          throw err;
        }
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0016_t15");
      if (!t15Rejected) {
        throw new Error("M0016 test 15: UNIQUE did not reject duplicate");
      }

      // ============================================================
      // Test 18: populate_cycle_self_assignments returns 0 when
      //          has_self_assessment=false
      // ============================================================
      const t18 = await client.query(
        `SELECT populate_cycle_self_assignments($1) AS n`,
        [CYCLE_M16_NO_SELF],
      );
      if (t18.rows[0].n !== 0) {
        throw new Error(
          `M0016 test 18: populate on no-self returned ${t18.rows[0].n} (expected 0)`,
        );
      }

      // ============================================================
      // Tests 17, 19, 20: activate CYCLE_M16_FOR_TRIGGER → snapshot
      //   created, snapshot_template_id populated on existing
      //   assignments, populate_cycle_self_assignments inserts selfs.
      // ============================================================
      // Seed an assignment in draft state (snapshot_template_id NULL).
      await client.query(
        `INSERT INTO cycle_assignments (
           cycle_id, evaluator_id, evaluatee_id,
           evaluator_role_category_id, template_id
         ) VALUES ($1, $2, $3, $4, $5)`,
        [CYCLE_M16_FOR_TRIGGER, A1_ID, A2_ID, PEER_A, TEMPLATE_A],
      );

      // Activate the cycle. Snapshot trigger fires (under super_admin
      // context), which: (a) creates the cycle_snapshot_* rows,
      // (b) UPDATEs cycle_assignments to set snapshot_template_id on
      // the row above, (c) calls populate_cycle_self_assignments to
      // insert the (A2, A2, self) row.
      await client.query(
        `UPDATE cycles SET status = 'active' WHERE id = $1`,
        [CYCLE_M16_FOR_TRIGGER],
      );

      // Test 20: existing assignment's snapshot_template_id was populated.
      const t20 = await client.query(
        `SELECT snapshot_template_id FROM cycle_assignments
          WHERE cycle_id = $1 AND evaluator_id = $2 AND evaluatee_id = $3`,
        [CYCLE_M16_FOR_TRIGGER, A1_ID, A2_ID],
      );
      if (!t20.rows[0]?.snapshot_template_id) {
        throw new Error(
          "M0016 test 20: snapshot_template_id not populated by trigger",
        );
      }

      // Test 19 + 17: self assignment was created via populate.
      const t19 = await client.query(
        `SELECT count(*)::int AS n FROM cycle_assignments
          WHERE cycle_id = $1 AND evaluator_id = $2 AND evaluatee_id = $2`,
        [CYCLE_M16_FOR_TRIGGER, A2_ID],
      );
      if (t19.rows[0].n !== 1) {
        throw new Error(
          `M0016 test 19/17: expected 1 self assignment for A2, got ${t19.rows[0].n}`,
        );
      }

      // ============================================================
      // Test 10: admin UPDATE in active cycle rejected
      // ============================================================
      await client.query(
        "SELECT set_config('app.current_user_role', 'admin', true)",
      );
      await client.query(
        "SELECT set_config('app.current_company_id', $1, true)",
        [COMPANY_A],
      );
      await client.query("SAVEPOINT before_m0016_t10");
      let t10Rejected = false;
      try {
        await client.query(
          `UPDATE cycle_assignments
              SET evaluator_role_category_id = $3
            WHERE cycle_id = $1 AND evaluator_id = $2 AND evaluatee_id = $2`,
          [CYCLE_M16_FOR_TRIGGER, A2_ID, SELF_A],
        );
      } catch (err) {
        if (/Admin cannot modify assignments after cycle is active/.test(String(err))) t10Rejected = true;
        else {
          throw err;
        }
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0016_t10");
      if (!t10Rejected) {
        throw new Error("M0016 test 10: admin UPDATE in active not rejected");
      }

      // ============================================================
      // Test 16: UPDATE is_completed false→true auto-fills completed_at
      //          Use member A2 on own self assignment.
      // ============================================================
      await client.query(
        "SELECT set_config('app.current_user_role', 'member', true)",
      );
      await client.query(
        "SELECT set_config('app.current_user_id', $1, true)",
        [A2_ID],
      );
      const beforeComplete = await client.query(
        `SELECT completed_at FROM cycle_assignments
          WHERE cycle_id = $1 AND evaluator_id = $2 AND evaluatee_id = $2`,
        [CYCLE_M16_FOR_TRIGGER, A2_ID],
      );
      if (beforeComplete.rows[0].completed_at !== null) {
        throw new Error(
          "M0016 test 16: precondition failed — completed_at not null pre-update",
        );
      }
      try {
        await client.query(
          `UPDATE cycle_assignments SET is_completed = true
            WHERE cycle_id = $1 AND evaluator_id = $2 AND evaluatee_id = $2`,
          [CYCLE_M16_FOR_TRIGGER, A2_ID],
        );
      } catch (err) {
        throw err;
      }
      const afterComplete = await client.query(
        `SELECT is_completed, completed_at FROM cycle_assignments
          WHERE cycle_id = $1 AND evaluator_id = $2 AND evaluatee_id = $2`,
        [CYCLE_M16_FOR_TRIGGER, A2_ID],
      );
      if (
        afterComplete.rows[0].is_completed !== true ||
        afterComplete.rows[0].completed_at === null
      ) {
        throw new Error(
          `M0016 test 16: completed_at not auto-filled (got ${JSON.stringify(afterComplete.rows[0])})`,
        );
      }

      // ============================================================
      // Test 11: member cannot change structural column.
      //   Uses snapshot_template_id (target = NULL) because it is in
      //   the protect-list but is NOT consulted by validate's
      //   INVARIANT 1-3 when the new value is NULL. If we tried to
      //   change evaluator_role_category_id from 'self' to 'peer' on
      //   the self row, validate's INVARIANT 3 would raise FIRST
      //   (trigger 01 fires before trigger 02), masking what protect
      //   would have caught. snapshot_template_id = NULL keeps the
      //   row valid w.r.t. invariants 1-3 and lets protect be the
      //   visible reject.
      // ============================================================
      await client.query("SAVEPOINT before_m0016_t11");
      let t11Rejected = false;
      try {
        await client.query(
          `UPDATE cycle_assignments SET snapshot_template_id = NULL
            WHERE cycle_id = $1 AND evaluator_id = $2 AND evaluatee_id = $2`,
          [CYCLE_M16_FOR_TRIGGER, A2_ID],
        );
      } catch (err) {
        if (/Members can only mark assignment as completed/.test(String(err))) t11Rejected = true;
        else throw err;
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0016_t11");
      if (!t11Rejected) {
        throw new Error("M0016 test 11: member structural column change not rejected");
      }

      // ============================================================
      // Test 12: member cannot "uncomplete" (true → false)
      // ============================================================
      await client.query("SAVEPOINT before_m0016_t12");
      let t12Rejected = false;
      try {
        await client.query(
          `UPDATE cycle_assignments SET is_completed = false
            WHERE cycle_id = $1 AND evaluator_id = $2 AND evaluatee_id = $2`,
          [CYCLE_M16_FOR_TRIGGER, A2_ID],
        );
      } catch (err) {
        if (/Members cannot uncomplete/.test(String(err))) t12Rejected = true;
        else throw err;
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0016_t12");
      if (!t12Rejected) {
        throw new Error("M0016 test 12: member uncomplete not rejected");
      }

      // ============================================================
      // Test 13: member UPDATE on another evaluator's assignment is
      //          silently filtered by RLS (0 rows), not loud.
      // ============================================================
      // The original A1→A2 assignment exists (evaluator_id = A1).
      // A2 (member) tries to update it — RLS USING clause requires
      // evaluator_id = current_user_id (A2), so the row is invisible
      // to the UPDATE: 0 rows affected, no exception.
      const t13 = await client.query(
        `UPDATE cycle_assignments SET is_completed = true
          WHERE cycle_id = $1 AND evaluator_id = $2 AND evaluatee_id = $3`,
        [CYCLE_M16_FOR_TRIGGER, A1_ID, A2_ID],
      );
      if (t13.rowCount !== 0) {
        throw new Error(
          `M0016 test 13: member UPDATE on other's row affected ${t13.rowCount} rows (expected 0 — RLS filters)`,
        );
      }

      // ============================================================
      // Test 14: member DELETE on own row rejected loud
      // ============================================================
      await client.query("SAVEPOINT before_m0016_t14");
      let t14Rejected = false;
      try {
        await client.query(
          `DELETE FROM cycle_assignments
            WHERE cycle_id = $1 AND evaluator_id = $2 AND evaluatee_id = $2`,
          [CYCLE_M16_FOR_TRIGGER, A2_ID],
        );
      } catch (err) {
        if (/Members cannot delete assignments/.test(String(err))) t14Rejected = true;
        else throw err;
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0016_t14");
      if (!t14Rejected) {
        throw new Error("M0016 test 14: member DELETE not rejected");
      }

      console.log("M0016 behavioral OK:");
      console.log("  - INVARIANT 1 (1,2,3): cross-tenant evaluator/template/role rejected");
      console.log("  - INVARIANT 2 (4): cross-cycle snapshot_template_id rejected");
      console.log("  - INVARIANT 3 (5,6,7): self-pair semantics enforced (slug, has_self_assessment, asymmetry)");
      console.log("  - INVARIANT 4 (8,9,10): admin write-locked in active; super_admin passes; admin UPDATE rejected");
      console.log("  - UNIQUE (15): duplicate (cycle, evaluator, evaluatee) rejected");
      console.log("  - completed_at (16): auto-filled on false → true");
      console.log("  - member protect (11,12,13,14): structural-change rejected; uncomplete rejected; cross-evaluator UPDATE filtered; DELETE rejected loud");
      console.log("  - populate (17,18,19): creates 1 self per evaluatee; no-self returns 0; snapshot trigger chain works");
      console.log("  - snapshot trigger (20): pre-existing assignments get snapshot_template_id populated");

      // 4ad. M0017 behavioral — pending_submissions RLS asymmetric,
      //      responses immutability + SELECT visibility, cascade
      //      DELETE. The cascade + shuffle logic moved to TS in M0023
      //      (simulateGrouping, vitest-guarded) + the Node worker; the
      //      SQL compute_cascade_for_evaluatee / shuffle_pending_to_responses
      //      were dropped, so the former cascade/shuffle tests are gone
      //      and `responses` is now seeded directly to exercise RLS.
      //
      //      Tests 8-10 ("admin/member UPDATE/DELETE rejected loud")
      //      adjusted to silent-0-rows: admin/member have no
      //      UPDATE/DELETE policy on responses, so RLS USING returns
      //      0 rows and the reject_responses_mutation trigger never
      //      fires for them. Silent fail-closed is by design — see
      //      migration 0016 SQL header. Test 2 ("member INSERT in
      //      non-own assignment"): RLS WITH CHECK raises LOUD (not
      //      silent) — different semantics than USING.
      await client.query(
        "SELECT set_config('app.current_user_role', 'super_admin', true)",
      );

      // ---- Fixtures: 10 fresh users in COMPANY_A for cascade counts.
      const M17_USERS = [];
      for (let i = 1; i <= 10; i++) {
        const uid = `aaaa${String(i + 100).padStart(4, "0")}-aaaa-4111-8aaa-${String(i + 100).padStart(12, "0")}`;
        M17_USERS.push(uid);
        await client.query(
          `INSERT INTO users (id, company_id, email, password_hash, name, role)
           VALUES ($1, $2, $3, 'x', $4, 'member')`,
          [uid, COMPANY_A, `m17-${i}@rls.test`, `M17-${i}`],
        );
      }

      // Role category IDs for COMPANY_A (seeded by M0014 trigger).
      const cats = await client.query(
        `SELECT slug, id::text AS id FROM evaluator_role_categories
          WHERE company_id::text = $1 AND is_system = true`,
        [COMPANY_A],
      );
      const CAT = Object.fromEntries(cats.rows.map((r) => [r.slug, r.id]));

      // ============================================================
      // Active cycle + seeded responses for the RLS tests below.
      //   M0023 retired the SQL shuffle that populated `responses`
      //   from `pending_submissions`; the cascade + shuffle now live
      //   in TS (simulateGrouping, vitest-guarded) + the Node worker.
      //   Here `responses` is seeded directly so the RLS policies
      //   (tests 8-13) have data to act on.
      // ============================================================
      await client.query("SAVEPOINT before_m0017_behavioral");

      const M17_CYCLE_ACTIVE = "44444444-aaaa-4444-8444-000000000002";
      await client.query(
        `INSERT INTO cycles (
           id, company_id, name, scale_id,
           evaluation_period_start, evaluation_period_end,
           response_window_start, response_window_end
         ) VALUES (
           $1, $2, 'M0017 active',
           (SELECT id FROM scales WHERE company_id = $2 AND name = 'Concordância' AND is_system = true),
           now() + interval '60 days', now() + interval '90 days',
           now() + interval '91 days', now() + interval '120 days'
         )`,
        [M17_CYCLE_ACTIVE, COMPANY_A],
      );

      // 4 peer + 1 leader assignments for M17_USERS[0] as evaluatee.
      for (let i = 1; i <= 4; i++) {
        await client.query(
          `INSERT INTO cycle_assignments (
             cycle_id, evaluator_id, evaluatee_id,
             evaluator_role_category_id, template_id
           ) VALUES ($1, $2, $3, $4, $5)`,
          [M17_CYCLE_ACTIVE, M17_USERS[i], M17_USERS[0], CAT.peer, TEMPLATE_A],
        );
      }
      await client.query(
        `INSERT INTO cycle_assignments (
           cycle_id, evaluator_id, evaluatee_id,
           evaluator_role_category_id, template_id
         ) VALUES ($1, $2, $3, $4, $5)`,
        [M17_CYCLE_ACTIVE, M17_USERS[5], M17_USERS[0], CAT.leader, TEMPLATE_A],
      );

      // Activate — snapshot trigger creates snapshots + inserts self.
      await client.query(
        `UPDATE cycles SET status='active' WHERE id=$1`,
        [M17_CYCLE_ACTIVE],
      );

      const snapQ = await client.query(
        `SELECT id::text AS id FROM cycle_snapshot_questions
          WHERE cycle_id = $1 LIMIT 1`,
        [M17_CYCLE_ACTIVE],
      );
      const SNAP_Q = snapQ.rows[0].id;

      // Seed responses directly for M17_USERS[0] as evaluatee — the
      // retired SQL shuffle (M0023) used to produce these from
      // pending_submissions. super_admin is the sole role with an
      // INSERT policy on responses (the shuffle ran SECURITY INVOKER
      // under this same role). The cascade/shuffle outcome itself is
      // now covered by vitest (simulateGrouping) + the Node worker.
      for (let i = 0; i < 5; i++) {
        await client.query(
          `INSERT INTO responses (
             cycle_id, evaluatee_id, snapshot_question_id,
             evaluator_role, score
           ) VALUES ($1, $2, $3, 'peer', 4)`,
          [M17_CYCLE_ACTIVE, M17_USERS[0], SNAP_Q],
        );
      }
      await client.query(
        `INSERT INTO responses (
           cycle_id, evaluatee_id, snapshot_question_id,
           evaluator_role, score
         ) VALUES ($1, $2, $3, 'self', 3)`,
        [M17_CYCLE_ACTIVE, M17_USERS[0], SNAP_Q],
      );

      // ============================================================
      // Tests 1-7: pending_submissions RLS asymmetric
      // ============================================================
      // Seed an assignment for M17_USERS[7] as evaluator (test 1).
      await client.query(
        `INSERT INTO cycle_assignments (
           cycle_id, evaluator_id, evaluatee_id,
           evaluator_role_category_id, template_id
         ) VALUES ($1, $2, $3, $4, $5)`,
        [M17_CYCLE_ACTIVE, M17_USERS[7], M17_USERS[2], CAT.peer, TEMPLATE_A],
      );

      // Test 1: member INSERT in OWN assignment → OK
      await client.query("SELECT set_config('app.current_user_role', 'member', true)");
      await client.query("SELECT set_config('app.current_user_id', $1, true)", [M17_USERS[7]]);
      const memInsertOK = await client.query(
        `INSERT INTO pending_submissions (
           cycle_id, evaluatee_id, snapshot_question_id,
           evaluator_role_slug, hierarchy_level, score, comment
         ) VALUES ($1, $2, $3, 'peer', 5, 4, NULL)`,
        [M17_CYCLE_ACTIVE, M17_USERS[2], SNAP_Q],
      );
      if (memInsertOK.rowCount !== 1) {
        throw new Error("M0017 test 1: member INSERT in own assignment failed");
      }

      // Test 2: member INSERT in non-owned assignment → RLS WITH CHECK
      // LOUD rejection (raises, not silent).
      await client.query("SAVEPOINT before_m0017_t2");
      let m17T2Rejected = false;
      try {
        await client.query(
          `INSERT INTO pending_submissions (
             cycle_id, evaluatee_id, snapshot_question_id,
             evaluator_role_slug, hierarchy_level, score, comment
           ) VALUES ($1, $2, $3, 'peer', 5, 4, NULL)`,
          [M17_CYCLE_ACTIVE, M17_USERS[1], SNAP_Q],
        );
      } catch (err) {
        if (/new row violates row-level security policy/.test(String(err))) {
          m17T2Rejected = true;
        } else {
          throw err;
        }
      }
      await client.query("ROLLBACK TO SAVEPOINT before_m0017_t2");
      if (!m17T2Rejected) {
        throw new Error(
          "M0017 test 2: cross-evaluator pending INSERT not rejected by RLS",
        );
      }

      // Test 5: member SELECT → 0 rows (no policy admits)
      const memSel = await client.query(
        `SELECT count(*)::int AS n FROM pending_submissions`,
      );
      if (memSel.rows[0].n !== 0) {
        throw new Error(
          `M0017 test 5: member SELECT got ${memSel.rows[0].n} (expected 0)`,
        );
      }

      // Test 6: admin SELECT → 0 rows (no policy admits)
      await client.query("SELECT set_config('app.current_user_role', 'admin', true)");
      await client.query("SELECT set_config('app.current_company_id', $1, true)", [COMPANY_A]);
      const admSel = await client.query(
        `SELECT count(*)::int AS n FROM pending_submissions`,
      );
      if (admSel.rows[0].n !== 0) {
        throw new Error(
          `M0017 test 6: admin SELECT got ${admSel.rows[0].n} (expected 0)`,
        );
      }

      // Test 7: super_admin SELECT → sees all rows
      await client.query("SELECT set_config('app.current_user_role', 'super_admin', true)");
      const superSel = await client.query(
        `SELECT count(*)::int AS n FROM pending_submissions`,
      );
      if (superSel.rows[0].n < 1) {
        throw new Error(
          `M0017 test 7: super_admin SELECT got ${superSel.rows[0].n} (expected >= 1)`,
        );
      }

      // ============================================================
      // Tests 8-13: responses RLS + M0034 grant hardening
      // ============================================================
      // Tests 8, 9, 10: admin/member UPDATE/DELETE → privilege error
      // 42501. Pre-M0034 these were RLS-silent 0-rows (no policy admits
      // the op); M0034 REVOKEd UPDATE+DELETE on responses from sonar_app
      // entirely, so the same attempts now fail one layer EARLIER — at
      // the grant, before any policy or trigger is consulted. Louder is
      // better: append-only is a privilege fact, not a policy outcome.
      const expectPrivilegeError = async (label, sqlText, params) => {
        await client.query("SAVEPOINT m0034_resp_priv");
        try {
          await client.query(sqlText, params);
          throw new Error(
            `${label}: statement succeeded (expected 42501 privilege error — M0034 revoke missing?)`,
          );
        } catch (err) {
          if (err.code !== "42501") throw err;
          await client.query("ROLLBACK TO SAVEPOINT m0034_resp_priv");
        }
      };
      await client.query("SELECT set_config('app.current_user_role', 'admin', true)");
      await expectPrivilegeError(
        "M0017 test 8 (M0034): admin UPDATE on responses",
        `UPDATE responses SET score = 1 WHERE cycle_id = $1`,
        [M17_CYCLE_ACTIVE],
      );
      await expectPrivilegeError(
        "M0017 test 9 (M0034): admin DELETE on responses",
        `DELETE FROM responses WHERE cycle_id = $1`,
        [M17_CYCLE_ACTIVE],
      );
      await client.query("SELECT set_config('app.current_user_role', 'member', true)");
      await client.query("SELECT set_config('app.current_user_id', $1, true)", [M17_USERS[0]]);
      await expectPrivilegeError(
        "M0017 test 10a (M0034): member UPDATE on responses",
        `UPDATE responses SET score = 1 WHERE evaluatee_id = $1`,
        [M17_USERS[0]],
      );
      await expectPrivilegeError(
        "M0017 test 10b (M0034): member DELETE on responses",
        `DELETE FROM responses WHERE evaluatee_id = $1`,
        [M17_USERS[0]],
      );

      // Test 11: member SELECT only own (as evaluatee)
      const memSelResp = await client.query(
        `SELECT count(*)::int AS n FROM responses`,
      );
      if (memSelResp.rows[0].n < 1) {
        throw new Error(
          `M0017 test 11: member-as-evaluatee SELECT got ${memSelResp.rows[0].n} (expected >= 1)`,
        );
      }
      await client.query("SELECT set_config('app.current_user_id', $1, true)", [M17_USERS[2]]);
      const otherMemSelResp = await client.query(
        `SELECT count(*)::int AS n FROM responses`,
      );
      if (otherMemSelResp.rows[0].n !== 0) {
        throw new Error(
          `M0017 test 11b: non-evaluatee member SELECT got ${otherMemSelResp.rows[0].n} (expected 0)`,
        );
      }

      // Test 12: admin SELECT sees company responses
      await client.query("SELECT set_config('app.current_user_role', 'admin', true)");
      const admSelResp = await client.query(
        `SELECT count(*)::int AS n FROM responses`,
      );
      if (admSelResp.rows[0].n < 1) {
        throw new Error(
          `M0017 test 12: admin SELECT got ${admSelResp.rows[0].n} (expected >= 1)`,
        );
      }

      // ============================================================
      // M0037 — an admin does not read the report of someone they rated
      // (docs/ANONYMITY.md §3.13). Admin A1 completes peer assignments
      // for USERS[0] (5 non-self raters) and USERS[3] (2 raters), leaves
      // one for USERS[4] unanswered, and completes a self-assessment.
      // USERS[6] (2 raters) was not rated by A1.
      // ============================================================
      await client.query("SELECT set_config('app.current_user_role', 'super_admin', true)");
      const m37Assign = async (evaluatorId, evaluateeId, categoryId, completed) => {
        await client.query(
          `INSERT INTO cycle_assignments (
             cycle_id, evaluator_id, evaluatee_id,
             evaluator_role_category_id, template_id
           ) VALUES ($1, $2, $3, $4, $5)`,
          [M17_CYCLE_ACTIVE, evaluatorId, evaluateeId, categoryId, TEMPLATE_A],
        );
        if (completed) {
          await client.query(
            `UPDATE cycle_assignments SET is_completed = true
              WHERE cycle_id = $1 AND evaluator_id = $2 AND evaluatee_id = $3`,
            [M17_CYCLE_ACTIVE, evaluatorId, evaluateeId],
          );
        }
      };
      await m37Assign(A1_ID, M17_USERS[0], CAT.peer, true);
      await m37Assign(A1_ID, M17_USERS[3], CAT.peer, true);
      await m37Assign(A1_ID, M17_USERS[4], CAT.peer, false);
      await m37Assign(A1_ID, A1_ID, CAT.self, true);

      for (const [evaluateeId, role] of [
        [M17_USERS[3], "general"],
        [M17_USERS[4], "peer"],
        [M17_USERS[6], "general"],
        [A1_ID, "self"],
      ]) {
        await client.query(
          `INSERT INTO responses (
             cycle_id, evaluatee_id, snapshot_question_id,
             evaluator_role, score
           ) VALUES ($1, $2, $3, $4, 4)`,
          [M17_CYCLE_ACTIVE, evaluateeId, SNAP_Q, role],
        );
      }
      for (const [evaluateeId, count] of [
        [M17_USERS[0], 5],
        [M17_USERS[3], 2],
        [M17_USERS[6], 2],
        [A1_ID, 3],
      ]) {
        await client.query(
          `INSERT INTO cycle_report_meta (
             cycle_id, evaluatee_id, non_self_respondent_count, final_score
           ) VALUES ($1, $2, $3, 80)`,
          [M17_CYCLE_ACTIVE, evaluateeId, count],
        );
      }

      await client.query("SELECT set_config('app.current_user_role', 'admin', true)");
      await client.query("SELECT set_config('app.current_company_id', $1, true)", [COMPANY_A]);
      await client.query("SELECT set_config('app.current_user_id', $1, true)", [A1_ID]);
      const m37Count = async (table, evaluateeId) => {
        const res = await client.query(
          `SELECT count(*)::int AS n FROM ${table}
            WHERE cycle_id = $1 AND evaluatee_id = $2`,
          [M17_CYCLE_ACTIVE, evaluateeId],
        );
        return res.rows[0].n;
      };
      const m37Expect = async (label, table, evaluateeId, expected) => {
        const n = await m37Count(table, evaluateeId);
        if (expected === "some" ? n < 1 : n !== expected) {
          throw new Error(`M0037 ${label}: got ${n} rows (expected ${expected})`);
        }
      };
      await m37Expect("R1 responses of a rated evaluatee (5 raters)", "responses", M17_USERS[0], 0);
      await m37Expect("R2 responses of a rated evaluatee (2 raters)", "responses", M17_USERS[3], 0);
      await m37Expect("R3 responses behind an unanswered assignment", "responses", M17_USERS[4], "some");
      await m37Expect("R4 responses of an evaluatee the admin did not rate", "responses", M17_USERS[6], "some");
      await m37Expect("R5 the admin's own responses (self never blocks)", "responses", A1_ID, "some");
      await m37Expect("M1 meta of a rated evaluatee with 5 raters", "cycle_report_meta", M17_USERS[0], 1);
      await m37Expect("M2 meta of a rated evaluatee with exactly 2 raters", "cycle_report_meta", M17_USERS[3], 0);
      await m37Expect("M3 meta of a 2-rater evaluatee the admin did not rate", "cycle_report_meta", M17_USERS[6], 1);
      await m37Expect("M4 the admin's own meta", "cycle_report_meta", A1_ID, 1);

      // Fail-closed: an admin context without a user id reads nothing.
      await client.query("SELECT set_config('app.current_user_id', '', true)");
      await m37Expect("F1 responses without a user id", "responses", M17_USERS[6], 0);
      await m37Expect("F2 meta without a user id", "cycle_report_meta", M17_USERS[6], 0);

      // M0041 — report release date (docs/ANONYMITY.md §3.15). With a
      // future report_release_at, nobody reads THEIR OWN report rows yet:
      // not the member, not the admin about themself. The admin still reads
      // the others' (they prepare the feedback during the gap).
      await client.query("SELECT set_config('app.current_user_role', 'super_admin', true)");
      await client.query(
        `UPDATE cycles
            SET report_release_at = GREATEST(response_window_end, now()) + interval '1 day'
          WHERE id = $1`,
        [M17_CYCLE_ACTIVE],
      );
      const m41Expect = async (label, role, userId, table, evaluateeId, expected) => {
        await client.query("SELECT set_config('app.current_user_role', $1, true)", [role]);
        await client.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
        const n = await m37Count(table, evaluateeId);
        if (expected === "some" ? n < 1 : n !== expected) {
          throw new Error(`M0041 ${label}: got ${n} rows (expected ${expected})`);
        }
      };
      await m41Expect("L1 admin's own responses before release", "admin", A1_ID, "responses", A1_ID, 0);
      await m41Expect("L2 admin's own meta before release", "admin", A1_ID, "cycle_report_meta", A1_ID, 0);
      await m41Expect("L3 admin reads another evaluatee's responses", "admin", A1_ID, "responses", M17_USERS[6], "some");
      await m41Expect("L4 admin reads another evaluatee's meta", "admin", A1_ID, "cycle_report_meta", M17_USERS[6], 1);
      await m41Expect("L5 member's own responses before release", "member", M17_USERS[6], "responses", M17_USERS[6], 0);
      await m41Expect("L6 member's own meta before release", "member", M17_USERS[6], "cycle_report_meta", M17_USERS[6], 0);
      // A cycle without a release date (pre-M0041) releases at close.
      await client.query("SELECT set_config('app.current_user_role', 'super_admin', true)");
      await client.query(`UPDATE cycles SET report_release_at = NULL WHERE id = $1`, [M17_CYCLE_ACTIVE]);
      await m41Expect("L7 member's own responses with no release date", "member", M17_USERS[6], "responses", M17_USERS[6], "some");
      await m41Expect("L8 member's own meta with no release date", "member", M17_USERS[6], "cycle_report_meta", M17_USERS[6], 1);

      // Tests 13 + 25: super_admin DELETE cycle cascades to responses
      await client.query("SELECT set_config('app.current_user_role', 'super_admin', true)");
      const beforeDelete = await client.query(
        `SELECT count(*)::int AS n FROM responses WHERE cycle_id = $1`,
        [M17_CYCLE_ACTIVE],
      );
      if (beforeDelete.rows[0].n < 1) {
        throw new Error("M0017 test 13/25 precondition: no responses to cascade");
      }
      await client.query(`DELETE FROM cycles WHERE id = $1`, [M17_CYCLE_ACTIVE]);
      const afterDelete = await client.query(
        `SELECT count(*)::int AS n FROM responses WHERE cycle_id = $1`,
        [M17_CYCLE_ACTIVE],
      );
      if (afterDelete.rows[0].n !== 0) {
        throw new Error(
          `M0017 test 25: cascade left ${afterDelete.rows[0].n} response rows`,
        );
      }

      await client.query("ROLLBACK TO SAVEPOINT before_m0017_behavioral");

      console.log("M0017 behavioral OK:");
      console.log("  - pending RLS asymmetric (1,2,5,6,7): own INSERT OK; cross-evaluator RLS WITH CHECK loud reject; admin/member zero SELECT; super_admin all");
      console.log("  - responses RLS SELECT-only (8,9,10,11,12): admin/member UPDATE/DELETE silent; member sees own as evaluatee; admin sees company");
      console.log("  - M0037 (R1-R5, M1-M4, F1-F2): admin reads no responses about someone they rated; meta hidden only at exactly 2 raters; unanswered/self never block; fail-closed without user id");
      console.log("  - M0041 (L1-L8): before report_release_at nobody reads their own report rows (member, or admin about themself); the admin still reads others; no release date = released at close");
      console.log("  - cascade DELETE (13,25): super_admin cycle DELETE propagates to responses");
      console.log("  - cascade/shuffle behavior retired from SQL in M0023; now covered by vitest (simulateGrouping) + the Node shuffle worker");

      // 4ae. M0018 behavioral — questions.display_order default + the
      // 400-char cap. Reuses SECTION_A (M0006 fixture); super_admin so
      // RLS admits the insert.
      await client.query(
        "SELECT set_config('app.current_user_role', 'super_admin', true)",
      );
      await client.query("SAVEPOINT before_m0018");
      const m18Valid = await client.query(
        `INSERT INTO questions (section_id, text)
         VALUES ($1, 'Pergunta M0018 válida')
         RETURNING display_order`,
        [SECTION_A],
      );
      if (m18Valid.rows[0].display_order !== 100) {
        throw new Error(
          `M0018: new question display_order = ${m18Valid.rows[0].display_order} (expected default 100)`,
        );
      }

      const expectCheckViolation = async (text, savepoint, label) => {
        let rejected = false;
        await client.query(`SAVEPOINT ${savepoint}`);
        try {
          await client.query(
            `INSERT INTO questions (section_id, text) VALUES ($1, ${text})`,
            [SECTION_A],
          );
        } catch (err) {
          if (
            err?.code === "23514" ||
            /violates check constraint/i.test(String(err))
          ) {
            rejected = true;
          } else {
            throw err;
          }
        }
        await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        if (!rejected) {
          throw new Error(`M0018: ${label} text not rejected by CHECK`);
        }
      };
      await expectCheckViolation("''", "m18_empty", "empty");
      await expectCheckViolation("repeat('x', 401)", "m18_long", ">400-char");
      await client.query("ROLLBACK TO SAVEPOINT before_m0018");

      console.log(
        "M0018 behavioral OK: new question gets display_order=100; empty + >400 text rejected (23514)",
      );

      // 4y. Intentional ROLLBACK — sonar-dev stays clean.
      await client.query("ROLLBACK");

      console.log("RLS isolation OK:");
      console.log("  - fail-closed (no session vars): users/companies/changes/tokens all 0");
      console.log("  - super_admin sees all 3 seeded users + 2 changes");
      console.log("  - M0011 onboarding_completed defaults false on INSERT, writable (fixture-scoped)");
      console.log("  - admin@A sees 2 users + 1 change (company A only)");
      console.log("  - admin@A INSERT users into B rejected");
      console.log("  - admin@A INSERT into company_changes rejected (no policy)");
      console.log("  - member@A UPDATE users affects 0 rows");
      console.log("  - member@A sees 1 change (company A)");
      console.log("  - super_admin UPDATE company_changes rejected (append-only)");
      console.log("  - super_admin DELETE company_changes rejected (append-only)");
      console.log("  - super_admin INSERT onboarding_tokens rejected (SECURITY DEFINER only)");
      console.log("  - admin@A INSERT onboarding_tokens rejected");
      console.log("  - cycle structure (sections, questions, templates, template_questions):");
      console.log("      super_admin sees 2 of each; admin@A and member@A see 1 of each");
      console.log("      admin@A cross-tenant INSERT (sections, templates) rejected");
      console.log("      admin@A recursive RLS: question with cross-tenant section rejected");
      console.log("      admin@A recursive RLS: template_question with cross-tenant question rejected");
      console.log("      admin@A recursive RLS: template_question with cross-tenant template rejected");
      console.log("      member@A INSERT (all 4 tables) rejected");
      console.log("");
      console.log("find_user_for_login (timing-safe lookup) OK:");
      console.log("  - existing email returns seeded hash (COALESCE passthrough, SECURITY DEFINER bypasses RLS)");
      console.log("  - nonexistent email returns FAKE_PASSWORD_HASH constant (COALESCE substitution)");
      console.log("  - shape identical between cases (1 row, 7 columns incl. name) — timing equivalence preserved");
      console.log("");
      console.log("find_session_user (session hydration) OK:");
      console.log("  - existing session token returns 1 row with joined session + user fields");
      console.log("  - shape is narrow (no password_hash) — SELECT * surfaces every returned column");
      console.log("  - nonexistent token returns 0 rows (INNER JOIN, no fake row by design)");
      console.log("");
      console.log("consume_onboarding_token (account activation) OK:");
      console.log("  - invalid token returns exactly 1 row (anchored LEFT JOIN — F4 fix)");
      console.log("  - success=false, error_reason='invalid_token', user_id=null (consistent shape)");
      console.log("  - sonar_app can EXECUTE the SECURITY DEFINER (M0010 GRANT works)");
      console.log("");
      console.log("M0012 create_onboarding_token + consume fix OK:");
      console.log("  - T1 consume success: password overwritten, onboarding_completed=true, email_verified set, token consumed");
      console.log("  - T3 consume already_used (2nd consume rejected)");
      console.log("  - T4 create user_not_found · T5 already_onboarded · T6 user_inactive");
      console.log("  - T7 create success: 1 row, hash=sha256(raw), consumed_at null, expiry now+72h ±1min");
      console.log("  - T8 resend invalidates prior token, keeps it as audit trail (2 rows)");
      console.log("  - T2 expired: documentation-only by design (sonar_app cannot mint an expired token)");
      console.log("");
      console.log("M0036 peek_onboarding_token (pre-render link validation) OK:");
      console.log("  - P1 nonexistent → false · P2 live → true · P3 consumed → false · P4 resend-invalidated → false");
      console.log("  - P5 user deactivated → false, reactivated → true (predicate reads user state)");
      console.log("  - P6 already onboarded → false (restored)");
      console.log("  - boolean-only shape — no reason leaked (anti-enumeration contract)");
      console.log("");
      console.log("M0044 password reset on the token machinery OK:");
      console.log("  - R1 reset token: purpose stored, 1h · R2 peek per purpose · R3 cross-purpose consume = invalid_token, no user data");
      console.log("  - R4 reset replaces the password, single use · R5 a new request supersedes the previous link");
      console.log("  - R6 pending user → not_onboarded · R7 super_admin → not_allowed · R8 bogus purpose → invalid_purpose");
      console.log("  - R9 invalidation scoped to the purpose · R10 column + CHECK, new signatures only, EXECUTE sonar_app yes / PUBLIC no");
    } finally {
      client.release();
    }
  }

  // 5. Post-migration role state — two asserts, in one block.
  {
    // 5a. current_user has rolbypassrls = false.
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

    // 5b. GRANT survival — sonar_app holds exactly the privileges the
    //     migrations granted, no more and no less. Drift here means
    //     a REVOKE somewhere ate a GRANT, or a future migration added
    //     a table without granting (silent app-level break), or a
    //     future migration relied on `GRANT` to restrict when in fact
    //     the M0003 default chain still layers all 4 DML — the latter
    //     was caught here once already, see M0005.
    //
    //     Expected:
    //       companies            → SELECT, INSERT, UPDATE, DELETE (4)
    //       users                → SELECT, INSERT, UPDATE, DELETE (4)
    //       onboarding_tokens    → SELECT                          (1, paranoide via M0005 REVOKE)
    //       company_changes      → SELECT, INSERT                  (2, append-only via M0005 REVOKE)
    //       sections             → SELECT, INSERT, UPDATE, DELETE (4)
    //       questions            → SELECT, INSERT, UPDATE, DELETE (4)
    //       templates            → SELECT, INSERT, UPDATE, DELETE (4)
    //       accounts             → SELECT, INSERT, UPDATE, DELETE (4, M0008 adapter)
    //       sessions             → SELECT, INSERT, UPDATE, DELETE (4, M0008 adapter)
    //       verification_tokens  → SELECT, INSERT, UPDATE, DELETE (4, M0008 adapter)
    //       evaluator_role_categories → SELECT, INSERT, UPDATE, DELETE (4, M0014)
    //       template_sections    → SELECT, INSERT, UPDATE, DELETE (4, M0014)
    //       cycles               → SELECT, INSERT, UPDATE, DELETE (4, M0015)
    //       cycle_snapshot_sections → SELECT, INSERT, UPDATE, DELETE (4, M0015)
    //       cycle_snapshot_questions → SELECT, INSERT, UPDATE, DELETE (4, M0015)
    //       cycle_snapshot_templates → SELECT, INSERT, UPDATE, DELETE (4, M0015)
    //       cycle_snapshot_template_sections → SELECT, INSERT, UPDATE, DELETE (4, M0015)
    //       cycle_assignments    → SELECT, INSERT, UPDATE, DELETE (4, M0016)
    //       pending_submissions  → SELECT, INSERT, DELETE (3, M0017; M0034 revoked UPDATE)
    //       responses            → SELECT, INSERT (2, M0017; M0034 revoked UPDATE+DELETE)
    //       scales               → SELECT, INSERT, UPDATE, DELETE (4, M0025)
    //       cycle_report_meta    → SELECT, INSERT, UPDATE, DELETE (4, M0028)
    //       cycle_evaluatees     → SELECT, INSERT (2, M0040; UPDATE+DELETE revoked)
    //       report_releases      → SELECT, INSERT (2, M0047; UPDATE+DELETE revoked)
    //       (M0019 dropped template_questions + cycle_snapshot_template_questions → -8)
    //                                                       total 84
    const grants = await pool.query(
      `SELECT table_name, privilege_type
       FROM information_schema.table_privileges
       WHERE grantee = 'sonar_app' AND table_schema = 'public'
       ORDER BY table_name, privilege_type`,
    );
    const EXPECTED_GRANT_COUNT = 84;
    if (grants.rows.length !== EXPECTED_GRANT_COUNT) {
      throw new Error(
        `expected ${EXPECTED_GRANT_COUNT} grants for sonar_app on public.*, got ${grants.rows.length}: ${JSON.stringify(grants.rows)}`,
      );
    }

    console.log("post-migration role state OK:");
    console.log(`  - current_user: ${rolname}, rolbypassrls=${rolbypassrls}`);
    console.log(
      `  - sonar_app grants on public: ${grants.rows.length} rows (4+4 base + 1+2 restrictive + 4×3 templates pool + 4×3 auth adapter + 4×2 M0014 + 4×5 M0015 + 4×1 M0016 + 3+2 M0017/M0034 + 4×1 M0025 + 4×1 M0028 + 2 M0040 + 2 M0047)`,
    );
  }
} catch (err) {
  console.error("Pool / set_config / RLS / role-state check failed:", err);
  process.exit(1);
} finally {
  await pool.end();
}
