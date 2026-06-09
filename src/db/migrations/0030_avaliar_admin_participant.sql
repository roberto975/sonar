-- Sonar — M0030: admins participate in evaluations (the response path opens to
-- admin). PRIVACY-CRITICAL (docs/ANONYMITY.md §3.8–§3.10).
--
-- Context: PRODUCT eligibility makes BOTH admins and members evaluatees /
-- evaluators (the cycle wizard offers admins). The response flow, however, was
-- built member-only — so an admin who was assigned (e.g. their own self-
-- assessment) hit "Apenas membros respondem avaliações" and could not submit.
-- This migration opens exactly the three DB surfaces the submit + report read
-- need, and NOTHING more. super_admin (the transversal Serraggio operator) is
-- never a participant and is intentionally left out of every change here.
--
-- Three changes, each the admin twin of an existing member rule:
--   1. pending_submissions — a FOR INSERT policy for admin, with the SAME
--      ownership check as the member one. Admin still has NO SELECT/UPDATE/
--      DELETE on the buffer: the anonymity envelope (§3.9) is unchanged — an
--      admin can write their OWN submission but can never inspect submissions
--      in flight (the most likely insider attacker is the company's HR admin).
--   2. validate_cycle_assignment — INVARIANT 4 lets an admin COMPLETE their own
--      assignment on a non-draft cycle (the member path), while still blocking
--      every other admin mutation post-draft. The guard is as tight as
--      protect_cycle_assignments_member_columns: own row, is_completed
--      false→true, no structural column touched.
--   3. cycle_report_meta — a FOR SELECT policy for admin scoped to
--      evaluatee = self, so an admin-evaluatee reads their OWN report. It does
--      NOT widen admin to company-wide report content — everyone else's reports
--      stay closed to admin (the "admin V1 sees status, never content" rule,
--      PRODUCT §2, holds for all reports but the admin's own).
--
-- No SECURITY DEFINER is added or changed; the "4 doors" invariant is untouched.

-- ===== 1. pending_submissions: admin INSERT (twin of member_insert) =====
-- Ownership is validated exactly like the member policy (M0017): an
-- (evaluator = caller, evaluatee = row) assignment must exist, not yet
-- completed, in an active cycle. Default-deny still applies for admin on
-- SELECT/UPDATE/DELETE — only INSERT is admitted.
CREATE POLICY "pending_submissions_admin_insert" ON "pending_submissions"
FOR INSERT
WITH CHECK (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycle_assignments ca
        INNER JOIN cycles c ON c.id = ca.cycle_id
        WHERE ca.cycle_id = pending_submissions.cycle_id
            AND ca.evaluatee_id = pending_submissions.evaluatee_id
            AND ca.evaluator_id::text = current_setting('app.current_user_id', true)
            AND ca.is_completed = false
            AND c.status = 'active'
    )
);
--> statement-breakpoint

-- ===== 2. validate_cycle_assignment: admin may complete OWN assignment =====
-- Full CREATE OR REPLACE: the body is reproduced verbatim from M0016, the only
-- change being INVARIANT 4's admin branch (marked "M0030" below). SECURITY
-- INVOKER preserved — this is not an auth door.
CREATE OR REPLACE FUNCTION validate_cycle_assignment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cycle_company_id uuid;
    v_cycle_status text;
    v_cycle_has_self_assessment boolean;
    v_evaluator_company_id uuid;
    v_evaluatee_company_id uuid;
    v_template_company_id uuid;
    v_role_company_id uuid;
    v_role_slug text;
    v_snapshot_cycle_id uuid;
    v_snapshot_original_template_id uuid;
BEGIN
    -- Read cycle context. Cycle is the tenant anchor.
    SELECT company_id, status, has_self_assessment
        INTO v_cycle_company_id, v_cycle_status, v_cycle_has_self_assessment
    FROM cycles WHERE id = NEW.cycle_id;

    IF v_cycle_company_id IS NULL THEN
        RAISE EXCEPTION 'Cycle % not found', NEW.cycle_id;
    END IF;

    -- ---------- INVARIANT 1: company consistency ----------
    SELECT company_id INTO v_evaluator_company_id
        FROM users WHERE id = NEW.evaluator_id;
    SELECT company_id INTO v_evaluatee_company_id
        FROM users WHERE id = NEW.evaluatee_id;
    SELECT company_id INTO v_template_company_id
        FROM templates WHERE id = NEW.template_id;
    SELECT company_id, slug INTO v_role_company_id, v_role_slug
        FROM evaluator_role_categories
        WHERE id = NEW.evaluator_role_category_id;

    IF v_cycle_company_id IS DISTINCT FROM v_evaluator_company_id THEN
        RAISE EXCEPTION
            'Company mismatch: cycle %, evaluator %',
            v_cycle_company_id, v_evaluator_company_id;
    END IF;
    IF v_cycle_company_id IS DISTINCT FROM v_evaluatee_company_id THEN
        RAISE EXCEPTION
            'Company mismatch: cycle %, evaluatee %',
            v_cycle_company_id, v_evaluatee_company_id;
    END IF;
    IF v_cycle_company_id IS DISTINCT FROM v_template_company_id THEN
        RAISE EXCEPTION
            'Company mismatch: cycle %, template %',
            v_cycle_company_id, v_template_company_id;
    END IF;
    IF v_cycle_company_id IS DISTINCT FROM v_role_company_id THEN
        RAISE EXCEPTION
            'Company mismatch: cycle %, role category %',
            v_cycle_company_id, v_role_company_id;
    END IF;

    -- ---------- INVARIANT 2: snapshot_template_id consistency ----------
    IF NEW.snapshot_template_id IS NOT NULL THEN
        SELECT cycle_id, original_template_id
            INTO v_snapshot_cycle_id, v_snapshot_original_template_id
        FROM cycle_snapshot_templates
        WHERE id = NEW.snapshot_template_id;

        IF v_snapshot_cycle_id IS NULL THEN
            RAISE EXCEPTION
                'snapshot_template_id % does not exist',
                NEW.snapshot_template_id;
        END IF;
        IF v_snapshot_cycle_id IS DISTINCT FROM NEW.cycle_id THEN
            RAISE EXCEPTION
                'snapshot_template_id belongs to cycle %, not %',
                v_snapshot_cycle_id, NEW.cycle_id;
        END IF;
        -- Defense in depth: when the snapshot still knows its pool
        -- ancestor (original_template_id non-NULL), it must match
        -- the row's template_id. The NULL case (admin hard-deleted
        -- the pool template post-snapshot) is allowed — the
        -- snapshot is the authoritative reference at that point.
        IF v_snapshot_original_template_id IS NOT NULL
            AND v_snapshot_original_template_id IS DISTINCT FROM NEW.template_id THEN
            RAISE EXCEPTION
                'snapshot_template_id.original_template_id (%) does not match template_id (%)',
                v_snapshot_original_template_id, NEW.template_id;
        END IF;
    END IF;

    -- ---------- INVARIANT 3: self-pair semantics ----------
    IF NEW.evaluator_id = NEW.evaluatee_id THEN
        IF v_role_slug IS DISTINCT FROM 'self' THEN
            RAISE EXCEPTION
                'Self assignment requires role slug=''self'', got ''%''',
                v_role_slug;
        END IF;
        IF NOT v_cycle_has_self_assessment THEN
            RAISE EXCEPTION
                'Cycle % does not allow self-assessment (has_self_assessment=false)',
                NEW.cycle_id;
        END IF;
    ELSE
        IF v_role_slug = 'self' THEN
            RAISE EXCEPTION
                'Role slug=''self'' requires evaluator_id = evaluatee_id';
        END IF;
    END IF;

    -- ---------- INVARIANT 4: cycle status gate ----------
    -- Bypass when the call comes from within another trigger (the
    -- snapshot trigger's UPDATE / PERFORM). In that case INVARIANTS
    -- 1-3 still apply (they ran above), but the status check is
    -- skipped because the system-driven flow legitimately needs to
    -- mutate assignments after status='active'.
    IF pg_trigger_depth() > 1 THEN
        RETURN NEW;
    END IF;

    -- Direct (depth 1) call by user. Per-role behavior:
    IF current_setting('app.current_user_role', true) = 'super_admin' THEN
        RETURN NEW;
    ELSIF current_setting('app.current_user_role', true) = 'member' THEN
        -- Member's column/ownership restrictions are enforced by
        -- protect_cycle_assignments_member_columns. The status gate
        -- doesn't apply: members complete assignments in 'active'.
        RETURN NEW;
    ELSIF current_setting('app.current_user_role', true) = 'admin' THEN
        IF v_cycle_status IS DISTINCT FROM 'draft' THEN
            -- M0030: admins are cycle participants too (PRODUCT eligibility is
            -- admin + member). An admin acting as their OWN evaluator may
            -- COMPLETE their assignment on a non-draft cycle — exactly the
            -- member path — but NOTHING else post-draft. This guard is as tight
            -- as protect_cycle_assignments_member_columns: UPDATE only, own row
            -- (evaluator = caller), is_completed flipping false→true, and not a
            -- single structural column touched. completed_at / updated_at are
            -- set by the later triggers (03/04), so they are intentionally NOT
            -- pinned here. Any other admin mutation post-draft still raises.
            IF TG_OP = 'UPDATE'
                AND NEW.evaluator_id::text = current_setting('app.current_user_id', true)
                AND OLD.is_completed = false
                AND NEW.is_completed = true
                AND NEW.cycle_id IS NOT DISTINCT FROM OLD.cycle_id
                AND NEW.evaluator_id IS NOT DISTINCT FROM OLD.evaluator_id
                AND NEW.evaluatee_id IS NOT DISTINCT FROM OLD.evaluatee_id
                AND NEW.evaluator_role_category_id
                    IS NOT DISTINCT FROM OLD.evaluator_role_category_id
                AND NEW.template_id IS NOT DISTINCT FROM OLD.template_id
                AND NEW.snapshot_template_id
                    IS NOT DISTINCT FROM OLD.snapshot_template_id
            THEN
                RETURN NEW;
            END IF;
            IF TG_OP = 'INSERT' THEN
                RAISE EXCEPTION
                    'Cannot insert assignments after cycle is %', v_cycle_status;
            ELSE
                RAISE EXCEPTION
                    'Admin cannot modify assignments after cycle is % (except completing their own assignment)',
                    v_cycle_status;
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;
--> statement-breakpoint

COMMENT ON FUNCTION validate_cycle_assignment() IS
    'BEFORE INSERT OR UPDATE on cycle_assignments. Validates 4 invariants (company consistency, snapshot consistency, self-pair semantics, status gate). M0030: INVARIANT 4 lets an admin complete their OWN assignment (is_completed false→true, no structural change) on a non-draft cycle — admins are cycle participants too (PRODUCT eligibility); every other admin post-draft mutation still raises. Status gate bypassed at pg_trigger_depth() > 1 (snapshot trigger chain). SECURITY INVOKER.';
--> statement-breakpoint

-- ===== 3. cycle_report_meta: admin reads OWN report meta =====
-- Twin of cycle_report_meta_member_read_own (M0028): an admin who is an
-- evaluatee reads their OWN report aggregate. Scoped to evaluatee = self, so
-- this does NOT give admin company-wide report content — others' reports stay
-- closed to admin (PRODUCT §2). The report page already hard-scopes
-- evaluateeId = ctx.userId (src/app/(app)/relatorio/[cycleId]/page.tsx), so
-- this policy is what makes an admin-evaluatee's OWN report resolve instead of
-- reading back zero rows and rendering "indisponível".
CREATE POLICY "cycle_report_meta_admin_read_own" ON "cycle_report_meta"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND evaluatee_id::text = current_setting('app.current_user_id', true)
);
