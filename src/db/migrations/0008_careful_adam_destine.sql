-- Migration 0008 — Auth.js Drizzle adapter schema compat
--
-- Context: docs/ANONYMITY.md §3.8.1, subsection "Exceção: tabela
-- sessions sem RLS" (added in this migration's docs commit).
--
-- Adds:
--   - users: nullable columns email_verified + image — adapter
--     compat placeholders, unused in V1 (no email verification, no
--     avatar feature). See TODO.md for the entry covering re-use.
--   - accounts: Auth.js OAuth provider table. NOT used in V1 (no
--     OAuth providers); created empty per adapter contract.
--   - sessions: Auth.js database session strategy. Heavy use —
--     read on every authenticated request, written on login,
--     deleted on logout.
--   - verification_tokens: Auth.js magic-link table. NOT used in
--     V1 (no email verification or magic link login).
--
-- **None of these three new tables have RLS enabled.** Decision
-- recorded in docs/ANONYMITY.md §3.8.1 (this migration's docs
-- commit). Summary: sessions's authorization is the high-entropy
-- session_token itself, not a tenant scope; accounts and
-- verification_tokens are unused (empty) and creating RLS surface
-- for unused tables adds noise without value. If/when OAuth or
-- magic links land, the migration introducing the feature MUST
-- revisit RLS for the relevant table.
--
-- sonar_app holds full DML on all three (default chain from M0003
-- already grants; explicit GRANTs below are for review clarity per
-- CLAUDE.md §7). Auth.js Drizzle adapter performs the CRUD.

-- ----------------------------------------------------------------------
-- Drizzle-generated section
-- ----------------------------------------------------------------------

CREATE TABLE "accounts" (
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"provider" text NOT NULL,
	"provider_account_id" text NOT NULL,
	"refresh_token" text,
	"access_token" text,
	"expires_at" integer,
	"token_type" text,
	"scope" text,
	"id_token" text,
	"session_state" text,
	CONSTRAINT "accounts_provider_provider_account_id_pk" PRIMARY KEY("provider","provider_account_id")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"session_token" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification_tokens" (
	"identifier" text NOT NULL,
	"token" text NOT NULL,
	"expires" timestamp with time zone NOT NULL,
	CONSTRAINT "verification_tokens_identifier_token_pk" PRIMARY KEY("identifier","token")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_verified" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "image" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

-- ----------------------------------------------------------------------
-- Manual additions: explicit GRANTs + COMMENT ON
-- (NO RLS — see header context.)
-- ----------------------------------------------------------------------

-- accounts, sessions, verification_tokens: full DML for sonar_app.
-- ALTER DEFAULT PRIVILEGES (M0003) already granted; the explicit
-- GRANT below makes the intent visible in this migration per
-- CLAUDE.md §7.
GRANT SELECT, INSERT, UPDATE, DELETE ON "accounts" TO sonar_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "sessions" TO sonar_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "verification_tokens" TO sonar_app;
--> statement-breakpoint

-- ----------------------------------------------------------------------
-- Persistent COMMENT ON for the new objects.
-- ----------------------------------------------------------------------

COMMENT ON TABLE "accounts" IS
	'Sonar — Auth.js OAuth provider table. UNUSED in V1 (Credentials provider only). Exists to satisfy the @auth/drizzle-adapter contract. Empty by design. No RLS — see docs/ANONYMITY.md §3.8.1 "Exceção: tabela sessions sem RLS" (same rationale for unused adapter tables). If V1.1+ adds OAuth, the migration introducing it MUST revisit RLS.';
--> statement-breakpoint

COMMENT ON TABLE "sessions" IS
	'Sonar — Auth.js database session strategy. One row per active session, per user. Read on every authenticated request via Auth.js + Drizzle adapter; written on login, deleted on logout. NO RLS by design: the session_token (high-entropy, Auth.js-generated) IS the credential — possession of the token is the authorization to read the session. There is no "isolation by company" that makes sense here. See docs/ANONYMITY.md §3.8.1 "Exceção: tabela sessions sem RLS" for the full rationale.';
--> statement-breakpoint

COMMENT ON COLUMN "sessions"."session_token" IS
	'Auth.js-generated session credential. Acts as both the primary key and the secret — possession is authorization. Stored as-is (high entropy makes hashing unnecessary; unlike onboarding_tokens.token_hash, sessions are short-lived and revocable via simple DELETE).';
--> statement-breakpoint

COMMENT ON TABLE "verification_tokens" IS
	'Sonar — Auth.js magic-link / email-verification table. UNUSED in V1 (no email verification or magic-link login; admin-controlled identity flow uses onboarding_tokens, a separate Sonar-specific mechanism). Exists to satisfy the @auth/drizzle-adapter contract. Empty by design. No RLS — same rationale as sessions/accounts. If V1.1+ adds magic links, the migration introducing it MUST revisit RLS.';
--> statement-breakpoint

COMMENT ON COLUMN "users"."email_verified" IS
	'Auth.js adapter compat. UNUSED in V1 (no email verification flow). Nullable; never set by V1 code. Placeholder for future "verify your email" feature.';
--> statement-breakpoint

COMMENT ON COLUMN "users"."image" IS
	'Auth.js adapter compat. UNUSED in V1 (no avatar feature). Nullable; never set by V1 code. Placeholder for future avatar URL field.';
