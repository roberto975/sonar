-- Migration 0015 — M0016 cycle_assignments + cycles.has_self_assessment
--                   + self-assessment populate + trigger_create_cycle_snapshot extension
--
-- Context:
--   - docs/PRODUCT.md §X.5 (auto-avaliação configurável) — TODO doc.
--   - docs/ANONYMITY.md §3.9.4 — TODO doc.
--   - CLAUDE.md §7 (RLS ENABLE + FORCE; SECURITY DEFINER fenced at 4
--     — every new function here is SECURITY INVOKER; the trigger
--     chain bypass via pg_trigger_depth() > 1 is a non-DEFINER way
--     to allow system-driven mutations from snapshot trigger).
--
-- ALTER:
--   1. cycles + has_self_assessment boolean NOT NULL DEFAULT true.
--      Cycle-level toggle for auto-generation of self rows at
--      activation. The validate trigger uses it to reject manual
--      self-pair INSERTs when false.
--
-- TABLES CREATED:
--   2. cycle_assignments — one row per (cycle, evaluator, evaluatee)
--      triple. UNIQUE on (cycle_id, evaluator_id, evaluatee_id):
--      a single role per pair per cycle (Roberto is Carla's peer
--      OR leader, not both). FKs: cycles (CASCADE), users x2
--      (CASCADE), evaluator_role_categories (RESTRICT — categories
--      with refs cannot be deleted), templates (RESTRICT),
--      cycle_snapshot_templates (SET NULL — super_admin cycle
--      cleanup nullifies; doesn't break assignment).
--
-- FUNCTIONS CREATED (all SECURITY INVOKER — 4-door invariant intact):
--   3. validate_cycle_assignment() — BEFORE INSERT OR UPDATE trigger.
--      Validates 4 invariants:
--        (1) company consistency across cycle / evaluator / evaluatee
--            / template / role_category.
--        (2) snapshot_template_id (if set) belongs to the same cycle
--            AND (if its original_template_id is non-NULL) matches
--            the row's template_id.
--        (3) evaluator_id = evaluatee_id ⇔ role_category.slug='self'
--            AND cycle.has_self_assessment.
--        (4) cycle status gate: admin can only INSERT/UPDATE while
--            cycle is draft. Bypass via pg_trigger_depth() > 1 when
--            the call comes from the snapshot trigger chain
--            (system-driven, not direct user action). Member's
--            INVARIANT 4 always passes (the per-column / per-row
--            restrictions are enforced by the protect trigger
--            below). Super_admin always passes.
--   4. protect_cycle_assignments_member_columns() — BEFORE UPDATE
--      trigger. When the caller is 'member', rejects any change
--      outside is_completed / completed_at / updated_at, any change
--      that would "uncomplete" a row (true → false), and any change
--      to a row whose evaluator_id ≠ current_user_id (members can
--      only modify their OWN assignments).
--   5. set_cycle_assignment_completed_at() — BEFORE UPDATE trigger
--      on is_completed. Auto-fills completed_at = now() on
--      false → true. Matches the cycles transition-timestamps
--      pattern from M0015.
--   6. reject_member_delete_assignment() — BEFORE DELETE trigger.
--      Members cannot delete assignments (the RLS policy admits the
--      DELETE because member_own is FOR ALL; the trigger is the
--      structural reject). Admin and super_admin pass through.
--   7. populate_cycle_self_assignments(uuid) — callable function.
--      For a given cycle, if has_self_assessment=true, inserts one
--      self-row per evaluatee found in existing assignments.
--      Idempotent via ON CONFLICT DO NOTHING on the UNIQUE
--      constraint. Derives snapshot_template_id by LEFT JOIN with
--      cycle_snapshot_templates — order-independent, doesn't rely
--      on previous UPDATEs.
--
-- TRIGGERS CREATED on cycle_assignments (numeric prefix where
-- ordering matters — same pattern as M0015 cycles):
--   - trg_cycle_assignments_01_validate_invariants (BEFORE INSERT
--     OR UPDATE)
--   - trg_cycle_assignments_02_protect_member_columns (BEFORE
--     UPDATE)
--   - trg_cycle_assignments_03_set_completed_at (BEFORE UPDATE OF
--     is_completed)
--   - trg_cycle_assignments_04_set_updated_at (BEFORE UPDATE)
--   - trg_cycle_assignments_reject_member_delete (BEFORE DELETE —
--     no numeric prefix because the BEFORE DELETE class has only
--     this trigger).
--
-- trigger_create_cycle_snapshot (M0015) is REPLACED with extended
-- body that additionally:
--   (a) UPDATEs cycle_assignments setting snapshot_template_id for
--       all rows in the activated cycle whose snapshot_template_id
--       is NULL (admin-created assignments from the draft phase).
--       The validate trigger's INVARIANT 4 bypass via
--       pg_trigger_depth() > 1 allows this UPDATE in 'active'
--       status — the call comes from within the snapshot trigger.
--   (b) PERFORMs populate_cycle_self_assignments(NEW.id) which
--       inserts self rows for every evaluatee. Same bypass story.
--
-- RLS triplet (super_admin/admin/member) + FORCE.
--   - super_admin: FOR ALL.
--   - admin: FOR ALL within own company (recursive subquery via
--     cycle_id → cycles.company_id, same shape as snapshot tables
--     in M0015).
--   - member: FOR ALL on rows where evaluator_id =
--     current_setting('app.current_user_id'). Triggers enforce
--     per-column / per-row restrictions; the policy provides the
--     row-visibility scope.

-- ----------------------------------------------------------------------
-- Drizzle-generated DDL
-- ----------------------------------------------------------------------

CREATE TABLE "cycle_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cycle_id" uuid NOT NULL,
	"evaluator_id" uuid NOT NULL,
	"evaluatee_id" uuid NOT NULL,
	"evaluator_role_category_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"snapshot_template_id" uuid,
	"is_completed" boolean DEFAULT false NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cycle_assignments_cycle_evaluator_evaluatee_unique" UNIQUE("cycle_id","evaluator_id","evaluatee_id"),
	CONSTRAINT "cycle_assignments_completed_at_consistent" CHECK (("cycle_assignments"."is_completed" = false) OR ("cycle_assignments"."completed_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "has_self_assessment" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "cycle_assignments" ADD CONSTRAINT "cycle_assignments_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_assignments" ADD CONSTRAINT "cycle_assignments_evaluator_id_users_id_fk" FOREIGN KEY ("evaluator_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_assignments" ADD CONSTRAINT "cycle_assignments_evaluatee_id_users_id_fk" FOREIGN KEY ("evaluatee_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_assignments" ADD CONSTRAINT "cycle_assignments_evaluator_role_category_id_evaluator_role_categories_id_fk" FOREIGN KEY ("evaluator_role_category_id") REFERENCES "public"."evaluator_role_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_assignments" ADD CONSTRAINT "cycle_assignments_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."templates"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_assignments" ADD CONSTRAINT "cycle_assignments_snapshot_template_id_cycle_snapshot_templates_id_fk" FOREIGN KEY ("snapshot_template_id") REFERENCES "public"."cycle_snapshot_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cycle_assignments_cycle_id_idx" ON "cycle_assignments" USING btree ("cycle_id");--> statement-breakpoint
CREATE INDEX "cycle_assignments_evaluator_completed_idx" ON "cycle_assignments" USING btree ("evaluator_id","is_completed");--> statement-breakpoint
CREATE INDEX "cycle_assignments_evaluatee_id_idx" ON "cycle_assignments" USING btree ("evaluatee_id");--> statement-breakpoint
CREATE INDEX "cycle_assignments_evaluator_role_category_id_idx" ON "cycle_assignments" USING btree ("evaluator_role_category_id");--> statement-breakpoint
CREATE INDEX "cycle_assignments_template_id_idx" ON "cycle_assignments" USING btree ("template_id");--> statement-breakpoint
CREATE INDEX "cycle_assignments_snapshot_template_id_idx" ON "cycle_assignments" USING btree ("snapshot_template_id");--> statement-breakpoint

-- ----------------------------------------------------------------------
-- Manual additions: functions, triggers, RLS, GRANTs, COMMENT ON
-- ----------------------------------------------------------------------

-- ===== Functions =====

-- BEFORE INSERT OR UPDATE on cycle_assignments. Validates 4
-- invariants; INVARIANT 4 (status gate) bypassed when called via
-- trigger chain (pg_trigger_depth() > 1) so the snapshot trigger
-- can populate snapshot_template_id and insert self rows even
-- though the cycle is now 'active'.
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
            IF TG_OP = 'INSERT' THEN
                RAISE EXCEPTION
                    'Cannot insert assignments after cycle is %', v_cycle_status;
            ELSE
                RAISE EXCEPTION
                    'Admin cannot modify assignments after cycle is %', v_cycle_status;
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;
--> statement-breakpoint

-- BEFORE UPDATE on cycle_assignments. Member-specific guard:
-- members can only flip is_completed false → true on their OWN
-- row, and may not change other columns. The validate trigger
-- already ran (INVARIANTS 1-3 + the member-passes-INVARIANT-4
-- branch); this trigger adds the column / direction / ownership
-- restrictions.
CREATE OR REPLACE FUNCTION protect_cycle_assignments_member_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF current_setting('app.current_user_role', true) IS DISTINCT FROM 'member' THEN
        RETURN NEW;
    END IF;

    -- Bypass for system-driven flow (snapshot trigger). Members
    -- never reach this case in practice (the snapshot trigger
    -- runs in admin/super_admin sessions), but the symmetry with
    -- validate_cycle_assignment keeps the policy uniform.
    IF pg_trigger_depth() > 1 THEN
        RETURN NEW;
    END IF;

    -- Members may modify ONLY is_completed (and completed_at /
    -- updated_at as side-effects of the other triggers). Any
    -- change to the structural columns is rejected loud.
    IF OLD.cycle_id IS DISTINCT FROM NEW.cycle_id
        OR OLD.evaluator_id IS DISTINCT FROM NEW.evaluator_id
        OR OLD.evaluatee_id IS DISTINCT FROM NEW.evaluatee_id
        OR OLD.evaluator_role_category_id IS DISTINCT FROM NEW.evaluator_role_category_id
        OR OLD.template_id IS DISTINCT FROM NEW.template_id
        OR OLD.snapshot_template_id IS DISTINCT FROM NEW.snapshot_template_id THEN
        RAISE EXCEPTION
            'Members can only mark assignment as completed (no structural column changes)';
    END IF;

    -- No "uncomplete" — completion is monotonic for members.
    -- Admin/super_admin in draft can correct via a different path
    -- if needed (but admin is blocked post-draft anyway).
    IF OLD.is_completed = true AND NEW.is_completed = false THEN
        RAISE EXCEPTION
            'Members cannot uncomplete an assignment (is_completed is monotonic)';
    END IF;

    -- Members may only modify rows they own. Cross-evaluator
    -- modifications are rejected (the RLS policy also filters,
    -- but trigger raises loud so a bug doesn't become a silent
    -- zero-rows update).
    IF NEW.evaluator_id::text IS DISTINCT FROM
       current_setting('app.current_user_id', true) THEN
        RAISE EXCEPTION
            'Members can only modify own assignments (evaluator_id mismatch)';
    END IF;

    RETURN NEW;
END;
$$;
--> statement-breakpoint

-- BEFORE UPDATE OF is_completed. Auto-fills completed_at when the
-- row transitions false → true. Mirrors the M0015 cycles
-- transition-timestamp pattern (BEFORE UPDATE OF status →
-- modifies NEW.activated_at / NEW.closed_at directly, no recursive
-- UPDATE).
CREATE OR REPLACE FUNCTION set_cycle_assignment_completed_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF OLD.is_completed = false AND NEW.is_completed = true
        AND NEW.completed_at IS NULL THEN
        NEW.completed_at := now();
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint

-- BEFORE DELETE on cycle_assignments. Members are FOR ALL on their
-- own rows per the RLS policy (the SELECT/UPDATE half of FOR ALL
-- is what the policy is really about), so DELETE would otherwise
-- succeed once the policy admits the row. This trigger is the
-- structural reject. Admin / super_admin pass through.
CREATE OR REPLACE FUNCTION reject_member_delete_assignment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF current_setting('app.current_user_role', true) = 'member' THEN
        RAISE EXCEPTION
            'Members cannot delete assignments';
    END IF;
    RETURN OLD;
END;
$$;
--> statement-breakpoint

-- Self-assignment populator. Called from trigger_create_cycle_snapshot
-- after the snapshot is created. Idempotent (ON CONFLICT DO NOTHING).
-- Returns the number of rows actually inserted.
--
-- LEFT JOIN with cycle_snapshot_templates derives snapshot_template_id
-- directly — order-independent, doesn't depend on the snapshot_template_id
-- of existing assignments having been UPDATEd first. If the snapshot
-- somehow doesn't exist for this template, snapshot_template_id falls
-- through as NULL; the validate_cycle_assignment trigger's INVARIANT 2
-- allows NULL.
CREATE OR REPLACE FUNCTION populate_cycle_self_assignments(p_cycle_id uuid)
RETURNS int
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_company_id uuid;
    v_has_self boolean;
    v_self_category_id uuid;
    v_inserted_count int;
BEGIN
    SELECT company_id, has_self_assessment
        INTO v_company_id, v_has_self
    FROM cycles WHERE id = p_cycle_id;

    IF v_company_id IS NULL THEN
        RAISE EXCEPTION 'Cycle % not found', p_cycle_id;
    END IF;

    IF NOT v_has_self THEN
        -- Cycle explicitly opted out. No-op. The validate trigger
        -- will reject any later manual self-pair INSERT for this
        -- cycle (INVARIANT 3 path).
        RETURN 0;
    END IF;

    -- The 'self' category is seeded for every company by M0014's
    -- companies_seed_evaluator_role_categories trigger. Its absence
    -- here is a hard error — something went wrong with that seed.
    SELECT id INTO v_self_category_id
    FROM evaluator_role_categories
    WHERE company_id = v_company_id
        AND slug = 'self'
        AND is_system = true;

    IF v_self_category_id IS NULL THEN
        RAISE EXCEPTION
            'Self category not found for company % — seed_default_evaluator_role_categories may have failed',
            v_company_id;
    END IF;

    WITH evaluatees AS (
        SELECT DISTINCT evaluatee_id, template_id
        FROM cycle_assignments
        WHERE cycle_id = p_cycle_id
            AND evaluatee_id IS DISTINCT FROM evaluator_id
    )
    INSERT INTO cycle_assignments (
        cycle_id, evaluator_id, evaluatee_id,
        evaluator_role_category_id, template_id, snapshot_template_id,
        is_completed
    )
    SELECT
        p_cycle_id,
        e.evaluatee_id,
        e.evaluatee_id,
        v_self_category_id,
        e.template_id,
        cst.id, -- derived via LEFT JOIN; NULL if snapshot missing.
        false
    FROM evaluatees e
    LEFT JOIN cycle_snapshot_templates cst
        ON cst.cycle_id = p_cycle_id
        AND cst.original_template_id = e.template_id
    ON CONFLICT ON CONSTRAINT cycle_assignments_cycle_evaluator_evaluatee_unique
        DO NOTHING;

    GET DIAGNOSTICS v_inserted_count = ROW_COUNT;
    RETURN v_inserted_count;
END;
$$;
--> statement-breakpoint

-- REPLACEs M0015's trigger_create_cycle_snapshot. The original body
-- only created the snapshot; the extended body additionally:
--   (a) UPDATEs cycle_assignments to set snapshot_template_id for
--       admin-created rows (the assignments existed in draft with
--       snapshot_template_id NULL; activation makes the snapshot
--       available, so we attach it now).
--   (b) PERFORMs populate_cycle_self_assignments to insert self rows
--       (if the cycle's has_self_assessment is true).
--
-- Both (a) and (b) hit the validate trigger on cycle_assignments,
-- which sees pg_trigger_depth() = 2 and bypasses the status gate
-- (cycle is now 'active'). INVARIANTS 1-3 still apply.
CREATE OR REPLACE FUNCTION trigger_create_cycle_snapshot()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF OLD.status = 'draft' AND NEW.status = 'active' THEN
        -- 1) Create the snapshot tables.
        PERFORM create_cycle_snapshot(NEW.id);

        -- 2) Attach the snapshot to existing assignments. Admin
        -- created these in draft with snapshot_template_id NULL;
        -- now that the snapshot exists, point at it.
        UPDATE cycle_assignments ca
        SET snapshot_template_id = (
            SELECT cst.id
            FROM cycle_snapshot_templates cst
            WHERE cst.cycle_id = ca.cycle_id
                AND cst.original_template_id = ca.template_id
        )
        WHERE ca.cycle_id = NEW.id
            AND ca.snapshot_template_id IS NULL;

        -- 3) Populate self rows (if has_self_assessment=true). The
        -- function derives snapshot_template_id via its own JOIN;
        -- it does not depend on step 2.
        PERFORM populate_cycle_self_assignments(NEW.id);
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint

-- ===== Triggers on cycle_assignments =====

-- Numeric prefix forces deterministic order for the BEFORE UPDATE
-- chain (same approach as M0015 cycles triggers).
CREATE TRIGGER trg_cycle_assignments_01_validate_invariants
BEFORE INSERT OR UPDATE ON "cycle_assignments"
FOR EACH ROW
EXECUTE FUNCTION validate_cycle_assignment();
--> statement-breakpoint

CREATE TRIGGER trg_cycle_assignments_02_protect_member_columns
BEFORE UPDATE ON "cycle_assignments"
FOR EACH ROW
EXECUTE FUNCTION protect_cycle_assignments_member_columns();
--> statement-breakpoint

CREATE TRIGGER trg_cycle_assignments_03_set_completed_at
BEFORE UPDATE OF is_completed ON "cycle_assignments"
FOR EACH ROW
WHEN (OLD.is_completed IS DISTINCT FROM NEW.is_completed)
EXECUTE FUNCTION set_cycle_assignment_completed_at();
--> statement-breakpoint

CREATE TRIGGER trg_cycle_assignments_04_set_updated_at
BEFORE UPDATE ON "cycle_assignments"
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

-- BEFORE DELETE — no numeric prefix (only one trigger in this class).
CREATE TRIGGER trg_cycle_assignments_reject_member_delete
BEFORE DELETE ON "cycle_assignments"
FOR EACH ROW
EXECUTE FUNCTION reject_member_delete_assignment();
--> statement-breakpoint

-- ===== RLS: cycle_assignments =====

ALTER TABLE "cycle_assignments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "cycle_assignments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY "cycle_assignments_super_admin_all" ON "cycle_assignments"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

-- Admin: company scope via cycle_id → cycles.company_id. Same
-- shape as the snapshot tables in M0015 (RLS recursiva).
CREATE POLICY "cycle_assignments_admin_company_scope" ON "cycle_assignments"
FOR ALL
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = cycle_assignments.cycle_id
            AND cycles.company_id::text = current_setting('app.current_company_id', true)
    )
)
WITH CHECK (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = cycle_assignments.cycle_id
            AND cycles.company_id::text = current_setting('app.current_company_id', true)
    )
);
--> statement-breakpoint

