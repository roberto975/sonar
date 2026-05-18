-- Migration 0010 — consume_onboarding_token SECURITY DEFINER
--                   + users audit (created_by) + onboarding_tokens
--                   used_at → consumed_at rename
--
-- Context: docs/ANONYMITY.md §3.8.1, "Ativação de conta via token:
-- terceira porta SECURITY DEFINER". CLAUDE.md §7 ("Banco — Regras de
-- RLS") requires explicit justification before a third SECURITY
-- DEFINER. The justification:
--
--   Account activation is a PRE-authentication flow. The raw token
--   arrives by email; until it is resolved the application does not
--   know which company the user belongs to, so it cannot
--   SET app.current_company_id — and without it, RLS on `users` and
--   `onboarding_tokens` blocks every read/write under sonar_app.
--   The SECURITY DEFINER bypass is structurally necessary, exactly
--   as it was for M0007 (find_user_for_login) and M0009
--   (find_session_user). This is the THIRD and final planned door;
--   a fourth requires an explicit architectural discussion BEFORE
--   the commit (CLAUDE.md §7).
--
-- Three changes in one migration, all DDL (no DML → no RLS session
-- vars needed; DDL does not pass through RLS):
--
--   (a) users.created_by — which admin registered this user. NULL
--       for the two bootstrap rows (super_admin + Serraggio admin,
--       created 12/05 in M0001) and for any self-registration path;
--       ON DELETE SET NULL keeps history append-only when an admin
--       is later removed. created_at/updated_at and the
--       users_set_updated_at trigger already exist since M0001 — not
--       re-added here.
--
--   (b) onboarding_tokens.used_at → consumed_at. Pure rename; the
--       column already existed (M0004) as the single-use marker.
--       consume_onboarding_token reads/writes it under the name the
--       function, docs and tests use.
--
--   (c) consume_onboarding_token(p_token_raw, p_password_hash) —
--       the activation primitive (details below).

-- ----------------------------------------------------------------------
-- (a) users.created_by
-- ----------------------------------------------------------------------

ALTER TABLE "users" ADD COLUMN "created_by" uuid;--> statement-breakpoint

ALTER TABLE "users" ADD CONSTRAINT "users_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint

COMMENT ON COLUMN "users"."created_by" IS
	'Which admin registered this user, via the Sprint 1 employee CRUD. NULL for the two bootstrap rows (super_admin Roberto + Serraggio admin Roberto, created 12/05 in M0001) and for any future self-registration path. ON DELETE SET NULL because users is append-only history (soft-delete via is_active): if the registering admin is ever hard-deleted, the employees they created stay; only the back-reference is dropped. Not the same as the actor in an audit log — this is provenance, not an immutable event record.';--> statement-breakpoint

-- ----------------------------------------------------------------------
-- (b) onboarding_tokens.used_at → consumed_at
-- ----------------------------------------------------------------------

ALTER TABLE "onboarding_tokens" RENAME COLUMN "used_at" TO "consumed_at";--> statement-breakpoint

COMMENT ON COLUMN "onboarding_tokens"."consumed_at" IS
	'Timestamp the token was consumed by consume_onboarding_token. NULL = the token is still consumable (subject to expires_at). A token with consumed_at IS NOT NULL is spent and MUST NOT activate an account again — single-use is enforced atomically inside the function by an UPDATE whose WHERE includes `consumed_at IS NULL` (the row-lock serialization point under READ COMMITTED). Renamed from used_at in M0010 with no semantic change; the name now matches the function, docs (§3.8.1) and db:check.';--> statement-breakpoint

-- ----------------------------------------------------------------------
-- (c) consume_onboarding_token — third SECURITY DEFINER (activation)
-- ----------------------------------------------------------------------

