-- M0032 — member self password update (/configuracoes; PRODUCT.md §2.2).
--
-- Members are SELECT-only on `users` (M0001: users_member_read_company) —
-- user management is admin's job. The one legitimate self-service write a
-- member has is CHANGING THEIR OWN PASSWORD. Admin and super_admin already
-- reach their own row through their FOR ALL policies; this migration adds
-- the member-shaped path, deliberately narrow:
--
--   1. A new UPDATE policy admits a member ONLY to their own row, in their
--      own company (fail-closed current_setting pattern, same as every
--      policy in this schema).
--   2. RLS cannot compare OLD vs NEW, so the policy alone would let a
--      member UPDATE their own `role` to 'admin' (privilege escalation) or
--      flip `is_active`/`onboarding_completed`. The BEFORE UPDATE trigger
--      below closes that: for app.current_user_role = 'member', the ONLY
--      columns allowed to change are `password_hash` and `updated_at`.
--      The comparison is jsonb-subtraction over the WHOLE row, so any
--      column added to `users` in the future is protected by default
--      (forgetting to update a column list would otherwise silently allow
--      changes to it).
--
-- SECURITY INVOKER (no 5th SECURITY DEFINER — CLAUDE.md §7). DDL only, no
-- DML → no set_config needed. sonar_app already holds UPDATE on users
-- (M0003); RLS + this trigger are what scope it.

CREATE POLICY "users_member_self_update" ON "users"
FOR UPDATE
USING (
	current_setting('app.current_user_role', true) = 'member'
	AND id::text = current_setting('app.current_user_id', true)
	AND company_id::text = current_setting('app.current_company_id', true)
)
WITH CHECK (
	current_setting('app.current_user_role', true) = 'member'
	AND id::text = current_setting('app.current_user_id', true)
	AND company_id::text = current_setting('app.current_company_id', true)
);
--> statement-breakpoint

CREATE FUNCTION enforce_member_self_update_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
	-- Guard applies to the member role only: admin's company-wide edit
	-- rights (M0001 users_admin_company_scope) and super_admin stay as
	-- they are. password_hash and updated_at are the whole allowed
	-- surface of a member self-update.
	IF current_setting('app.current_user_role', true) = 'member'
	   AND (to_jsonb(OLD) - 'password_hash' - 'updated_at')
	       IS DISTINCT FROM
	       (to_jsonb(NEW) - 'password_hash' - 'updated_at')
	THEN
		RAISE EXCEPTION 'members may only change their own password'
			USING ERRCODE = '42501';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint

COMMENT ON FUNCTION enforce_member_self_update_columns() IS
	'M0032 guard for users_member_self_update: RLS cannot diff OLD vs NEW, so without this a member could escalate their own role. Members may only change password_hash (+updated_at); jsonb whole-row comparison protects future columns by default.';
--> statement-breakpoint

CREATE TRIGGER "trg_users_member_self_update_columns"
BEFORE UPDATE ON "users"
FOR EACH ROW
EXECUTE FUNCTION enforce_member_self_update_columns();
