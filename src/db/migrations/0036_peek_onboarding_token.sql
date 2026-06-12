-- Migration 0036 — peek_onboarding_token (5th SECURITY DEFINER)
--
-- Context: docs/ANONYMITY.md §3.8.1, CLAUDE.md §7. Pure DDL (CREATE
-- FUNCTION + COMMENT + GRANT) — no DML, no backfill, no table change.
--
-- Justification for the 5th SECURITY DEFINER door (the CLAUDE.md §7
-- architectural discussion happened 2026-06-12; approved by Roberto):
--
--   - Smoke-test finding 2026-06-12: /onboarding rendered the
--     password form BLIND — a consumed/expired/garbled link showed the
--     full form and only failed after the member typed and submitted a
--     password (consume_onboarding_token is the only validation). The
--     fix requires the page to ask "is this link still usable?" BEFORE
--     rendering the form.
--   - Pre-auth, that question is unanswerable without a definer:
--     onboarding_tokens is RLS-forced with NO read policy granting
--     pre-auth access, and the company is unknown until the token
--     resolves, so withTenant cannot be scoped (the exact argument of
--     the consume/create doors).
--   - Validation must NOT consume: mail scanners (Outlook Safe Links
--     and friends) prefetch GET links — consuming on page render would
--     burn every invite before the member ever clicked. Hence a
--     separate READ-ONLY door instead of reusing consume.
--
-- Containment — this door is strictly weaker than the existing ones:
--   - Returns a single boolean. No reason, no user data, no token
--     metadata. A prober cannot distinguish "never existed" from
--     "already used" from "expired" from "user deactivated" — tighter
--     than consume's error_reason (which is at least audit-visible to
--     the app). Boolean-only IS the anti-enumeration contract.
--   - STABLE, LANGUAGE sql, single EXISTS — no writes, no control
--     flow, auditable at a glance.
--   - UX-only by contract: the page uses it to choose form vs
--     friendly-error panel. consume_onboarding_token at submit remains
--     the single authority; a peek=true is never security-relevant
--     (the token can expire between render and submit).
--
-- The eligibility predicate mirrors consume_onboarding_token's
-- validation CASE exactly (M0012): token row exists, not consumed,
-- not expired (expires_at >= NOW(), same boundary as the claim's
-- re-check), user not yet onboarded, user active. If consume's guards
-- ever change, this predicate MUST change in the same migration.

CREATE FUNCTION peek_onboarding_token(p_token_raw text)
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
		  AND t.consumed_at IS NULL
		  AND t.expires_at >= NOW()
		  AND u.onboarding_completed = false
		  AND u.is_active = true
	);
$$;--> statement-breakpoint

COMMENT ON FUNCTION peek_onboarding_token(text) IS
	'Authentication primitive — read-only SECURITY DEFINER pre-validation of an onboarding link (the 5th controlled door; see docs/ANONYMITY.md §3.8.1, approved 2026-06-12). Returns TRUE iff the raw token (hashed SHA-256 over UTF-8 bytes, hex — same as consume) maps to an unconsumed, unexpired token whose user is active and not yet onboarded — the exact eligibility predicate of consume_onboarding_token''s validation. BOOLEAN-ONLY BY DESIGN: no reason, no user data — a prober cannot distinguish which condition failed (anti-enumeration, stricter than consume''s audit-only error_reason). NEVER consumes or writes (STABLE): mail scanners prefetch GET links, so the page-render check must be side-effect-free. UX-ONLY CONTRACT: callers use it to decide form vs error panel before rendering; consume_onboarding_token at submit remains the single authority. Caller MUST NOT log the raw token and SHOULD fail open (render the form) if this call errors.';--> statement-breakpoint

-- sonar_app needs EXECUTE to call this from the /onboarding page
-- render (dbPublic). Same rationale as the other doors: SECURITY
-- DEFINER runs as owner regardless of caller; sonar_app only needs
-- the right to INVOKE.
GRANT EXECUTE ON FUNCTION peek_onboarding_token(text) TO sonar_app;
