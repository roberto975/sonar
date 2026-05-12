-- Migration 0002 — FORCE ROW LEVEL SECURITY on companies and users
--
-- Context: ENABLE ROW LEVEL SECURITY (migrations 0000 and 0001) activates
-- policies in the catalog, but Postgres does NOT apply RLS to the role
-- that owns the table. Sonar's application connects via DATABASE_URL as
-- the Neon schema owner — without FORCE, every query bypasses every
-- policy. The defense-in-depth described in docs/ANONYMITY.md §3.8 and
-- §3.8.1 is only effective once FORCE is on.
--
-- This was caught by the RLS isolation check added to scripts/check-db.mjs
-- (see commit "test(db): exercise RLS isolation in db:check"): admin@A
-- was seeing company B's users until FORCE landed. The check is the
-- mechanism by which we trust the policies; this fix is what the check
-- demanded.
--
-- Idempotent in effect: enabling FORCE when already FORCEd is a no-op.

ALTER TABLE "companies" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

ALTER TABLE "users" FORCE ROW LEVEL SECURITY;