-- Member: only own rows (evaluator_id = current_user_id). FOR ALL
-- because members read AND update is_completed; the column/direction
-- restrictions live in the protect / reject triggers, not the
-- policy.
CREATE POLICY "cycle_assignments_member_own" ON "cycle_assignments"
FOR ALL
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND evaluator_id::text = current_setting('app.current_user_id', true)
)
WITH CHECK (
    current_setting('app.current_user_role', true) = 'member'
    AND evaluator_id::text = current_setting('app.current_user_id', true)
);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON "cycle_assignments" TO sonar_app;
--> statement-breakpoint

-- ===== GRANTs on functions =====

-- populate_cycle_self_assignments is called by the snapshot trigger
-- AND by admin "Activate cycle" paths in the future (Sprint 2+ may
-- offer a re-populate button if has_self_assessment is toggled on
-- after activation — currently this is not exposed, but the GRANT
-- removes a future migration step).
GRANT EXECUTE ON FUNCTION populate_cycle_self_assignments(uuid) TO sonar_app;
--> statement-breakpoint

-- Other functions (validate, protect, set_completed_at,
-- reject_member_delete) are only invoked via trigger context. No
-- GRANT needed — trigger functions are not callable directly from
-- application code because they return TRIGGER.

-- ----------------------------------------------------------------------
-- COMMENT ON
-- ----------------------------------------------------------------------

