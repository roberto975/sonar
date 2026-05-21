-- ============================================================
-- M0019 — find_user_for_login returns name (topbar display).
--
-- CREATE OR REPLACE of the M0007 login primitive, adding `name` to the
-- result so the JWT auth path can thread the user's name into the
-- session (today session.user.name is undefined → the topbar falls
-- back to email). find_session_user (M0009, the standby database-
-- session path) already returns user_name; this brings the active JWT
-- path to parity.
--
-- This REPLACES an existing SECURITY DEFINER function — the "4 doors"
-- invariant is unchanged (DROP + CREATE nets one function). DROP+CREATE
-- (not CREATE OR REPLACE) is required because adding a RETURNS TABLE
-- column changes the return type, which CREATE OR REPLACE forbids. The
-- GRANT is re-issued because DROP takes the privilege with it. The
-- timing-side-channel defense is preserved verbatim: the constant
-- FAKE_PASSWORD_HASH and the COALESCE/LEFT JOIN structure are
-- untouched; `name` is just one more column from the same join (NULL
-- on a miss, harmless — auth fails on the bcrypt compare regardless).
-- ============================================================
DROP FUNCTION IF EXISTS find_user_for_login(text);--> statement-breakpoint
CREATE FUNCTION find_user_for_login(p_email text)
RETURNS TABLE (
	id uuid,
	name text,
	password_hash text,
	role user_role,
	company_id uuid,
	user_is_active boolean,
	company_is_active boolean
)
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql
AS $$
BEGIN
	RETURN QUERY
	SELECT
		u.id,
		u.name AS name,
		-- COALESCE swaps in FAKE_PASSWORD_HASH when the user is not
		-- found (u.password_hash IS NULL via LEFT JOIN miss). HARDCODED
		-- BY DESIGN — see M0007 / ANONYMITY.md §3.8.1. Do NOT regenerate
		-- per deploy, move to env, or change the cost factor.
		COALESCE(
			u.password_hash,
			'$2b$12$oOS9ZEwifFVCJ7MttKg6DuZjb6pK0IrrnkAX/6tFWbc/sntiWBbJ2'
		) AS password_hash,
		u.role,
		u.company_id,
		COALESCE(u.is_active, false) AS user_is_active,
		-- super_admin has company_id IS NULL → LEFT JOIN miss →
		-- COALESCE gives true (never blocked by company suspension).
		COALESCE(c.is_active, true) AS company_is_active
	FROM (SELECT lower(p_email) AS email) input
	LEFT JOIN users u ON u.email = input.email
	LEFT JOIN companies c ON c.id = u.company_id;
END;
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION find_user_for_login(text) TO sonar_app;--> statement-breakpoint
COMMENT ON FUNCTION find_user_for_login(text) IS
'Authentication primitive — SECURITY DEFINER bypass of RLS for pre-auth login lookup. Returns exactly one row containing id, name, password_hash, role, company_id, user_is_active, company_is_active. When the email does not match, returns a row with a constant fake bcrypt hash to defeat timing-based email enumeration. The fake hash is hardcoded by design — see in-function comment. See docs/ANONYMITY.md §3.8.1.

CONTRACT WITH THE CALLING APP:
  1. ALWAYS run bcrypt.compare on the returned password_hash, regardless of any other field. Do NOT early-return on user_is_active=false or company_is_active=false BEFORE the compare — that creates a timing fork.
  2. Aggregate ALL failure modes (user not found, wrong password, user inactive, company suspended for admin) into a single error path with identical message and identical observable timing.
  3. Never return field-level error messages ("empresa suspensa", "user inativo") to the unauthenticated caller — those leak enumeration info.
  4. Apply rate limiting at the route layer (per IP + per email) — the timing defense covers single-attempt enumeration; rate limit covers volume-based attacks.

Without this contract honored by the app, the SQL-side timing defense is undone by app-level branching.';
