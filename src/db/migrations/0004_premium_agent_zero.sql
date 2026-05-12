-- Migration 0004 — onboarding_tokens (hashed) + company_changes (append-only)
--
-- Context:
--   - docs/PRODUCT.md §2.1 + §3.1 (cadastro lazy + onboarding via token
--     hashed: o e-mail carrega o raw, o banco só o hash).
--   - docs/PRODUCT.md §3.9 (company_changes: log append-only de toda
--     mudança contratual; super_admin é a única role que faz mudanças).
--   - docs/ANONYMITY.md §3.8 + §3.8.1 (multi-tenant + login via
--     SECURITY DEFINER: na Sprint 1, criação e consumo de
--     onboarding_tokens passam por funções SECURITY DEFINER).
--
-- Two intentional deviations from the CLAUDE.md §7 default of granting
-- all four DML privileges to sonar_app, both with strong justification:
--
--   1. onboarding_tokens: GRANT SELECT only. INSERT/UPDATE/DELETE go
--      through SECURITY DEFINER functions (Sprint 1) — a uniform rule
--      is easier to audit than mixing direct INSERT (under admin) with
--      SECURITY DEFINER (consume). The token is hashed before any DB
--      write, so admin observing a token row only sees the hash.
--   2. company_changes: GRANT SELECT + INSERT only. UPDATE/DELETE are
--      forbidden by both missing policy AND missing privilege —
--      defense in depth, because an editable audit log is worthless
--      in legal disputes.

-- ----------------------------------------------------------------------
-- Drizzle-generated section
-- ----------------------------------------------------------------------

CREATE TYPE "public"."company_change_field" AS ENUM('max_users', 'is_active', 'price_per_user_brl');--> statement-breakpoint
CREATE TABLE "company_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"changed_by" uuid NOT NULL,
	"field_name" "company_change_field" NOT NULL,
	"old_value" text,
	"new_value" text NOT NULL,
	"reason" text,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "onboarding_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "onboarding_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "onboarding_tokens_expires_after_created" CHECK ("onboarding_tokens"."expires_at" > "onboarding_tokens"."created_at")
);
--> statement-breakpoint
ALTER TABLE "company_changes" ADD CONSTRAINT "company_changes_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_changes" ADD CONSTRAINT "company_changes_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_tokens" ADD CONSTRAINT "onboarding_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "company_changes_company_changed_at_idx" ON "company_changes" USING btree ("company_id","changed_at");
--> statement-breakpoint

-- ----------------------------------------------------------------------
-- Manual additions: RLS + policies + GRANTs + COMMENT ON
-- ----------------------------------------------------------------------

-- ===== onboarding_tokens =====

