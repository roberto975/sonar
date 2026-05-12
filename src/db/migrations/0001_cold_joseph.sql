-- Migration 0001 — users + max_users trigger + RLS on users & companies
--
-- Context: docs/PRODUCT.md §3.9 (max_users enforcement, two layers),
-- docs/PRODUCT.md §3.8 (granular suspension), docs/ANONYMITY.md §3.8
-- and §3.8.1 (multi-tenant isolation via session vars + RLS, fail
-- closed via current_setting(..., true)).
--
-- Adds:
--   - user_role enum and users table (Drizzle-generated section).
--   - enforce_max_users() trigger function + trigger on INSERT and on
--     UPDATE OF is_active (reactivation). super_admin bypasses; only
--     active users count toward the cap.
--   - users_set_updated_at trigger using the shared function from 0000.
--   - ALTER ... ENABLE ROW LEVEL SECURITY on users AND companies.
--   - Per-role policies using the session-variable pattern from
--     ANONYMITY.md §3.8.1. current_setting's missing_ok=true returns
--     NULL when the variable is unset, and `NULL = anything` evaluates
--     to NULL ( = not true in a WHERE / USING clause) — that is the
--     fail-closed behavior we rely on for queries outside withTenant.

-- ----------------------------------------------------------------------
-- Drizzle-generated section
-- ----------------------------------------------------------------------

