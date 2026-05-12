-- Migration 0007 — find_user_for_login SECURITY DEFINER (timing-safe)
--
-- Context: docs/ANONYMITY.md §3.8.1, subsections "Login: bypass
-- controlado via SECURITY DEFINER" and "Timing-side-channel em login".
--
-- Login is the ONE architectural exception to the "everything goes
-- through withTenant" rule. Pre-auth, the application only knows the
-- email the user typed — it has not resolved which company that
-- email belongs to, so it cannot SET app.current_company_id. Setting
-- nothing leaves the RLS policies fail-closed and login fails for
-- valid credentials too. This function bypasses RLS as a SECURITY
-- DEFINER running with the table owner's privileges (neondb_owner,
-- which has BYPASSRLS).
--
-- This is the ONLY SECURITY DEFINER bypass planned for V1. A second
-- one appearing in the codebase is a signal that demands explicit
-- justification at code review.
--
-- Timing-side-channel defense: the function ALWAYS returns one row,
-- even when the email does not exist (LEFT JOIN from an input
-- derived table guarantees one row out). When the user is not found,
-- COALESCE swaps in a constant FAKE_PASSWORD_HASH so the calling app
-- can still run bcrypt.compare and consume ~250ms regardless. The
-- constancy of the fake hash is the defense; regenerating it per
-- deploy or moving it to env vars REMOVES the timing equivalence
-- guarantee. See COMMENT ON FUNCTION below for the full contract
-- the calling app must honor.

CREATE OR REPLACE FUNCTION find_user_for_login(p_email text)
RETURNS TABLE (
	id uuid,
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
		-- COALESCE swaps in FAKE_PASSWORD_HASH when the user is not
		-- found (u.password_hash IS NULL via LEFT JOIN miss).
		--
		-- The constant below is a REAL bcrypt-12 hash, generated once
		-- at migration authoring time from the cleartext
		-- "sonar_login_timing_fake_2026". The cleartext is public
		-- (it lives in this comment); the security property is that
		-- bcrypt.compare on this value consumes the same ~250ms as
		-- bcrypt.compare on any real stored hash.
		--
		-- HARDCODED BY DESIGN. Do NOT:
		--   - regenerate per deploy
		--   - move to an environment variable
		--   - replace with bcrypt-of-current-secret
		--   - change the cost factor without recalibrating everywhere
		-- All of those reintroduce timing variance and remove the
		-- defense. See ANONYMITY.md §3.8.1 "Timing-side-channel em
		-- login" for the rationale.
		COALESCE(
			u.password_hash,
			'$2b$12$oOS9ZEwifFVCJ7MttKg6DuZjb6pK0IrrnkAX/6tFWbc/sntiWBbJ2'
		) AS password_hash,
		u.role,
		u.company_id,
		COALESCE(u.is_active, false) AS user_is_active,
		-- super_admin has company_id IS NULL → LEFT JOIN to companies
		-- returns no row → c.is_active IS NULL → COALESCE gives true.
		-- super_admin is never blocked by company suspension
		-- (PRODUCT.md §3.8). For admin/member, c.is_active is the
		-- company's actual suspension flag, which the app uses to
		-- decide whether to allow admin login.
		COALESCE(c.is_active, true) AS company_is_active
	FROM (SELECT lower(p_email) AS email) input
	LEFT JOIN users u ON u.email = input.email
	LEFT JOIN companies c ON c.id = u.company_id;
END;
$$;
--> statement-breakpoint

COMMENT ON FUNCTION find_user_for_login(text) IS
'Authentication primitive — SECURITY DEFINER bypass of RLS for pre-auth login lookup. Returns exactly one row containing id, password_hash, role, company_id, user_is_active, company_is_active. When the email does not match, returns a row with a constant fake bcrypt hash to defeat timing-based email enumeration. The fake hash is hardcoded by design — see in-function comment. See docs/ANONYMITY.md §3.8.1.

CONTRACT WITH THE CALLING APP:
  1. ALWAYS run bcrypt.compare on the returned password_hash, regardless of any other field. Do NOT early-return on user_is_active=false or company_is_active=false BEFORE the compare — that creates a timing fork.
  2. Aggregate ALL failure modes (user not found, wrong password, user inactive, company suspended for admin) into a single error path with identical message and identical observable timing.
  3. Never return field-level error messages ("empresa suspensa", "user inativo") to the unauthenticated caller — those leak enumeration info.
  4. Apply rate limiting at the route layer (per IP + per email) — the timing defense covers single-attempt enumeration; rate limit covers volume-based attacks.

Without this contract honored by the app, the SQL-side timing defense is undone by app-level branching.';
--> statement-breakpoint

-- sonar_app needs EXECUTE on this function to call it from the
-- credentials provider in the login route. The function is SECURITY
-- DEFINER, so it runs with the privileges of the owner (neondb_owner)
-- regardless of who calls it — sonar_app only needs the right to
-- INVOKE it, not the underlying read permissions on users/companies.
GRANT EXECUTE ON FUNCTION find_user_for_login(text) TO sonar_app;