COMMENT ON COLUMN "cycles"."has_self_assessment" IS
    'Cycle-level toggle for whether self-assessment assignments are auto-generated at activation (M0016). When true (default), trigger_create_cycle_snapshot calls populate_cycle_self_assignments to insert one self-pair per evaluatee. When false, any manual self-pair INSERT is rejected by validate_cycle_assignment.';
--> statement-breakpoint

COMMENT ON TABLE "cycle_assignments" IS
    'Sonar — one row per (cycle, evaluator, evaluatee) triple. UNIQUE on (cycle_id, evaluator_id, evaluatee_id): single role per pair per cycle. Admin write-locked after status=active (validate trigger). Member can flip is_completed on own rows (protect trigger). snapshot_template_id is NULL in draft, populated by trigger_create_cycle_snapshot at activation. See M0015 SQL header + PRODUCT.md §X.5.';
--> statement-breakpoint

COMMENT ON COLUMN "cycle_assignments"."evaluator_role_category_id" IS
    'The respondent''s role on THIS assignment. slug=''self'' requires evaluator_id = evaluatee_id (validated by trigger).';
--> statement-breakpoint

COMMENT ON COLUMN "cycle_assignments"."snapshot_template_id" IS
    'Pointer into cycle_snapshot_templates (immutable). NULL while cycle is draft (no snapshot yet). Populated automatically at draft → active by trigger_create_cycle_snapshot. ON DELETE SET NULL — super_admin cycle cleanup doesn''t break the assignment.';
