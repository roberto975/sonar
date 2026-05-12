-- Migration 0005 — REVOKE excess privileges leaked via the default-privileges chain
--
-- Context: ALTER DEFAULT PRIVILEGES in migration 0003 auto-grants
-- SELECT/INSERT/UPDATE/DELETE on every new table to sonar_app — that
-- chain was set up as a safety net so future tables don't silently
-- lock the app out. M0004 introduced two tables that want a SUBSET of
-- those privileges:
--
--   - onboarding_tokens: SELECT only. All writes happen through
--     SECURITY DEFINER functions (Sprint 1). Granting INSERT/UPDATE/
--     DELETE to sonar_app would let a future bug bypass the
--     SECURITY DEFINER path.
--   - company_changes: SELECT + INSERT only. Append-only audit log
--     (PRODUCT.md §3.9). Granting UPDATE/DELETE breaks the audit
--     contract — editable audit logs are worthless in disputes.
--
-- M0004's explicit `GRANT SELECT ... TO sonar_app` was no-op because
-- the default chain had already granted everything. The 5th check in
-- scripts/check-db.mjs (post-migration role state, GRANT count
-- assertion) caught the discrepancy: 16 grants instead of the
-- intended 11.
--
-- This migration REVOKEs the unwanted privileges, landing the actual
-- caps in line with M0004's stated intent. The check in this commit
-- is updated to expect 11; running `npm run db:check` confirms both
-- the REVOKE and the assertion.
--
-- Precedent set: when a table needs a privilege SUBSET, explicit
-- GRANT is not enough — explicit REVOKE of the excess is required
-- to override the default chain. Documented in CLAUDE.md §7.

REVOKE INSERT, UPDATE, DELETE ON "onboarding_tokens" FROM sonar_app;
--> statement-breakpoint

REVOKE UPDATE, DELETE ON "company_changes" FROM sonar_app;
