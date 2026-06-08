-- Sonar — M0026: per-cycle answer scale (cycles.scale_id + frozen labels).
--
-- Wires the M0025 scales catalog to cycles. `scale_id` is the admin's
-- DRAFT-time selection (live FK into scales, ON DELETE RESTRICT). At
-- activation the BEFORE-UPDATE trigger freeze_cycle_scale_on_activate copies
-- the chosen scale's name + 5 labels into the frozen columns scale_name /
-- scale_labels — so editing/archiving the catalog scale never retro-changes a
-- running or closed cycle (same freeze rationale as cycle_snapshot_*).
--
-- Why freeze in a BEFORE trigger and NOT in create_cycle_snapshot (AFTER):
-- the CHECK cycles_scale_frozen_when_active is evaluated when the row flips to
-- 'active', BEFORE AFTER-triggers run. If the freeze happened in the AFTER
-- snapshot function, scale_name would still be NULL at CHECK time and
-- activation would abort. A BEFORE trigger sets NEW.scale_* in time. The
-- trigger also requires scales.company_id = cycles.company_id, so the
-- super_admin cron can never freeze another tenant's scale onto a cycle.
--
-- The freeze runs as the activating caller (admin or the super_admin cron),
-- SECURITY INVOKER: the scales SELECT is admitted by scales_admin_company_scope
-- (own company) or scales_super_admin_all. "4 doors" SECURITY DEFINER count is
-- unchanged — freeze_cycle_scale_on_activate is INVOKER.
--
-- Backfill: every existing cycle is pointed at its company's system
-- "Concordância" scale (which reproduces the prior hardcoded LIKERT_LABELS,
-- so historical cycles keep the exact labels they were answered on);
-- non-draft cycles also get their labels frozen, since they will never run
-- the activation trigger again and the CHECK requires it.

ALTER TABLE "cycles" ADD COLUMN "scale_id" uuid;--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "scale_name" text;--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "scale_labels" text[];--> statement-breakpoint
ALTER TABLE "cycles" ADD CONSTRAINT "cycles_scale_id_scales_id_fk" FOREIGN KEY ("scale_id") REFERENCES "public"."scales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint

-- ===== Backfill (before the CHECK, so existing non-draft cycles are valid) =====
-- Runs as neondb_owner (BYPASSRLS); super_admin context set for consistency
-- with prior backfills (M0013/M0024/M0025), zero cost.
DO $$
BEGIN
    PERFORM set_config('app.current_user_role', 'super_admin', true);

    -- Point every scale-less cycle at its company's system "Concordância".
    -- M0025 guarantees every company has it; if one somehow lacks it a
    -- non-draft cycle would fail the CHECK below — surfacing the inconsistency
    -- loudly, which is the desired behavior.
    UPDATE cycles c
    SET scale_id = s.id
    FROM scales s
    WHERE s.company_id = c.company_id
      AND s.name = 'Concordância'
      AND s.is_system = true
      AND c.scale_id IS NULL;

    -- Already-active/closed cycles: freeze the labels now (they never run the
    -- activation trigger again).
    UPDATE cycles c
    SET scale_name = s.name, scale_labels = s.labels
    FROM scales s
    WHERE s.id = c.scale_id
      AND c.status <> 'draft'
      AND c.scale_name IS NULL;
END;
$$;
--> statement-breakpoint

-- ===== Structural freeze guarantee =====
-- A non-draft cycle MUST carry valid frozen labels. Uses scale_labels_valid
-- (M0025): for draft, the OR short-circuits (scale_labels is NULL); for
-- active/closed, scale_name must be set AND scale_labels must be a 5-element
-- non-empty array (scale_labels_valid(NULL) is false, so a missing freeze
-- fails the CHECK). Mirrors cycles_activated_at_consistent.
ALTER TABLE "cycles"
    ADD CONSTRAINT "cycles_scale_frozen_when_active"
    CHECK (
        status = 'draft'
        OR (scale_name IS NOT NULL AND scale_labels_valid(scale_labels))
    );
--> statement-breakpoint

-- ===== Freeze trigger (BEFORE UPDATE OF status) =====
CREATE OR REPLACE FUNCTION freeze_cycle_scale_on_activate()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_name text;
    v_labels text[];
BEGIN
    -- Only the draft → active edge freezes. active → closed must not touch
    -- the already-frozen columns.
    IF OLD.status = 'draft' AND NEW.status = 'active' THEN
        IF NEW.scale_id IS NULL THEN
            RAISE EXCEPTION
                'Cannot activate cycle %: no answer scale selected (scale_id is null).',
                NEW.id;
        END IF;
        -- company_id match closes the cross-tenant hole: even the super_admin
        -- cron cannot freeze another company's scale onto this cycle.
        SELECT name, labels INTO v_name, v_labels
        FROM scales
        WHERE id = NEW.scale_id AND company_id = NEW.company_id;
        IF v_name IS NULL THEN
            RAISE EXCEPTION
                'Cannot activate cycle %: scale % not found in company %.',
                NEW.id, NEW.scale_id, NEW.company_id;
        END IF;
        NEW.scale_name := v_name;
        NEW.scale_labels := v_labels;
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint

-- Fires alongside the other BEFORE UPDATE OF status triggers (01 validate,
-- 02 timestamps, 03 updated_at). Name sorts after 02 and before 03 — order
-- is immaterial here (it writes only scale_*), but 01's validation still runs
-- first and aborts invalid transitions before this fires.
CREATE TRIGGER trg_cycles_02b_freeze_scale
BEFORE UPDATE OF status ON "cycles"
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION freeze_cycle_scale_on_activate();
--> statement-breakpoint

-- ===== Persistent COMMENT ON for new objects =====

COMMENT ON COLUMN "cycles"."scale_id" IS
    'Admin draft-time selection: live FK into the per-company scales catalog (M0025), ON DELETE RESTRICT. Required at activation — freeze_cycle_scale_on_activate raises if NULL. Frozen into scale_name/scale_labels at draft → active.';
--> statement-breakpoint

COMMENT ON COLUMN "cycles"."scale_name" IS
    'Frozen copy of the chosen scale name, set at activation by freeze_cycle_scale_on_activate. NULL while draft, NOT NULL once active/closed (CHECK cycles_scale_frozen_when_active). The response screen + reports read this, never the live scales catalog — editing/archiving the scale never retro-changes the cycle.';
--> statement-breakpoint

COMMENT ON COLUMN "cycles"."scale_labels" IS
    'Frozen copy of the chosen scale labels (5 ordered, index 0 → score 1 … index 4 → score 5), set at activation. NULL while draft; a valid 5-element array once active/closed (CHECK cycles_scale_frozen_when_active via scale_labels_valid).';
--> statement-breakpoint

COMMENT ON FUNCTION freeze_cycle_scale_on_activate() IS
    'BEFORE UPDATE OF status trigger (M0026): on draft → active, copies the selected scale name + labels into NEW.scale_name/scale_labels. Requires scale_id non-null and the scale to belong to the cycle company (cross-tenant guard). SECURITY INVOKER — reads scales under the activating caller context. Runs in BEFORE (not the AFTER create_cycle_snapshot) so the row satisfies CHECK cycles_scale_frozen_when_active at constraint-check time.';