CREATE TYPE "public"."user_role" AS ENUM('super_admin', 'admin', 'member');--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"name" text NOT NULL,
	"role" "user_role" NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_email_is_lowercase" CHECK ("users"."email" = lower("users"."email")),
	CONSTRAINT "users_role_company_id_coherence" CHECK (("users"."role" = 'super_admin' AND "users"."company_id" IS NULL) OR ("users"."role" <> 'super_admin' AND "users"."company_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint

-- ----------------------------------------------------------------------
-- Manual additions: triggers + RLS + policies + COMMENT ON
-- ----------------------------------------------------------------------

-- Reuse the generic updated_at trigger function from migration 0000.
CREATE TRIGGER users_set_updated_at
BEFORE UPDATE ON "users"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

-- max_users enforcement (PRODUCT.md §3.9). Pre-filtering of cases that
-- need counting is done by the triggers' WHEN clauses below; by the
-- time the function body runs, we always need to count. super_admin
-- is transversal and bypasses regardless.
CREATE OR REPLACE FUNCTION enforce_max_users()
RETURNS TRIGGER AS $$
DECLARE
	current_count integer;
	company_cap integer;
BEGIN
	IF NEW.role = 'super_admin' THEN
		RETURN NEW;
	END IF;

	SELECT count(*) INTO current_count
	  FROM users
	  WHERE company_id = NEW.company_id AND is_active = true;

	SELECT max_users INTO company_cap
	  FROM companies
	  WHERE id = NEW.company_id;

	IF current_count >= company_cap THEN
		RAISE EXCEPTION 'company_max_users_exceeded'
			USING DETAIL = format('company %s already has %s of %s active users',
				NEW.company_id, current_count, company_cap);
	END IF;

	RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint

COMMENT ON FUNCTION enforce_max_users() IS
	'Called by triggers on INSERT (WHEN NEW.is_active = true) and on UPDATE OF is_active (WHEN reactivating false -> true). Enforces companies.max_users at the DB layer; the application also calls assertCanAddUser() before reaching here (two-layer defense). super_admin bypasses. See docs/PRODUCT.md §3.9.';
--> statement-breakpoint

-- Two separate triggers — Postgres does not allow TG_OP in WHEN
-- clauses, so the operation filter is encoded in the trigger
-- definitions, not the function body. INSERT fires only when adding
-- an active user; UPDATE OF is_active fires only when reactivating
-- (false -> true). Pure UPDATE of other columns doesn't trigger;
-- deactivation doesn't trigger (it can only reduce the active count).
CREATE TRIGGER users_enforce_max_users_insert
BEFORE INSERT ON "users"
FOR EACH ROW
WHEN (NEW.is_active = true)
EXECUTE FUNCTION enforce_max_users();
--> statement-breakpoint

CREATE TRIGGER users_enforce_max_users_reactivate
BEFORE UPDATE OF is_active ON "users"
FOR EACH ROW
WHEN (OLD.is_active = false AND NEW.is_active = true)
EXECUTE FUNCTION enforce_max_users();
--> statement-breakpoint

-- Row-Level Security.
--
-- Policies follow the pattern from ANONYMITY.md §3.8.1:
--   - super_admin bypass via current_setting('app.current_user_role', true) = 'super_admin'
--   - tenant scope via id::text / company_id::text = current_setting('app.current_company_id', true)
--   - missing_ok=true on current_setting → NULL when unset → fail closed
--     (NULL = anything is NULL is NOT TRUE in a USING clause).
--
-- Multiple policies on the same command combine with OR. We split per
-- role for legibility; an auditor reads each policy in isolation and
-- knows exactly which callers it admits.

ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

-- super_admin: full access to all users (including across companies).
CREATE POLICY "users_super_admin_all" ON "users"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

-- admin: full access to users in their own company. WITH CHECK matches
-- USING so admin cannot create or move a row into another company.
CREATE POLICY "users_admin_company_scope" ON "users"
FOR ALL
USING (
	current_setting('app.current_user_role', true) = 'admin'
	AND company_id::text = current_setting('app.current_company_id', true)
)
WITH CHECK (
	current_setting('app.current_user_role', true) = 'admin'
	AND company_id::text = current_setting('app.current_company_id', true)
);
--> statement-breakpoint

-- member: read-only access to users in their own company. Members need
-- to see who they are evaluating; user management is admin-only.
CREATE POLICY "users_member_read_company" ON "users"
FOR SELECT
USING (
	current_setting('app.current_user_role', true) = 'member'
	AND company_id::text = current_setting('app.current_company_id', true)
);
--> statement-breakpoint

-- RLS on companies (deferred from migration 0000 because the policies
-- depend on the user_role enum that lands in this migration).
ALTER TABLE "companies" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

-- super_admin: full access to all companies.
CREATE POLICY "companies_super_admin_all" ON "companies"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

-- admin / member: read-only access to their own company. V1 has no UI
-- for non-super_admin to modify company metadata; max_users, is_active
-- and price_per_user_brl changes go through super_admin only.
CREATE POLICY "companies_tenant_read" ON "companies"
FOR SELECT
USING (
	current_setting('app.current_user_role', true) <> 'super_admin'
	AND id::text = current_setting('app.current_company_id', true)
);
--> statement-breakpoint

-- ----------------------------------------------------------------------
-- Persistent COMMENT ON for the new objects.
-- ----------------------------------------------------------------------

COMMENT ON TYPE "public"."user_role" IS
	'super_admin (Serraggio, transversal, company_id IS NULL) | admin (manages a company) | member (regular employee). Kept in sync manually with UserRole in src/lib/auth/context.ts; consolidation noted in TODO.md.';
--> statement-breakpoint

COMMENT ON TABLE "users" IS
	'Sonar — users. RLS-isolated by company_id (see docs/ANONYMITY.md §3.8). Two-layer max_users enforcement: assertCanAddUser() at the application + enforce_max_users() trigger here (docs/PRODUCT.md §3.9). super_admin has company_id IS NULL and bypasses tenant scope.';
--> statement-breakpoint

COMMENT ON COLUMN "users"."company_id" IS
	'NULL iff role = ''super_admin'' (transversal). Enforced by users_role_company_id_coherence CHECK constraint. FK to companies(id) with ON DELETE RESTRICT — a company with users cannot be deleted, only suspended.';
--> statement-breakpoint

COMMENT ON COLUMN "users"."email" IS
	'Globally unique across all tenants. Stored lowercase — users_email_is_lowercase CHECK enforces it; application MUST lowercase before insert. Combined with the UNIQUE constraint gives case-insensitive uniqueness without citext.';
--> statement-breakpoint

COMMENT ON COLUMN "users"."password_hash" IS
	'Bcrypt or Argon2 hash. Never the plaintext password.';
--> statement-breakpoint

COMMENT ON COLUMN "users"."is_active" IS
	'False blocks admin login (docs/PRODUCT.md §3.8) but does not block member access; members keep responding to in-flight cycles. Counts toward companies.max_users only when true.';
