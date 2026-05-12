-- Migration 0003 — separate runtime role (sonar_app) with RLS-bound privileges
--
-- Context: docs/ANONYMITY.md §3.8.1, subsection "Separação de roles".
--
-- ENABLE + FORCE ROW LEVEL SECURITY (migrations 0000, 0001, 0002) is not
-- enough on Neon. The default project role `neondb_owner` carries
-- `rolbypassrls = true` at the platform level, and Neon does not permit
-- the client to revoke that attribute — `ALTER ROLE neondb_owner
-- NOBYPASSRLS` returns `permission denied (42501)`. With BYPASSRLS, the
-- application connection ignores every policy regardless of FORCE.
--
-- The fix is structural: split the connection into two roles, with the
-- application connection using a role that does NOT have BYPASSRLS.
--
-- Setup outside this migration (manual, one-time per Neon project):
--   - Create `sonar_app` via the Neon SQL Editor (NOT the dashboard UI —
--     the UI inherits from neon_superuser and re-introduces BYPASSRLS).
--         CREATE ROLE sonar_app LOGIN PASSWORD '<strong-password>';
--     Verify: SELECT rolname, rolbypassrls, rolsuper, rolcreatedb,
--             rolcreaterole, rolcanlogin FROM pg_roles
--             WHERE rolname = 'sonar_app';
--     expected: rolbypassrls = false, rolsuper = false,
--               rolcreatedb = false, rolcreaterole = false,
--               rolcanlogin = true.
--   - Switch DATABASE_URL in .env.local (and in Vercel envs) to the
--     `sonar_app` credentials. DATABASE_URL_UNPOOLED stays on
--     `neondb_owner` for drizzle-kit migrations.
--
-- This migration grants `sonar_app` only what the running application
-- needs (DML on tables, EXECUTE on the helper functions), revokes the
-- broad PUBLIC privileges Postgres grants by default, and sets default
-- privileges so future objects created by `neondb_owner` automatically
-- carry the same grants — a safety net behind the per-table GRANT each
-- new migration is required to spell out (CLAUDE.md §7).

GRANT CONNECT ON DATABASE neondb TO sonar_app;
--> statement-breakpoint

GRANT USAGE ON SCHEMA public TO sonar_app;
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON "companies", "users" TO sonar_app;
--> statement-breakpoint

GRANT EXECUTE ON FUNCTION set_updated_at(), enforce_max_users() TO sonar_app;
--> statement-breakpoint

-- Prophylactic. We use UUIDs today (no sequences), but granting now
-- means a future migration that introduces a sequence (e.g., for an
-- audit log table) does not silently lock the app out.
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO sonar_app;
--> statement-breakpoint

-- ALTER DEFAULT PRIVILEGES: any new table/function/sequence created by
-- neondb_owner in this schema automatically grants the matching
-- privileges to sonar_app. CLAUDE.md §7 still requires the explicit
-- GRANT in the migration that creates the table — these are a safety
-- net for objects created outside the standard migration path.
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sonar_app;
--> statement-breakpoint

ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO sonar_app;
--> statement-breakpoint

ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT USAGE ON SEQUENCES TO sonar_app;
--> statement-breakpoint

-- Revoke the broad PUBLIC privileges Postgres grants on `public` by
-- default. Without this, any role (including roles created by mistake
-- in the future) would inherit CREATE/USAGE on the schema and SELECT
-- on existing tables.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
--> statement-breakpoint

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
--> statement-breakpoint

ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC;
