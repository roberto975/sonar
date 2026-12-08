-- Sonar — M0044: password reset by e-mail, on the onboarding-token
-- machinery (PLANO-DIRETORIA PR 17, option R1; docs/ANONYMITY.md §3.8.1).
--
-- onboarding_tokens gains `purpose` ('onboarding' | 'password_reset'). The
-- three existing SECURITY DEFINER functions take the purpose and check it:
--   - create_onboarding_token: 'password_reset' only for an active,
--     onboarded user who is not super_admin (super_admin resets only via
--     SQL); a new token invalidates the user's live tokens of the SAME
--     purpose;
--   - consume_onboarding_token: a token works only for its own purpose; a
--     reset token presented as onboarding (or the reverse) is answered
--     exactly like a token that does not exist;
--   - peek_onboarding_token: the same eligibility, per purpose.
-- No new SECURITY DEFINER (still 5): the functions are dropped and created
-- again with the extra parameter. The new parameter has a default
-- ('onboarding'), so the calls of the code already deployed keep working
-- between this migration and the merge.
--
-- EXECUTE is revoked from PUBLIC and granted to sonar_app only (the old
-- functions relied on the explicit grant; the revoke closes the default
-- PUBLIC grant every new function gets).

ALTER TABLE "onboarding_tokens" ADD COLUMN "purpose" text DEFAULT 'onboarding' NOT NULL;--> statement-breakpoint
ALTER TABLE "onboarding_tokens" ADD CONSTRAINT "onboarding_tokens_purpose_valid" CHECK ("onboarding_tokens"."purpose" IN ('onboarding', 'password_reset'));
--> statement-breakpoint
COMMENT ON COLUMN "onboarding_tokens"."purpose" IS
  'onboarding (first password, 72h) or password_reset (Esqueci minha senha, 1h). Every token function checks it: a token works only for its own purpose. M0044.';
--> statement-breakpoint