--> statement-breakpoint

COMMENT ON FUNCTION validate_cycle_assignment() IS
    'BEFORE INSERT/UPDATE trigger on cycle_assignments. Validates 4 invariants: (1) company consistency across cycle/evaluator/evaluatee/template/role_category; (2) snapshot_template_id (if set) belongs to same cycle AND its original_template_id matches NEW.template_id; (3) evaluator_id = evaluatee_id ⇔ role.slug=''self'' AND cycle.has_self_assessment; (4) status gate: admin can only mutate in draft (bypassed via pg_trigger_depth() > 1 for snapshot trigger).';
--> statement-breakpoint

COMMENT ON FUNCTION protect_cycle_assignments_member_columns() IS
    'BEFORE UPDATE trigger on cycle_assignments. For member callers: rejects column changes outside is_completed/completed_at, rejects uncompleting, rejects modifying rows owned by another evaluator. Admin/super_admin pass through.';
--> statement-breakpoint

COMMENT ON FUNCTION set_cycle_assignment_completed_at() IS
    'BEFORE UPDATE OF is_completed trigger function. Modifies NEW.completed_at = now() on false → true transition. Direct NEW modification, no recursive UPDATE.';
--> statement-breakpoint

COMMENT ON FUNCTION reject_member_delete_assignment() IS
    'BEFORE DELETE trigger function on cycle_assignments. Members are rejected loud; admin/super_admin pass through.';
--> statement-breakpoint

COMMENT ON FUNCTION populate_cycle_self_assignments(uuid) IS
    'Inserts one self-pair (evaluator_id=evaluatee_id, slug=self) per evaluatee found in existing assignments, provided cycle.has_self_assessment=true. Idempotent via ON CONFLICT. snapshot_template_id derived via LEFT JOIN on cycle_snapshot_templates — order-independent. Called by trigger_create_cycle_snapshot (M0015 REPLACE in M0016). Returns count of rows inserted.';