ALTER TABLE "onboarding_tokens" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "onboarding_tokens" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- super_admin: SELECT-only matches the GRANT cap below. All writes
-- to onboarding_tokens happen via SECURITY DEFINER functions
-- (Sprint 1) which run as the table owner and bypass RLS by design.
CREATE POLICY "onboarding_tokens_super_admin_read" ON "onboarding_tokens"
FOR SELECT
USING (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

-- admin: SELECT-only within own company. The scope is resolved via
-- a subquery on `users` because onboarding_tokens has no company_id
-- column of its own. The subquery itself is subject to the policy on
-- users (users_admin_company_scope, migration 0001), which restricts
-- admin to their own company — so the join only ever resolves to
-- in-tenant users.
--
-- This policy depends on the structure of the users table
-- (specifically users.id and users.company_id). If the users schema
-- changes, verify this policy still produces the intended scope.
CREATE POLICY "onboarding_tokens_admin_company_read" ON "onboarding_tokens"
FOR SELECT
USING (
	current_setting('app.current_user_role', true) = 'admin'
	AND EXISTS (
		SELECT 1 FROM users
		WHERE users.id = onboarding_tokens.user_id
		  AND users.company_id::text = current_setting('app.current_company_id', true)
	)
);
--> statement-breakpoint

-- No member policy → fail-closed. Members never read onboarding_tokens
-- directly — they only consume their own token, which goes through
-- the SECURITY DEFINER `consume_onboarding_token` (Sprint 1).
--
-- No admin INSERT/UPDATE/DELETE policy either. Token creation and
-- consumption both go through SECURITY DEFINER functions. Granting
-- admin write access here would let a compromised admin account
-- mint tokens for arbitrary users in the same company and then
-- intercept the email — the SECURITY DEFINER path adds a layer of
-- audited app code (which checks who is asking and why) between the
-- caller and the row.

GRANT SELECT ON "onboarding_tokens" TO sonar_app;
--> statement-breakpoint

-- ===== company_changes =====

ALTER TABLE "company_changes" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "company_changes" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- super_admin: SELECT + INSERT only (no UPDATE/DELETE). Even
-- super_admin cannot edit or remove a change record — an editable
-- audit log is worthless. Corrections happen by INSERTing a new row
-- whose `reason` references the mistake.
CREATE POLICY "company_changes_super_admin_read" ON "company_changes"
FOR SELECT
USING (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

CREATE POLICY "company_changes_super_admin_insert" ON "company_changes"
FOR INSERT
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

-- admin / member: SELECT own company's changes (audit transparency
-- for the client — they can inspect what changed in their contract).
CREATE POLICY "company_changes_tenant_read" ON "company_changes"
FOR SELECT
USING (
	current_setting('app.current_user_role', true) <> 'super_admin'
	AND company_id::text = current_setting('app.current_company_id', true)
);
--> statement-breakpoint

-- No UPDATE or DELETE policy on any role → append-only via default-deny.
-- The privilege-level GRANT below also withholds UPDATE/DELETE,
-- providing defense in depth: even if a future policy is added by
-- mistake, sonar_app still cannot mutate or remove rows.
GRANT SELECT, INSERT ON "company_changes" TO sonar_app;
--> statement-breakpoint

-- ----------------------------------------------------------------------
-- Persistent COMMENT ON for the new objects.
-- ----------------------------------------------------------------------

COMMENT ON TABLE "onboarding_tokens" IS
	'Sonar — single-use, time-bounded onboarding tokens (PRODUCT.md §3.1). The raw token NEVER touches the database — the app hashes (SHA-256, hex) before insert and before lookup. Storing the hash means a UNIQUE_VIOLATION error or a SECURITY DEFINER stack trace cannot leak a valid token, and a DB leak does not retroactively grant identity access. RLS-isolated; all writes via SECURITY DEFINER (Sprint 1). See docs/ANONYMITY.md §3.8.1 "Login: bypass controlado".';
--> statement-breakpoint

COMMENT ON COLUMN "onboarding_tokens"."token_hash" IS
	'SHA-256 hex digest of the raw token. The raw token (32+ chars URL-safe, ~190 bits entropy) lives only in the email payload and the user''s clipboard — application MUST hash before any DB operation. No salt: the underlying entropy already defeats rainbow tables, and a deterministic hash is required so lookup by token works.';
--> statement-breakpoint

COMMENT ON COLUMN "onboarding_tokens"."used_at" IS
	'NULL until the token is consumed. The consume SECURITY DEFINER function checks `used_at IS NULL` and sets it atomically in the same transaction that updates users.password_hash — single-use is enforced by row-level locking inside the function.';
--> statement-breakpoint

COMMENT ON TYPE "public"."company_change_field" IS
	'Which contractual field of a company changed. Mirrors the three fields PRODUCT.md §3.9 requires logging: max_users, is_active, price_per_user_brl.';
--> statement-breakpoint

COMMENT ON TABLE "company_changes" IS
	'Sonar — append-only audit log of contractual changes (max_users, is_active, price_per_user_brl). Per PRODUCT.md §3.9, super_admin INSERTs each change; UPDATE/DELETE are forbidden by both missing policies AND missing privileges (defense in depth — editable audit log is worthless in disputes). Admin/member of the same company SELECT for transparency. Corrections are made by INSERTing a new row whose `reason` references the mistake.';
--> statement-breakpoint

COMMENT ON COLUMN "company_changes"."old_value" IS
	'Nullable — NULL when the change is the initial INSERT of the field (e.g., setting max_users for a brand-new company has no prior value). Otherwise formatted same as new_value.';
--> statement-breakpoint

COMMENT ON COLUMN "company_changes"."new_value" IS
	'Stored as text regardless of the underlying type. Parsing is the consumer''s responsibility. Conventions by field_name:
  - max_users: integer as string ("50")
  - is_active: boolean as lowercase string ("true" or "false")
  - price_per_user_brl: decimal as string ("9.99")
Same convention applies to old_value when non-NULL.';
--> statement-breakpoint

COMMENT ON COLUMN "company_changes"."reason" IS
	'Optional free-text note. The natural place to document a correction (e.g., "fix: 2026-05-12 entry for max_users had wrong new_value due to manual SQL mistake").';