-- ===== create_onboarding_token =====
DROP FUNCTION create_onboarding_token(uuid, text, int);
--> statement-breakpoint
CREATE FUNCTION create_onboarding_token(
	p_user_id uuid,
	p_token_raw text,
	p_ttl_hours int DEFAULT 72,
	p_purpose text DEFAULT 'onboarding'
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
	v_role user_role;
	v_expires timestamptz;
BEGIN
	IF p_purpose IS NULL OR p_purpose NOT IN ('onboarding', 'password_reset') THEN
		RETURN QUERY SELECT NULL::timestamptz, false, 'invalid_purpose'::text;
		RETURN;
	END IF;
	-- A non-positive TTL would trip onboarding_tokens_expires_after_created
	-- with an ugly 23514 instead of a clean error_reason.
	IF p_ttl_hours <= 0 THEN
		RETURN QUERY SELECT NULL::timestamptz, false, 'invalid_ttl'::text;
		RETURN;
	END IF;

	SELECT u.is_active, u.onboarding_completed, u.role
	  INTO v_is_active, v_onboarded, v_role
	FROM users u
	WHERE u.id = p_user_id;

	IF NOT FOUND THEN
		RETURN QUERY SELECT NULL::timestamptz, false, 'user_not_found'::text;
		RETURN;
	END IF;
	IF p_purpose = 'onboarding' AND v_onboarded THEN
		-- Already has a real password; do not re-issue a first-access link.
		RETURN QUERY SELECT NULL::timestamptz, false, 'already_onboarded'::text;
		RETURN;
	END IF;
	IF p_purpose = 'password_reset' AND NOT v_onboarded THEN
		-- No password to reset yet: the caller sends an onboarding link.
		RETURN QUERY SELECT NULL::timestamptz, false, 'not_onboarded'::text;
		RETURN;
	END IF;
	IF p_purpose = 'password_reset' AND v_role = 'super_admin' THEN
		-- The super_admin password is reset only via SQL (decision 07/12).
		RETURN QUERY SELECT NULL::timestamptz, false, 'not_allowed'::text;
		RETURN;
	END IF;
	IF NOT v_is_active THEN
		RETURN QUERY SELECT NULL::timestamptz, false, 'user_inactive'::text;
		RETURN;
	END IF;

	v_expires := NOW() + make_interval(hours => p_ttl_hours);

	-- A new token supersedes the user's live tokens of the SAME purpose
	-- (consumed_at here means "invalidated at"; rows stay as an audit trail).
	-- onboarding_tokens.expires_at is qualified: the bare name is ambiguous
	-- with the RETURNS TABLE column (plpgsql 42702).
	UPDATE onboarding_tokens
	SET consumed_at = NOW()
	WHERE user_id = p_user_id
	  AND onboarding_tokens.purpose = p_purpose
	  AND consumed_at IS NULL
	  AND onboarding_tokens.expires_at >= NOW();

	-- The raw token never touches the DB, only its SHA-256.
	INSERT INTO onboarding_tokens (user_id, token_hash, expires_at, purpose)
	VALUES (
		p_user_id,
		encode(sha256(convert_to(p_token_raw, 'UTF8')), 'hex'),
		v_expires,
		p_purpose
	);

	RETURN QUERY SELECT v_expires, true, NULL::text;
END;
$$;
--> statement-breakpoint
COMMENT ON FUNCTION create_onboarding_token(uuid, text, int, text) IS
	'Authentication primitive — SECURITY DEFINER bypass for token EMISSION (one of the 5 controlled doors; docs/ANONYMITY.md §3.8.1). onboarding_tokens is SELECT-only for sonar_app; tokens are born only here. The caller generates the raw token in Node (32 bytes) and passes it in; only its SHA-256 is stored and the raw is never returned. M0044 adds p_purpose: onboarding (first password; user not yet onboarded) or password_reset (user onboarded, never super_admin). A new token invalidates the user''s live tokens of the same purpose. Failure modes (one row, success=false): invalid_purpose, invalid_ttl, user_not_found, already_onboarded, not_onboarded, not_allowed, user_inactive. The caller MUST put the raw token in the e-mail body only, never log or persist it.';
--> statement-breakpoint
REVOKE ALL ON FUNCTION create_onboarding_token(uuid, text, int, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION create_onboarding_token(uuid, text, int, text) TO sonar_app;
--> statement-breakpoint

-- ===== consume_onboarding_token =====
DROP FUNCTION consume_onboarding_token(text, text);
--> statement-breakpoint
CREATE FUNCTION consume_onboarding_token(
	p_token_raw text,
	p_password_hash text,
	p_purpose text DEFAULT 'onboarding'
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
		-- Anchored on input: always exactly one row. A token of another
		-- purpose is treated like a missing one (NULL token columns), so it
		-- answers 'invalid_token' and returns no user data.
		token_lookup AS (
			SELECT
				input.token_hash,
				t.user_id     AS token_user_id,
				t.expires_at  AS token_expires_at,
				t.consumed_at AS token_consumed_at
			FROM input
			LEFT JOIN onboarding_tokens t
				ON t.token_hash = input.token_hash
				AND t.purpose = p_purpose
		),
		-- Outcome from the pre-update snapshot. Order: invalid → already
		-- used → expired → per-purpose state → inactive. NULL = eligible.
		-- The expired branch is covered as in M0012 (db:check cannot mint an
		-- expired token as sonar_app; the claim re-checks expires_at).
		validation AS (
			SELECT
				tl.token_user_id AS v_user_id,
				u.email          AS v_user_email,
				u.role           AS v_user_role,
				u.company_id     AS v_company_id,
				CASE
					WHEN tl.token_user_id IS NULL          THEN 'invalid_token'
					WHEN tl.token_consumed_at IS NOT NULL  THEN 'already_used'
					WHEN tl.token_expires_at < NOW()       THEN 'expired'
					WHEN p_purpose = 'onboarding'
					     AND u.onboarding_completed = true THEN 'already_onboarded'
					WHEN p_purpose = 'password_reset'
					     AND u.onboarding_completed = false THEN 'not_onboarded'
					WHEN p_purpose = 'password_reset'
					     AND u.role = 'super_admin'        THEN 'invalid_token'
					WHEN u.is_active = false               THEN 'user_inactive'
					ELSE NULL
				END AS v_error
			FROM token_lookup tl
			LEFT JOIN users u ON u.id = tl.token_user_id
		),
		-- Atomic single-use claim; consumed_at IS NULL is the serialization
		-- point. Purpose and expiry are re-checked here.
		claim AS (
			UPDATE onboarding_tokens t
			SET consumed_at = NOW()
			FROM input, validation v
			WHERE t.token_hash = input.token_hash
			  AND t.purpose = p_purpose
			  AND t.consumed_at IS NULL
			  AND t.expires_at >= NOW()
			  AND v.v_error IS NULL
			RETURNING t.user_id AS claimed_user_id
		),
		-- Only the claim winner writes the password. For password_reset the
		-- user is already onboarded, so onboarding_completed = true is a
		-- no-op; email_verified is refreshed (the link proved the inbox).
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
$$;
--> statement-breakpoint
COMMENT ON FUNCTION consume_onboarding_token(text, text, text) IS
	'Authentication primitive — SECURITY DEFINER bypass for token-based password setting (docs/ANONYMITY.md §3.8.1). Pre-auth: the company is unknown until the token resolves, so the function runs as owner. Validates the token FOR ITS PURPOSE (M0044: onboarding or password_reset; a token of another purpose is answered as invalid_token with no user data), sets the password, marks the token consumed and (onboarding) sets onboarding_completed — atomically, single-use, race-safe. Failure modes: invalid_token, already_used, expired, already_onboarded (onboarding), not_onboarded (password_reset), user_inactive. ALWAYS returns exactly one row. error_reason is AUDIT INFORMATION ONLY — the caller MUST collapse every failure into one generic message, hash the raw token identically (SHA-256 over UTF-8, hex) and rate-limit at the route.';
--> statement-breakpoint
REVOKE ALL ON FUNCTION consume_onboarding_token(text, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION consume_onboarding_token(text, text, text) TO sonar_app;
--> statement-breakpoint

-- ===== peek_onboarding_token =====
DROP FUNCTION peek_onboarding_token(text);
--> statement-breakpoint
CREATE FUNCTION peek_onboarding_token(
	p_token_raw text,
	p_purpose text DEFAULT 'onboarding'
)
RETURNS boolean
SECURITY DEFINER
STABLE
SET search_path = public
LANGUAGE sql
AS $$
	SELECT EXISTS (
		SELECT 1
		FROM onboarding_tokens t
		JOIN users u ON u.id = t.user_id
		WHERE t.token_hash = encode(sha256(convert_to(p_token_raw, 'UTF8')), 'hex')
		  AND t.purpose = p_purpose
		  AND t.consumed_at IS NULL
		  AND t.expires_at >= NOW()
		  AND u.is_active = true
		  AND (
			(p_purpose = 'onboarding' AND u.onboarding_completed = false)
			OR (p_purpose = 'password_reset'
			    AND u.onboarding_completed = true
			    AND u.role <> 'super_admin')
		  )
	);
$$;
--> statement-breakpoint
COMMENT ON FUNCTION peek_onboarding_token(text, text) IS
	'Authentication primitive — read-only SECURITY DEFINER pre-validation of a link (docs/ANONYMITY.md §3.8.1). TRUE iff the raw token maps to an unconsumed, unexpired token OF THIS PURPOSE (M0044) whose user meets the consume predicate for it (onboarding: active, not onboarded; password_reset: active, onboarded, not super_admin). BOOLEAN-ONLY (anti-enumeration). NEVER writes (STABLE): mail scanners prefetch GET links, so opening a link must not burn it. UX-only: consume remains the single authority.';
--> statement-breakpoint
REVOKE ALL ON FUNCTION peek_onboarding_token(text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION peek_onboarding_token(text, text) TO sonar_app;
