-- Migration 0012 — create_onboarding_token (4th SECURITY DEFINER)
--                   + consume_onboarding_token fix for the M0011 model
--
-- Context: docs/ANONYMITY.md §3.8.1, CLAUDE.md §7. Two changes, both
-- pure DDL (CREATE [OR REPLACE] FUNCTION — not subject to RLS; the
-- functions run SECURITY DEFINER as owner). No DML, no backfill.
--
-- ====================================================================
-- (1) BLOCKER FIX — consume_onboarding_token under the M0011 model
-- ====================================================================
--
-- M0010's consume_onboarding_token was authored before M0011 existed.
-- M0011 changed the "pending onboarding" model: a pending member is
-- now created is_active=true + onboarding_completed=false (pending
-- counts toward max_users — PRODUCT.md §3.9). M0010's validation
-- guard `WHEN u.is_active = true THEN 'user_already_active'` therefore
-- rejected EVERY legitimate onboarding attempt from a member created
-- by the Sprint 1 employee CRUD (they are all is_active=true) — the
-- onboarding flow was 100% inoperative. It also never set
-- onboarding_completed, so a consumed user would still read "pending"
-- forever. db:check did not catch it because M0010 only exercised
-- invalid_token; the fixture-bearing tests were deferred to here.
--
-- CREATE OR REPLACE (M0010 stays as the historical record of the
-- prior state). The function body is byte-identical to M0010 except:
--   - validation CASE: `is_active = true → user_already_active` is
--     replaced by `onboarding_completed = true → already_onboarded`;
--     a new `is_active = false → user_inactive` guard is added
--     (symmetric to create_onboarding_token below — a deactivated
--     member must not onboard).
--   - activate UPDATE: SET onboarding_completed = true added;
--     SET is_active = true REMOVED — under M0011 a pending member is
--     already active; re-setting it implies it could have been false,
--     which is incoherent, and the user_inactive guard already
--     rejects is_active=false before the UPDATE can run.
--
-- ====================================================================
-- (2) create_onboarding_token — emission, server-controlled
-- ====================================================================
--
-- Justification for the 4th SECURITY DEFINER (CLAUDE.md §7 requires
-- this discussion before the commit):
--   - onboarding_tokens is write-restricted: sonar_app has SELECT
--     only (M0004 GRANT, M0005 REVOKE INSERT/UPDATE/DELETE) and there
--     is no write policy for anyone. By design tokens are born ONLY
--     through a controlled function — SECURITY DEFINER (owner,
--     BYPASSRLS) is the only path that can INSERT.
--   - Hash + invalidate-prior + INSERT must be atomic (one statement
--     context) to avoid a window with two live links.
--   - The raw token is generated in Node (generateOnboardingToken,
--     32 bytes → 64 hex chars) and passed in, hashed in-SQL with the
--     core sha256() — same pattern as consume (no pgcrypto;
--     gen_random_bytes is pgcrypto-only and is NOT enabled). The raw
--     is NEVER returned by this function (the caller already has it)
--     and NEVER stored — only its SHA-256.
-- Analogous in shape to consume_onboarding_token: pre-auth context,
-- the function owns the controlled bypass. This is the 4th and (for
-- the onboarding lifecycle) final planned door; a 5th requires an
-- explicit architectural discussion before the commit.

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
		-- Outcome from the pre-update snapshot. CASE order is
		-- deliberate: invalid (no token row) → already_used → expired
		-- → already_onboarded → user_inactive. NULL = eligible.
		-- M0012: the old `is_active = true → user_already_active`
		-- guard was wrong under the M0011 model (pending IS active);
		-- the onboarding-state question is onboarding_completed, and
		-- a deactivated member is rejected separately.
		validation AS (
			SELECT
				tl.token_user_id AS v_user_id,
				u.email          AS v_user_email,
				u.role           AS v_user_role,
				u.company_id     AS v_company_id,
				-- T2 EXPIRED branch is NOT exercised by automated db:check.
				-- Why: db:check runs as sonar_app (FORCE RLS, GRANT SELECT
				-- only on onboarding_tokens) and create_onboarding_token
				-- guards p_ttl_hours > 0. Under sonar_app constraints, there
				-- is no path to create an expired token within a single
				-- transaction (NOW() is constant per txn). This impossibility
				-- IS a security property of the write-restricted token model.
				--
				-- Coverage equivalents:
				-- 1. Structural identity with already_used / already_onboarded
				--    / user_inactive branches (same CASE expression, same SQL
				--    parser path).
				-- 2. Claim re-check WHERE expires_at >= NOW() in UPDATE
				--    (defense in depth — if snapshot misses expired, claim
				--    rejects).
				-- 3. Human code review (this comment is part of the audit
				--    trail).
				--
				-- Verified manually at deploy time by Roberto: SELECT now() +
				-- interval '-1 hour' applied to a real token's expires_at via
				-- direct console connection, then consume rejects with
				-- error_reason='expired'. NOT codified as automated test.
				CASE
					WHEN tl.token_user_id IS NULL          THEN 'invalid_token'
					WHEN tl.token_consumed_at IS NOT NULL  THEN 'already_used'
					WHEN tl.token_expires_at < NOW()       THEN 'expired'
					WHEN u.onboarding_completed = true     THEN 'already_onboarded'
					WHEN u.is_active = false               THEN 'user_inactive'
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
		-- not touch the user record. M0012: sets onboarding_completed
		-- (the user is now onboarded); does NOT set is_active (pending
		-- is already active under M0011 — re-setting is incoherent and
		-- the user_inactive guard already blocked is_active=false).
		activate AS (
			UPDATE users u
			SET
				onboarding_completed = true,
				password_hash       = p_password_hash,
				email_verified      = NOW(),
				updated_at          = NOW()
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
	'Authentication primitive — SECURITY DEFINER bypass for token-based account activation (see docs/ANONYMITY.md §3.8.1). Pre-auth flow: the company is unknown until the token resolves, so RLS cannot be scoped and the function must run as owner. Validates the token, sets the password, marks the token consumed, and sets onboarding_completed=true — atomically, single-use, race-safe (the consumed_at IS NULL claim is the row-lock serialization point under READ COMMITTED). M0012 rewrote this for the M0011 pending model: the failure modes are now invalid_token, already_used, expired, already_onboarded, user_inactive (the M0010 guard user_already_active was wrong once a pending member became is_active=true — DEPRECATED, no longer emitted). It no longer sets is_active (a pending member is already active; the user_inactive guard rejects is_active=false before the write). Edge case unchanged: a token expiring between the validation snapshot and the claim UPDATE reports already_used instead of expired (both terminal; full rationale was in the M0010 comment/SQL). ALWAYS returns exactly one row. error_reason is AUDIT INFORMATION ONLY — the caller MUST collapse every failure into one generic message (privacy + token/user enumeration), hash the raw token identically (SHA-256 over UTF-8 bytes, hex), and rate-limit at the route. No timing defense by design: the raw token is ~256-bit random, not guessable.';--> statement-breakpoint

-- ----------------------------------------------------------------------
-- create_onboarding_token — 4th SECURITY DEFINER (emission)
-- ----------------------------------------------------------------------

CREATE OR REPLACE FUNCTION create_onboarding_token(
	p_user_id uuid,
	p_token_raw text,
	p_ttl_hours int DEFAULT 72
)
RETURNS TABLE (
	expires_at timestamptz,
	success boolean,
	error_reason text
)
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql
AS $$
DECLARE
	v_is_active boolean;
	v_onboarded boolean;
	v_expires timestamptz;
BEGIN
	-- Validate the TTL before anything: a non-positive TTL would
	-- produce expires_at <= created_at and trip the
	-- onboarding_tokens_expires_after_created CHECK with an ugly
	-- 23514 instead of a clean error_reason.
	IF p_ttl_hours <= 0 THEN
		RETURN QUERY SELECT NULL::timestamptz, false, 'invalid_ttl'::text;
		RETURN;
	END IF;

	SELECT u.is_active, u.onboarding_completed
	  INTO v_is_active, v_onboarded
	FROM users u
	WHERE u.id = p_user_id;

	IF NOT FOUND THEN
		RETURN QUERY SELECT NULL::timestamptz, false, 'user_not_found'::text;
		RETURN;
	END IF;

	IF v_onboarded THEN
		-- Already has a real password; do not re-issue a link.
		RETURN QUERY SELECT NULL::timestamptz, false, 'already_onboarded'::text;
		RETURN;
	END IF;

	IF NOT v_is_active THEN
		-- Deactivated member: no link should reach them.
		RETURN QUERY SELECT NULL::timestamptz, false, 'user_inactive'::text;
		RETURN;
	END IF;

	v_expires := NOW() + make_interval(hours => p_ttl_hours);

	-- Resend supersedes the old link: invalidate any still-valid
	-- unconsumed token for this user by stamping consumed_at = NOW().
	-- Here consumed_at means "invalidated at", NOT "the user consumed
	-- it" — the prior rows stay as an audit trail of resend attempts.
	-- Expired unconsumed tokens are left as-is: consume already
	-- rejects expired, so they need no invalidation.
	-- onboarding_tokens.expires_at qualified: bare `expires_at` is
	-- ambiguous with the RETURNS TABLE OUT column of the same name
	-- (plpgsql 42702). consumed_at/user_id have no same-named
	-- variable so they need no qualification.
	UPDATE onboarding_tokens
	SET consumed_at = NOW()
	WHERE user_id = p_user_id
	  AND consumed_at IS NULL
	  AND onboarding_tokens.expires_at >= NOW();

	-- The raw token never touches the DB — only its SHA-256, computed
	-- in-SQL with the core sha256() (same as consume; no pgcrypto).
	INSERT INTO onboarding_tokens (user_id, token_hash, expires_at)
	VALUES (
		p_user_id,
		encode(sha256(convert_to(p_token_raw, 'UTF8')), 'hex'),
		v_expires
	);

	RETURN QUERY SELECT v_expires, true, NULL::text;
END;
$$;--> statement-breakpoint

COMMENT ON FUNCTION create_onboarding_token(uuid, text, int) IS
	'Authentication primitive — SECURITY DEFINER bypass for onboarding-token EMISSION (the 4th controlled door; see docs/ANONYMITY.md §3.8.1). onboarding_tokens is SELECT-only for sonar_app (M0004/M0005); tokens are born only through this function. The raw token is generated by the caller in Node (generateOnboardingToken, 32 bytes → 64 hex chars, ~256-bit entropy) and passed in; this function stores ONLY its SHA-256 (core sha256(), no pgcrypto) and NEVER returns or persists the raw. On resend it invalidates any prior still-valid unconsumed token for the user (consumed_at = NOW() = "invalidated at", audit trail preserved) so at most one live link exists. Failure modes (one row, success=false): invalid_ttl, user_not_found, already_onboarded, user_inactive — symmetric to consume''s guards. TTL default 72h, per-call configurable. Caller MUST put the raw token in the e-mail body only, never log or persist it; the raw is the sole credential consume_onboarding_token accepts.';--> statement-breakpoint

-- sonar_app needs EXECUTE to call this from createMember / the
-- "Reenviar onboarding" action (M0012-app). SECURITY DEFINER runs as
-- owner (neondb_owner, BYPASSRLS) regardless of caller; sonar_app
-- only needs the right to INVOKE it, not direct INSERT on
-- onboarding_tokens (it has none, by design — M0004/M0005).
GRANT EXECUTE ON FUNCTION create_onboarding_token(uuid, text, int) TO sonar_app;