-- Design notes (audited; mirrors the M0007/M0009 idioms):
--
--   * Token hash is computed in-SQL with the core sha256(bytea)
--     function (PostgreSQL ≥ 11; Neon is PG15+), NOT pgcrypto's
--     digest(). pgcrypto is not enabled in this database and adding
--     an extension just for one hash widens the audit surface for no
--     benefit. The app hashes identically (SHA-256 over UTF-8 bytes,
--     hex) — consistent with the token_hash contract in M0004.
--
--   * The function ALWAYS returns exactly one row. `input` is the
--     anchor; the token and user are LEFT JOINed onto it. A missing
--     token therefore yields one row with error_reason
--     'invalid_token', never zero rows. This mirrors
--     find_user_for_login's always-one-row contract so the caller
--     cannot branch on row count (which would itself be an
--     enumeration side channel).
--
--   * All four failure modes (invalid_token, expired, already_used,
--     user_already_active) return the SAME shape. error_reason is
--     AUDIT INFORMATION ONLY. The caller MUST collapse every failure
--     into one generic "invalid token" message — never surface which
--     reason to the public user (privacy + token/user enumeration).
--
--   * user_already_active guards a real attack: an admin manually
--     reactivates a user while an old, never-consumed onboarding link
--     still sits in that user's inbox. A high-entropy raw token can
--     be tried at any later time; activation must refuse once the
--     account is already live.
--
--   * Single-use is race-safe. `claim` is an UPDATE whose WHERE
--     carries `consumed_at IS NULL`; under READ COMMITTED a
--     concurrent caller blocks on that row's lock, then re-evaluates
--     the predicate against the committed row and matches zero rows.
--     So at most one caller ever claims the token. `activate` (the
--     users UPDATE) is gated on `claim`, not on the snapshot
--     `validation`, so a race-loser does NOT rewrite the password.
--     The returned success/error_reason reflect the claim outcome:
--     a race-loser gets success=false, error_reason='already_used'.
--     This is the property the M0004 comment on the column already
--     promised ("single-use enforced by row-level locking inside the
--     function") — M0010 is where it is actually delivered. One
--     accepted imprecision: a token expiring in the microsecond
--     window between the validation snapshot and the claim UPDATE is
--     reported as 'already_used', not 'expired' (both are terminal;
--     see the COMMENT ON FUNCTION for the full rationale).
--
--   * No timing defense (unlike M0007). The input is a ~190-bit
--     random raw token, not a guessable email; differential timing
--     on its lookup is not a meaningful enumeration vector. Same
--     reasoning as M0009 (session token). See §3.8.1.

CREATE OR REPLACE FUNCTION consume_onboarding_token(
	p_token_raw text,
	p_password_hash text
)
RETURNS TABLE (
	user_id uuid,
	user_email text,
	user_role user_role,
	company_id uuid,
	success boolean,
	error_reason text
)
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql
AS $$
BEGIN
	RETURN QUERY
	WITH
		input AS (
			SELECT encode(sha256(convert_to(p_token_raw, 'UTF8')), 'hex') AS token_hash
		),
		-- Anchor on input → always exactly one row. A missing token
		-- yields NULL token columns → 'invalid_token' below, never
		-- zero rows.
		token_lookup AS (
			SELECT
				input.token_hash,
				t.user_id     AS token_user_id,
				t.expires_at  AS token_expires_at,
				t.consumed_at AS token_consumed_at
			FROM input
			LEFT JOIN onboarding_tokens t ON t.token_hash = input.token_hash
		),
		-- Outcome decided from the pre-update snapshot. CASE order is
		-- deliberate: invalid (no token row) → already_used → expired
		-- → user-already-active. NULL error = eligible to consume.
		validation AS (
			SELECT
				tl.token_user_id AS v_user_id,
				u.email          AS v_user_email,
				u.role           AS v_user_role,
				u.company_id     AS v_company_id,
				CASE
					WHEN tl.token_user_id IS NULL       THEN 'invalid_token'
					WHEN tl.token_consumed_at IS NOT NULL THEN 'already_used'
					WHEN tl.token_expires_at < NOW()    THEN 'expired'
					WHEN u.is_active = true             THEN 'user_already_active'
					ELSE NULL
				END AS v_error
			FROM token_lookup tl
			LEFT JOIN users u ON u.id = tl.token_user_id
		),
		-- Atomic single-use claim. `consumed_at IS NULL` in the WHERE
		-- is the serialization point (see design notes). expires_at is
		-- re-checked here so the claim is self-contained and can never
		-- consume an expired token even if the snapshot logic changes.
		claim AS (
			UPDATE onboarding_tokens t
			SET consumed_at = NOW()
			FROM input, validation v
			WHERE t.token_hash = input.token_hash
			  AND t.consumed_at IS NULL
			  AND t.expires_at >= NOW()
			  AND v.v_error IS NULL
			RETURNING t.user_id AS claimed_user_id
		),
		-- Only the caller that won the claim activates the account.
		-- Gated on `claim`, not on `validation`, so a race-loser does
		-- not touch the user record.
		activate AS (
			UPDATE users u
			SET
				password_hash  = p_password_hash,
				is_active      = true,
				email_verified = NOW(),
				updated_at     = NOW()
			FROM claim c
			WHERE u.id = c.claimed_user_id
			RETURNING u.id AS activated_user_id
		)
	SELECT
		v.v_user_id,
		v.v_user_email,
		v.v_user_role,
		v.v_company_id,
		(v.v_error IS NULL AND EXISTS (SELECT 1 FROM activate)) AS success,
		CASE
			WHEN v.v_error IS NOT NULL THEN v.v_error
			WHEN NOT EXISTS (SELECT 1 FROM activate) THEN 'already_used'
			ELSE NULL
		END AS error_reason
	FROM validation v;
END;
$$;--> statement-breakpoint

COMMENT ON FUNCTION consume_onboarding_token(text, text) IS
	'Authentication primitive — SECURITY DEFINER bypass for token-based account activation (the THIRD and final planned door; see docs/ANONYMITY.md §3.8.1). Pre-auth flow: the company is unknown until the token resolves, so RLS cannot be scoped and the function must run as owner. Validates the token, sets the user password, marks the token consumed, and activates the account — atomically, single-use, race-safe (the consumed_at IS NULL claim is the row-lock serialization point under READ COMMITTED). Edge case: if a token''s expires_at falls between validation snapshot and claim UPDATE (microsecond window under high concurrency), the function reports error_reason=''already_used'' instead of ''expired''. This is acceptable because: (1) the user-facing message is generic anyway; (2) the audit-internal difference is between two failure modes that both indicate the token cannot be used; (3) precise distinction would require a row-level lock acquired BEFORE validation, increasing contention cost for a rare scenario. ALWAYS returns exactly one row. error_reason is AUDIT INFORMATION ONLY. The caller MUST: (1) collapse all four failure modes (invalid_token, expired, already_used, user_already_active) into one generic "invalid token" message — never surface the specific reason (privacy + token/user enumeration); (2) hash the raw token identically (SHA-256 over UTF-8 bytes, hex); (3) apply rate limiting at the route layer (per IP). No timing defense by design: the raw token is ~190-bit random, not guessable like an email.';--> statement-breakpoint

-- sonar_app needs EXECUTE to invoke this from the /onboarding route.
-- The function is SECURITY DEFINER, so it runs with the owner's
-- privileges (neondb_owner, BYPASSRLS) regardless of who calls it;
-- sonar_app only needs the right to INVOKE it, not direct
-- INSERT/UPDATE on onboarding_tokens/users (it has neither, by design
-- — M0004/M0005).
GRANT EXECUTE ON FUNCTION consume_onboarding_token(text, text) TO sonar_app;
