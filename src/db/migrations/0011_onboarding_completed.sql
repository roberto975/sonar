-- Migration 0011 — users.onboarding_completed flag
--
-- Context: docs/PRODUCT.md §3.1 (cadastro lazy), §3.9 (max_users),
-- docs/ANONYMITY.md §3.8.1 (auth pathways). Introduces the explicit
-- "pending onboarding" state for the Sprint 1 employee CRUD
-- (Entregável 3) and synchronizes the state of the rows that
-- already exist.
--
-- Why a flag and NOT relaxing users.password_hash NOT NULL:
--
--   An admin-created member does not pick a password at creation.
--   The tempting model is password_hash NULL until onboarding. We
--   deliberately do NOT do that. Instead the CRUD generates a
--   server-side random provisional password, bcrypt-hashes it, and
--   stores that hash — password_hash stays NOT NULL. The provisional
--   secret is never returned, logged, or shown anywhere; it only
--   exists to arm a complete, valid row. The member receives an
--   onboarding link by email (M0012, tomorrow) and sets the real
--   password via consume_onboarding_token (M0010), which also flips
--   onboarding_completed to true.
--
--   Rationale (do not "clean this up" later thinking the constraint
--   is loose): a NULLable password_hash is a structurally invalid
--   auth row — every code path that touches password_hash would need
--   a NULL branch (login, onboarding, future password reset),
--   multiplying the surface where a NULL slips through as
--   "authenticated". A provisional hash that simply never matches any
--   real input is the industry-standard shape and keeps every auth
--   path total. find_user_for_login (M0007) already treats a
--   provisional hash exactly like a wrong password: generic
--   invalid_credentials, no distinction, no enumeration.
--
--   "pending onboarding" is therefore NOT inferable from
--   password_hash (it is always set). It needs its own explicit
--   column — this one.
--
-- All DDL here is owner-level (neondb_owner) and DDL does not pass
-- through RLS. The backfill at the end IS DML, and `users` has FORCE
-- ROW LEVEL SECURITY (M0002) — see the DO block for why it sets the
-- session role first.

ALTER TABLE "users" ADD COLUMN "onboarding_completed" boolean DEFAULT false NOT NULL;--> statement-breakpoint

COMMENT ON COLUMN "users"."onboarding_completed" IS
	'true once the user consumed their onboarding token and set a real password (via consume_onboarding_token, M0010). false during the "pending onboarding" state: an admin has registered the user and password_hash holds a server-side-generated provisional bcrypt hash (kept NOT NULL by design — see migration 0011 header for why we do not allow NULL here); the provisional secret is NEVER exposed outside the server, and the user sets their real password through the emailed onboarding link. Distinct from is_active: a pending user is created is_active=true (it reserves a max_users slot — PRODUCT.md §3.9) but onboarding_completed=false until they finish. Bootstrap rows (super_admin + admin + the SQL-seeded members from Sprint 0/1) are backfilled to true below: they were created directly via SQL with real passwords, so their onboarding logically already happened outside the token flow.';--> statement-breakpoint

-- Backfill. This is DML on `users`, which has FORCE ROW LEVEL
-- SECURITY (M0002). EDITORIAL CORRECTION (2026-06-11 audit, replacing
-- the original imprecise rationale): migrations run as neondb_owner,
-- which carries BYPASSRLS on Neon — and BYPASSRLS wins over FORCE, so
-- this backfill never actually needed a session role; it would have
-- matched all rows regardless. The set_config below is kept as
-- DEFENSE IN DEPTH at zero cost: it makes the DML correct for any
-- runner WITHOUT BYPASSRLS (e.g., if the owner role is ever hardened,
-- or the migration is replayed via a restricted role), per CLAUDE.md
-- §7's nuanced rule. We set the role first. We wrap set_config + UPDATE in a single DO block so they are
-- guaranteed to run in the same transaction regardless of how the
-- migration runner splits statements — set_config(..., is_local =>
-- true) only survives within its transaction, and a cross-statement
-- split would otherwise drop it. super_admin is the correct role:
-- users_super_admin_all (M0001) admits all rows cross-tenant for both
-- USING and WITH CHECK, which is exactly the reach a one-time
-- state-sync backfill needs.
--
-- WHERE password_hash IS NOT NULL is, given the NOT NULL constraint,
-- effectively every existing row — which is intended: every user
-- that exists today was created directly via SQL with a real
-- password (Sprint 0 bootstrap + Sprint 1 smoke). The predicate is
-- kept explicit to document that intent and to remain correct if the
-- set of rows ever broadens before this migration is replayed on a
-- fresh database.
DO $$
BEGIN
	PERFORM set_config('app.current_user_role', 'super_admin', true);
	UPDATE "users"
	SET "onboarding_completed" = true
	WHERE "password_hash" IS NOT NULL;
END;
$$;
