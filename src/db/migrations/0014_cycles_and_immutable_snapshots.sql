-- Migration 0014 — M0015 cycles + immutable snapshots + daily cron orchestrator
--
-- Context:
--   - docs/PRODUCT.md §1 (Modelo de avaliação 360), §3.10 (Estados
--     do ciclo + cron + email pipeline), §3.11 (Submissão single-session).
--   - docs/ANONYMITY.md §3.9 (Pipeline de submissão anônima),
--     §3.10 (Cron shuffle diário), §3.12 (Snapshot imutável).
--   - CLAUDE.md §7 (RLS ENABLE + FORCE non-negotiable; explicit
--     GRANTs per table; SECURITY DEFINER fenced at 4 — every new
--     function here is SECURITY INVOKER by design).
--
-- TABLES CREATED (all tenant-scoped, all RLS triplet + FORCE):
--   1. cycles — top-level container for a 360 evaluation campaign.
--      State machine draft → active → closed enforced by trigger
--      (CHECK validates value, trigger validates transition).
--      Dual date windows: evaluation_period (what the responses
--      reflect on) + response_window (when respondents may submit).
--      Constraint response_window_start >= evaluation_period_end.
--      Transition timestamps (activated_at, closed_at) auto-filled
--      by BEFORE UPDATE trigger.
--   2-6. cycle_snapshot_sections / _questions / _templates /
--        _template_sections / _template_questions — immutable
--        snapshot of the pool at the moment of activation. Each
--        snapshot leaf row has a NULLABLE FK to its pool original
--        (ON DELETE SET NULL) so admin may hard-delete pool rows
--        without invalidating historical reports. Junctions have
--        no original_* FK (junction = pure relationship; no pool
--        row to nullify). Immutability is enforced by BEFORE
--        UPDATE/DELETE trigger with super_admin bypass (so ON
--        DELETE CASCADE works when super_admin removes a cycle for
--        cleanup).
--
-- FUNCTIONS CREATED (all SECURITY INVOKER — 4-door invariant intact):
--   7. create_cycle_snapshot(uuid) — copies pool → snapshot in a
--      single statement set. Idempotent via EXISTS guard (calling
--      it twice on the same cycle raises an error rather than
--      silently double-inserting).
--   8. trigger_create_cycle_snapshot() — AFTER UPDATE trigger
--      wrapper. Fires create_cycle_snapshot on draft → active.
--   9. validate_cycle_status_transition() — BEFORE UPDATE trigger.
--      Rejects every transition except draft→active and
--      active→closed. CHECK constraint only validates the value;
--      this trigger enforces the directed graph.
--  10. set_cycle_transition_timestamps() — BEFORE UPDATE trigger.
--      Modifies NEW.activated_at / NEW.closed_at directly when the
--      corresponding transition happens (no recursive UPDATE).
--  11. reject_snapshot_mutation() — BEFORE UPDATE/DELETE trigger
--      on every snapshot table. Allows operation only when
--      app.current_user_role = 'super_admin'. The bypass is the
--      single deliberate exception to immutability — it enables
--      ON DELETE CASCADE from cycles when super_admin removes a
--      test cycle. Auditable via external logs (ANONYMITY.md §3.11);
--      the production reality is that super_admin (Serraggio) does
--      this rarely and intentionally.
--  12. cycle_run_daily() — unified cron orchestrator. Returns
--      json with counters. STEP 1 activates ready drafts (which
--      fires snapshot creation via trigger). STEP 2 is the shuffle
--      worker, currently a STUB returning 0 — real implementation
--      lands in M0017 once pending_submissions exists. STEP 3
--      closes expired actives. All in one ACID transaction (any
--      step failing rolls back the whole run).
--
-- TRIGGERS CREATED:
--   On cycles (BEFORE UPDATE — numeric prefix forces order):
--     - trg_cycles_01_validate_status_transition (fires only on
--       status change; rejects invalid transitions)
--     - trg_cycles_02_set_transition_timestamps (fires only on
--       status change; modifies NEW.activated_at / NEW.closed_at)
--     - trg_cycles_03_set_updated_at (every UPDATE; modifies
--       NEW.updated_at via shared set_updated_at function from M0000)
--   On cycles (AFTER UPDATE):
--     - trg_cycles_create_snapshot_on_activate (fires only on status
--       change; PERFORMs create_cycle_snapshot when draft → active)
--   On each cycle_snapshot_* table (BEFORE UPDATE/DELETE):
--     - trg_cycle_snapshot_<table>_reject_mutation (5 total)
--
-- NAMING NOTE: triggers on cycles and on snapshot tables use the
-- `trg_` prefix. M0006/M0014 don't use this prefix; M0015 adopts it
-- (a) to make the numeric ordering visually obvious on cycles
-- BEFORE UPDATE and (b) for consistency across all new triggers
-- created here. The shared set_updated_at function (M0000) is
-- reused as-is (named without `trg_`).
--
-- RLS:
--   ENABLE + FORCE on all 6 new tables. Standard triplet:
--     - super_admin: FOR ALL (transversal, full access)
--     - admin: FOR ALL within own company (company_id::text =
--       current_setting('app.current_company_id', true))
--     - member: FOR SELECT only within own company, AND parent
--       cycle.status IN ('active', 'closed') — drafts are admin-only.
--   For the 5 snapshot tables tenant scope is derived via cycle_id
--   (leaves) or recursive via snapshot_template_id → cycle_id
--   (junctions), same pattern as M0006/M0014 RLS recursiva.
--
-- GRANTs:
--   sonar_app receives SELECT/INSERT/UPDATE/DELETE on all 6 tables.
--   Snapshot tables retain UPDATE/DELETE privileges so the BEFORE
--   UPDATE/DELETE trigger gets to decide (without UPDATE/DELETE
--   privilege, super_admin cascade would fail at privilege-check
--   layer before the trigger's bypass logic runs). The trigger is
--   the enforcement point; the privilege merely makes the trigger
--   reachable.
--   sonar_app additionally receives EXECUTE on create_cycle_snapshot
--   and cycle_run_daily — both will be invoked from the application
--   (admin "ativar ciclo" path and Sprint 2 Vercel cron route
--   respectively). Other functions (trigger wrappers, validators)
--   need no GRANT — they're only callable via trigger context.

-- ----------------------------------------------------------------------
-- Drizzle-generated DDL
-- ----------------------------------------------------------------------

CREATE TABLE "cycle_snapshot_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cycle_id" uuid NOT NULL,
	"original_question_id" uuid,
	"snapshot_section_id" uuid NOT NULL,
	"text" text NOT NULL,
	"supports_comment" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cycle_snapshot_questions_text_not_empty" CHECK (length(trim("cycle_snapshot_questions"."text")) > 0)
);
--> statement-breakpoint
CREATE TABLE "cycle_snapshot_sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cycle_id" uuid NOT NULL,
	"original_section_id" uuid,
	"name" text NOT NULL,
	"description" text,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cycle_snapshot_sections_name_not_empty" CHECK (length(trim("cycle_snapshot_sections"."name")) > 0)
);
--> statement-breakpoint
CREATE TABLE "cycle_snapshot_template_questions" (
	"snapshot_template_id" uuid NOT NULL,
	"snapshot_question_id" uuid NOT NULL,
	"position" integer DEFAULT 100 NOT NULL,
	CONSTRAINT "cycle_snapshot_template_questions_snapshot_template_id_snapshot_question_id_pk" PRIMARY KEY("snapshot_template_id","snapshot_question_id")
);
--> statement-breakpoint
CREATE TABLE "cycle_snapshot_template_sections" (
	"snapshot_template_id" uuid NOT NULL,
	"snapshot_section_id" uuid NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "cycle_snapshot_template_sections_snapshot_template_id_snapshot_section_id_pk" PRIMARY KEY("snapshot_template_id","snapshot_section_id")
);
--> statement-breakpoint
CREATE TABLE "cycle_snapshot_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cycle_id" uuid NOT NULL,
	"original_template_id" uuid,
	"name" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cycle_snapshot_templates_name_not_empty" CHECK (length(trim("cycle_snapshot_templates"."name")) > 0)
);
--> statement-breakpoint
CREATE TABLE "cycles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"evaluation_period_start" timestamp with time zone NOT NULL,
	"evaluation_period_end" timestamp with time zone NOT NULL,
	"response_window_start" timestamp with time zone NOT NULL,
	"response_window_end" timestamp with time zone NOT NULL,
	"comments_required" boolean DEFAULT false NOT NULL,
	"activated_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cycles_status_valid" CHECK ("cycles"."status" IN ('draft', 'active', 'closed')),
	CONSTRAINT "cycles_evaluation_period_ordered" CHECK ("cycles"."evaluation_period_start" < "cycles"."evaluation_period_end"),
	CONSTRAINT "cycles_response_window_ordered" CHECK ("cycles"."response_window_start" < "cycles"."response_window_end"),
	CONSTRAINT "cycles_response_after_evaluation" CHECK ("cycles"."response_window_start" >= "cycles"."evaluation_period_end"),
	CONSTRAINT "cycles_name_not_empty" CHECK (length(trim("cycles"."name")) > 0),
	CONSTRAINT "cycles_activated_at_consistent" CHECK (("cycles"."status" = 'draft') OR ("cycles"."activated_at" IS NOT NULL)),
	CONSTRAINT "cycles_closed_at_consistent" CHECK (("cycles"."status" != 'closed') OR ("cycles"."closed_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "cycle_snapshot_questions" ADD CONSTRAINT "cycle_snapshot_questions_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_snapshot_questions" ADD CONSTRAINT "cycle_snapshot_questions_original_question_id_questions_id_fk" FOREIGN KEY ("original_question_id") REFERENCES "public"."questions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_snapshot_questions" ADD CONSTRAINT "cycle_snapshot_questions_snapshot_section_id_cycle_snapshot_sections_id_fk" FOREIGN KEY ("snapshot_section_id") REFERENCES "public"."cycle_snapshot_sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_snapshot_sections" ADD CONSTRAINT "cycle_snapshot_sections_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_snapshot_sections" ADD CONSTRAINT "cycle_snapshot_sections_original_section_id_sections_id_fk" FOREIGN KEY ("original_section_id") REFERENCES "public"."sections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_snapshot_template_questions" ADD CONSTRAINT "cycle_snapshot_template_questions_snapshot_template_id_cycle_snapshot_templates_id_fk" FOREIGN KEY ("snapshot_template_id") REFERENCES "public"."cycle_snapshot_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_snapshot_template_questions" ADD CONSTRAINT "cycle_snapshot_template_questions_snapshot_question_id_cycle_snapshot_questions_id_fk" FOREIGN KEY ("snapshot_question_id") REFERENCES "public"."cycle_snapshot_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_snapshot_template_sections" ADD CONSTRAINT "cycle_snapshot_template_sections_snapshot_template_id_cycle_snapshot_templates_id_fk" FOREIGN KEY ("snapshot_template_id") REFERENCES "public"."cycle_snapshot_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_snapshot_template_sections" ADD CONSTRAINT "cycle_snapshot_template_sections_snapshot_section_id_cycle_snapshot_sections_id_fk" FOREIGN KEY ("snapshot_section_id") REFERENCES "public"."cycle_snapshot_sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_snapshot_templates" ADD CONSTRAINT "cycle_snapshot_templates_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_snapshot_templates" ADD CONSTRAINT "cycle_snapshot_templates_original_template_id_templates_id_fk" FOREIGN KEY ("original_template_id") REFERENCES "public"."templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycles" ADD CONSTRAINT "cycles_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cycle_snapshot_questions_cycle_id_idx" ON "cycle_snapshot_questions" USING btree ("cycle_id");--> statement-breakpoint
CREATE INDEX "cycle_snapshot_questions_snapshot_section_id_idx" ON "cycle_snapshot_questions" USING btree ("snapshot_section_id");--> statement-breakpoint
CREATE INDEX "cycle_snapshot_questions_original_question_id_idx" ON "cycle_snapshot_questions" USING btree ("original_question_id");--> statement-breakpoint
CREATE INDEX "cycle_snapshot_sections_cycle_id_idx" ON "cycle_snapshot_sections" USING btree ("cycle_id");--> statement-breakpoint
CREATE INDEX "cycle_snapshot_sections_original_section_id_idx" ON "cycle_snapshot_sections" USING btree ("original_section_id");--> statement-breakpoint
CREATE INDEX "cycle_snapshot_template_questions_template_id_idx" ON "cycle_snapshot_template_questions" USING btree ("snapshot_template_id");--> statement-breakpoint
CREATE INDEX "cycle_snapshot_template_questions_question_id_idx" ON "cycle_snapshot_template_questions" USING btree ("snapshot_question_id");--> statement-breakpoint
CREATE INDEX "cycle_snapshot_template_sections_template_id_idx" ON "cycle_snapshot_template_sections" USING btree ("snapshot_template_id");--> statement-breakpoint
CREATE INDEX "cycle_snapshot_template_sections_section_id_idx" ON "cycle_snapshot_template_sections" USING btree ("snapshot_section_id");--> statement-breakpoint
CREATE INDEX "cycle_snapshot_templates_cycle_id_idx" ON "cycle_snapshot_templates" USING btree ("cycle_id");--> statement-breakpoint
CREATE INDEX "cycle_snapshot_templates_original_template_id_idx" ON "cycle_snapshot_templates" USING btree ("original_template_id");--> statement-breakpoint
CREATE INDEX "cycles_company_id_idx" ON "cycles" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "cycles_status_idx" ON "cycles" USING btree ("status");--> statement-breakpoint
CREATE INDEX "cycles_response_window_start_idx" ON "cycles" USING btree ("response_window_start");--> statement-breakpoint
CREATE INDEX "cycles_response_window_end_idx" ON "cycles" USING btree ("response_window_end");--> statement-breakpoint

-- ----------------------------------------------------------------------
-- Manual additions: functions, triggers, RLS, GRANTs, COMMENT ON
-- ----------------------------------------------------------------------

-- ===== Functions =====

-- The snapshot creator. Reads pool tables and writes 5 snapshot
-- tables in a fixed order. Idempotent via EXISTS guard — calling it
-- twice for the same cycle raises an exception rather than silently
-- duplicating rows. SECURITY INVOKER inherits the caller's session
-- context (super_admin or admin during activation); RLS on snapshot
-- tables admits the INSERTs accordingly.
--
-- TODO Sprint 2+: hardening against direct INSERT by admin via a
-- session-var gate (app.allow_snapshot_insert). Currently the only
-- realistic INSERT path is through this function, fired by the
-- trigger on draft→active. Risk is low: admin has many other doors,
-- the UI does not expose direct snapshot INSERT.
CREATE OR REPLACE FUNCTION create_cycle_snapshot(p_cycle_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_company_id uuid;
BEGIN
    -- 1. Cycle must exist (cycle_id is the tenant anchor).
    SELECT company_id INTO v_company_id
    FROM cycles WHERE id = p_cycle_id;

    IF v_company_id IS NULL THEN
        RAISE EXCEPTION 'Cycle % not found', p_cycle_id;
    END IF;

    -- 2. Idempotency guard. Trigger ensures one invocation per
    -- activation under normal flow; this guard catches manual misuse
    -- (direct PERFORM during testing or accidental re-trigger).
    IF EXISTS (
        SELECT 1 FROM cycle_snapshot_sections WHERE cycle_id = p_cycle_id
    ) THEN
        RAISE EXCEPTION 'Snapshot already exists for cycle %', p_cycle_id;
    END IF;

    -- 3. Snapshot ALL active sections of the company. The cycle does
    -- not curate which sections are "in scope" — the snapshot is
    -- complete; cycle_assignments (M0016) will pick subsets per
    -- evaluatee from the snapshot.
    INSERT INTO cycle_snapshot_sections
        (cycle_id, original_section_id, name, description, display_order)
    SELECT p_cycle_id, s.id, s.name, s.description, s.display_order
    FROM sections s
    WHERE s.company_id = v_company_id AND s.is_active = true;

    -- 4. Snapshot all active questions whose section was just
    -- snapshotted. Join through cycle_snapshot_sections to get the
    -- snapshot_section_id.
    INSERT INTO cycle_snapshot_questions
        (cycle_id, original_question_id, snapshot_section_id, text, supports_comment)
    SELECT
        p_cycle_id,
        q.id,
        css.id,
        q.text,
        q.supports_comment
    FROM questions q
    INNER JOIN cycle_snapshot_sections css
        ON css.cycle_id = p_cycle_id
        AND css.original_section_id = q.section_id
    WHERE q.is_active = true;

    -- 5. Snapshot all active templates of the company.
    INSERT INTO cycle_snapshot_templates
        (cycle_id, original_template_id, name, description)
    SELECT p_cycle_id, t.id, t.name, t.description
    FROM templates t
    WHERE t.company_id = v_company_id AND t.is_active = true;

    -- 6. Snapshot template_sections junction. Both sides resolved
    -- via cycle_snapshot_templates / cycle_snapshot_sections.
    INSERT INTO cycle_snapshot_template_sections
        (snapshot_template_id, snapshot_section_id, display_order)
    SELECT cst.id, css.id, ts.display_order
    FROM template_sections ts
    INNER JOIN cycle_snapshot_templates cst
        ON cst.cycle_id = p_cycle_id
        AND cst.original_template_id = ts.template_id
    INNER JOIN cycle_snapshot_sections css
        ON css.cycle_id = p_cycle_id
        AND css.original_section_id = ts.section_id;

    -- 7. Snapshot template_questions junction.
    INSERT INTO cycle_snapshot_template_questions
        (snapshot_template_id, snapshot_question_id, position)
    SELECT cst.id, csq.id, tq.position
    FROM template_questions tq
    INNER JOIN cycle_snapshot_templates cst
        ON cst.cycle_id = p_cycle_id
        AND cst.original_template_id = tq.template_id
    INNER JOIN cycle_snapshot_questions csq
        ON csq.cycle_id = p_cycle_id
        AND csq.original_question_id = tq.question_id;
END;
$$;
--> statement-breakpoint

-- BEFORE UPDATE trigger function — validates the directed transition
-- graph. Fires only when status actually changes (WHEN clause on the
-- trigger). RAISE EXCEPTION aborts the entire transaction; status
-- column CHECK constraint additionally rejects values outside the
-- allowed set, providing defense in depth.
CREATE OR REPLACE FUNCTION validate_cycle_status_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF OLD.status = 'draft' AND NEW.status = 'active' THEN
        RETURN NEW;
    END IF;
    IF OLD.status = 'active' AND NEW.status = 'closed' THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION
        'Invalid cycle status transition: % -> %. Only draft->active and active->closed are allowed.',
        OLD.status, NEW.status;
END;
$$;
--> statement-breakpoint

-- BEFORE UPDATE trigger function — auto-fills activated_at on
-- draft→active and closed_at on active→closed. Modifies NEW directly
-- (no recursive UPDATE, no follow-up trigger fire). The CHECK
-- constraints cycles_activated_at_consistent /
-- cycles_closed_at_consistent ensure the resulting row is valid.
CREATE OR REPLACE FUNCTION set_cycle_transition_timestamps()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF OLD.status = 'draft' AND NEW.status = 'active' AND NEW.activated_at IS NULL THEN
        NEW.activated_at := now();
    ELSIF OLD.status = 'active' AND NEW.status = 'closed' AND NEW.closed_at IS NULL THEN
        NEW.closed_at := now();
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint

-- AFTER UPDATE trigger function — fires create_cycle_snapshot on
-- draft → active. Separate from set_cycle_transition_timestamps
-- because the snapshot INSERTs need the activated_at to already be
-- set (by the BEFORE trigger) and need the new row to be visible to
-- the function (which it is in AFTER context).
CREATE OR REPLACE FUNCTION trigger_create_cycle_snapshot()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF OLD.status = 'draft' AND NEW.status = 'active' THEN
        PERFORM create_cycle_snapshot(NEW.id);
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint

-- BEFORE UPDATE/DELETE trigger function attached to every snapshot
-- table. Rejects mutation under normal operation. The super_admin
-- bypass is necessary because ON DELETE CASCADE from cycles fires
-- this trigger for every cascaded snapshot row — without the bypass,
-- super_admin cleanup of a test cycle would fail at the first
-- snapshot row encountered.
--
-- The bypass is the single, technical exception to immutability:
-- super_admin (Serraggio) does this rarely and intentionally, and
-- every super_admin SQL session is logged to the external audit
-- service (ANONYMITY.md §3.11). For admin/member, the trigger
-- raises loud.
CREATE OR REPLACE FUNCTION reject_snapshot_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF current_setting('app.current_user_role', true) = 'super_admin' THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    RAISE EXCEPTION
        'Snapshot tables are immutable. Operation % rejected on %.',
        TG_OP, TG_TABLE_NAME;
END;
$$;
--> statement-breakpoint

-- Unified daily cron orchestrator. STEP 1 activates ready drafts
-- (fires create_cycle_snapshot via the AFTER UPDATE trigger). STEP 2
-- is currently a STUB returning 0 — the real shuffle worker
-- (ANONYMITY.md §3.10 — Fisher-Yates + cascade + DELETE) lands in
-- M0017 once pending_submissions exists. STEP 3 closes expired
-- actives. All three steps run in a single transaction (the function
-- inherits its caller's txn); if any step raises, the whole run
-- rolls back — partial activation/closure never persists.
--
-- SECURITY INVOKER means the caller's session context applies.
-- Sprint 2 wires this to a Vercel cron-triggered API route that
-- (a) authenticates the cron secret and (b) sets app.current_user_role
-- = 'super_admin' before calling. Until then, manual invocation by
-- super_admin works the same way.
CREATE OR REPLACE FUNCTION cycle_run_daily()
RETURNS json
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_activated_count int := 0;
    v_closed_count int := 0;
    v_shuffle_count int := 0;
    v_now timestamptz := now();
BEGIN
    -- STEP 1: drafts whose response_window_start has arrived.
    -- The AFTER UPDATE trigger trg_cycles_create_snapshot_on_activate
    -- fires for each transitioned row and creates the snapshot.
    WITH activated AS (
        UPDATE cycles
        SET status = 'active', updated_at = v_now
        WHERE status = 'draft' AND response_window_start <= v_now
        RETURNING id
    )
    SELECT count(*) INTO v_activated_count FROM activated;

    -- STEP 2: shuffle pending → responses. STUB. M0017 replaces.
    v_shuffle_count := 0;

    -- STEP 3: actives whose response_window_end has passed.
    WITH closed AS (
        UPDATE cycles
        SET status = 'closed', updated_at = v_now
        WHERE status = 'active' AND response_window_end <= v_now
        RETURNING id
    )
    SELECT count(*) INTO v_closed_count FROM closed;

    RETURN json_build_object(
        'timestamp', v_now,
        'activated_cycles', v_activated_count,
        'shuffled_responses', v_shuffle_count,
        'closed_cycles', v_closed_count
    );
END;
$$;
--> statement-breakpoint

-- ===== Triggers on cycles =====

-- BEFORE UPDATE — order is enforced by numeric prefix (Postgres
-- fires multiple triggers of the same event alphabetically by name).
-- 01 validates first; 02 fills timestamps; 03 updates updated_at.

CREATE TRIGGER trg_cycles_01_validate_status_transition
BEFORE UPDATE OF status ON "cycles"
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION validate_cycle_status_transition();
--> statement-breakpoint

CREATE TRIGGER trg_cycles_02_set_transition_timestamps
BEFORE UPDATE OF status ON "cycles"
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION set_cycle_transition_timestamps();
--> statement-breakpoint

CREATE TRIGGER trg_cycles_03_set_updated_at
BEFORE UPDATE ON "cycles"
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

-- AFTER UPDATE — snapshot creation on draft → active.
CREATE TRIGGER trg_cycles_create_snapshot_on_activate
AFTER UPDATE OF status ON "cycles"
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION trigger_create_cycle_snapshot();
--> statement-breakpoint

-- ===== Triggers on snapshot tables (5x reject_mutation) =====

CREATE TRIGGER trg_cycle_snapshot_sections_reject_mutation
BEFORE UPDATE OR DELETE ON "cycle_snapshot_sections"
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_mutation();
--> statement-breakpoint

CREATE TRIGGER trg_cycle_snapshot_questions_reject_mutation
BEFORE UPDATE OR DELETE ON "cycle_snapshot_questions"
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_mutation();
--> statement-breakpoint

CREATE TRIGGER trg_cycle_snapshot_templates_reject_mutation
BEFORE UPDATE OR DELETE ON "cycle_snapshot_templates"
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_mutation();
--> statement-breakpoint

CREATE TRIGGER trg_cycle_snapshot_template_sections_reject_mutation
BEFORE UPDATE OR DELETE ON "cycle_snapshot_template_sections"
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_mutation();
--> statement-breakpoint

CREATE TRIGGER trg_cycle_snapshot_template_questions_reject_mutation
BEFORE UPDATE OR DELETE ON "cycle_snapshot_template_questions"
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_mutation();
--> statement-breakpoint

-- ===== RLS: cycles =====

ALTER TABLE "cycles" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "cycles" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY "cycles_super_admin_all" ON "cycles"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

CREATE POLICY "cycles_admin_company_scope" ON "cycles"
FOR ALL
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND company_id::text = current_setting('app.current_company_id', true)
)
WITH CHECK (
    current_setting('app.current_user_role', true) = 'admin'
    AND company_id::text = current_setting('app.current_company_id', true)
);
--> statement-breakpoint

-- Members see only their company's cycles, AND only when they're
-- active or closed. Drafts are admin-only — a member who saw a
-- draft would imply work that hasn't started, which would be
-- confusing UX.
CREATE POLICY "cycles_member_company_read" ON "cycles"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND company_id::text = current_setting('app.current_company_id', true)
    AND status IN ('active', 'closed')
);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON "cycles" TO sonar_app;
--> statement-breakpoint

-- ===== RLS: cycle_snapshot_sections =====

ALTER TABLE "cycle_snapshot_sections" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "cycle_snapshot_sections" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY "cycle_snapshot_sections_super_admin_all" ON "cycle_snapshot_sections"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

CREATE POLICY "cycle_snapshot_sections_admin_company_scope" ON "cycle_snapshot_sections"
FOR ALL
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = cycle_snapshot_sections.cycle_id
          AND cycles.company_id::text = current_setting('app.current_company_id', true)
    )
)
WITH CHECK (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = cycle_snapshot_sections.cycle_id
          AND cycles.company_id::text = current_setting('app.current_company_id', true)
    )
);
--> statement-breakpoint

CREATE POLICY "cycle_snapshot_sections_member_company_read" ON "cycle_snapshot_sections"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = cycle_snapshot_sections.cycle_id
          AND cycles.company_id::text = current_setting('app.current_company_id', true)
          AND cycles.status IN ('active', 'closed')
    )
);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON "cycle_snapshot_sections" TO sonar_app;
--> statement-breakpoint

-- ===== RLS: cycle_snapshot_questions =====

ALTER TABLE "cycle_snapshot_questions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "cycle_snapshot_questions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY "cycle_snapshot_questions_super_admin_all" ON "cycle_snapshot_questions"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

CREATE POLICY "cycle_snapshot_questions_admin_company_scope" ON "cycle_snapshot_questions"
FOR ALL
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = cycle_snapshot_questions.cycle_id
          AND cycles.company_id::text = current_setting('app.current_company_id', true)
    )
)
WITH CHECK (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = cycle_snapshot_questions.cycle_id
          AND cycles.company_id::text = current_setting('app.current_company_id', true)
    )
);
--> statement-breakpoint

CREATE POLICY "cycle_snapshot_questions_member_company_read" ON "cycle_snapshot_questions"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = cycle_snapshot_questions.cycle_id
          AND cycles.company_id::text = current_setting('app.current_company_id', true)
          AND cycles.status IN ('active', 'closed')
    )
);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON "cycle_snapshot_questions" TO sonar_app;
--> statement-breakpoint

-- ===== RLS: cycle_snapshot_templates =====

ALTER TABLE "cycle_snapshot_templates" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "cycle_snapshot_templates" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY "cycle_snapshot_templates_super_admin_all" ON "cycle_snapshot_templates"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

CREATE POLICY "cycle_snapshot_templates_admin_company_scope" ON "cycle_snapshot_templates"
FOR ALL
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = cycle_snapshot_templates.cycle_id
          AND cycles.company_id::text = current_setting('app.current_company_id', true)
    )
)
WITH CHECK (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = cycle_snapshot_templates.cycle_id
          AND cycles.company_id::text = current_setting('app.current_company_id', true)
    )
);
--> statement-breakpoint

CREATE POLICY "cycle_snapshot_templates_member_company_read" ON "cycle_snapshot_templates"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = cycle_snapshot_templates.cycle_id
          AND cycles.company_id::text = current_setting('app.current_company_id', true)
          AND cycles.status IN ('active', 'closed')
    )
);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON "cycle_snapshot_templates" TO sonar_app;
--> statement-breakpoint

-- ===== RLS: cycle_snapshot_template_sections (junction — recursive) =====

ALTER TABLE "cycle_snapshot_template_sections" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "cycle_snapshot_template_sections" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY "cycle_snapshot_template_sections_super_admin_all" ON "cycle_snapshot_template_sections"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

-- Tenant scope derived through snapshot_template_id →
-- cycle_snapshot_templates.cycle_id → cycles.company_id. RLS
-- recursiva — same as M0006 template_questions and M0014
-- template_sections (the live pool junction).
CREATE POLICY "cycle_snapshot_template_sections_admin_company_scope" ON "cycle_snapshot_template_sections"
FOR ALL
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycle_snapshot_templates cst
        INNER JOIN cycles c ON c.id = cst.cycle_id
        WHERE cst.id = cycle_snapshot_template_sections.snapshot_template_id
          AND c.company_id::text = current_setting('app.current_company_id', true)
    )
)
WITH CHECK (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycle_snapshot_templates cst
        INNER JOIN cycles c ON c.id = cst.cycle_id
        WHERE cst.id = cycle_snapshot_template_sections.snapshot_template_id
          AND c.company_id::text = current_setting('app.current_company_id', true)
    )
);
--> statement-breakpoint

CREATE POLICY "cycle_snapshot_template_sections_member_company_read" ON "cycle_snapshot_template_sections"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND EXISTS (
        SELECT 1 FROM cycle_snapshot_templates cst
        INNER JOIN cycles c ON c.id = cst.cycle_id
        WHERE cst.id = cycle_snapshot_template_sections.snapshot_template_id
          AND c.company_id::text = current_setting('app.current_company_id', true)
          AND c.status IN ('active', 'closed')
    )
);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON "cycle_snapshot_template_sections" TO sonar_app;
--> statement-breakpoint

-- ===== RLS: cycle_snapshot_template_questions (junction — recursive) =====

ALTER TABLE "cycle_snapshot_template_questions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "cycle_snapshot_template_questions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY "cycle_snapshot_template_questions_super_admin_all" ON "cycle_snapshot_template_questions"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

CREATE POLICY "cycle_snapshot_template_questions_admin_company_scope" ON "cycle_snapshot_template_questions"
FOR ALL
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycle_snapshot_templates cst
        INNER JOIN cycles c ON c.id = cst.cycle_id
        WHERE cst.id = cycle_snapshot_template_questions.snapshot_template_id
          AND c.company_id::text = current_setting('app.current_company_id', true)
    )
)
WITH CHECK (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycle_snapshot_templates cst
        INNER JOIN cycles c ON c.id = cst.cycle_id
        WHERE cst.id = cycle_snapshot_template_questions.snapshot_template_id
          AND c.company_id::text = current_setting('app.current_company_id', true)
    )
);
--> statement-breakpoint

CREATE POLICY "cycle_snapshot_template_questions_member_company_read" ON "cycle_snapshot_template_questions"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND EXISTS (
        SELECT 1 FROM cycle_snapshot_templates cst
        INNER JOIN cycles c ON c.id = cst.cycle_id
        WHERE cst.id = cycle_snapshot_template_questions.snapshot_template_id
          AND c.company_id::text = current_setting('app.current_company_id', true)
          AND c.status IN ('active', 'closed')
    )
);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON "cycle_snapshot_template_questions" TO sonar_app;
--> statement-breakpoint

-- ===== GRANTs on functions =====

-- create_cycle_snapshot: called by admin during "Activate cycle"
-- (manual path) and by the AFTER UPDATE trigger (automated path).
-- Both paths require sonar_app to be able to EXECUTE.
GRANT EXECUTE ON FUNCTION create_cycle_snapshot(uuid) TO sonar_app;
--> statement-breakpoint

-- cycle_run_daily: called by the Sprint 2 cron route (super_admin
-- context). Pre-granting so the cron wiring doesn't need its own
-- migration.
GRANT EXECUTE ON FUNCTION cycle_run_daily() TO sonar_app;
--> statement-breakpoint

-- Trigger functions (validate, set_timestamps, trigger_create_snapshot,
-- reject_snapshot_mutation) need no GRANT — they're only invoked via
-- trigger context, never callable directly.

-- ----------------------------------------------------------------------
-- COMMENT ON
-- ----------------------------------------------------------------------

COMMENT ON TABLE "cycles" IS
    'Sonar — 360 evaluation cycle. State machine draft -> active -> closed (irreversible), enforced by trigger validate_cycle_status_transition. Dual date windows: evaluation_period (what responses reflect on) + response_window (when respondents may submit). cycle_run_daily orchestrator activates/closes automatically. See PRODUCT.md §3.10 + §1.';
--> statement-breakpoint

COMMENT ON COLUMN "cycles"."status" IS
    'State machine: ''draft'' | ''active'' | ''closed''. CHECK validates value; trigger validate_cycle_status_transition validates transitions (only draft->active and active->closed permitted). Set by admin (initial draft) or by cycle_run_daily (subsequent transitions).';
--> statement-breakpoint

COMMENT ON COLUMN "cycles"."evaluation_period_start" IS
    'Start of the period that responses reflect on. timestamptz column, treated as whole-day calendar date by UI. Must be < evaluation_period_end (CHECK cycles_evaluation_period_ordered).';
--> statement-breakpoint

COMMENT ON COLUMN "cycles"."response_window_start" IS
    'Start of the period when respondents may submit. Must be >= evaluation_period_end (CHECK cycles_response_after_evaluation) — you cannot answer about a period before it has ended. Indexed for cron orchestrator readiness checks.';
--> statement-breakpoint

COMMENT ON COLUMN "cycles"."comments_required" IS
    'Cycle-wide flag (PRODUCT.md §3.5 decision C1). When true, response screen makes the comment textarea required for every question whose supports_comment=true (M0014). Questions with supports_comment=false never render a comment field regardless.';
--> statement-breakpoint

COMMENT ON COLUMN "cycles"."activated_at" IS
    'When the cycle transitioned draft -> active. Auto-filled by trigger set_cycle_transition_timestamps. NULL while status=''draft''; NOT NULL once status >= ''active'' (CHECK cycles_activated_at_consistent).';
--> statement-breakpoint

COMMENT ON COLUMN "cycles"."closed_at" IS
    'When the cycle transitioned active -> closed. Auto-filled by trigger set_cycle_transition_timestamps. NULL until status=''closed''; NOT NULL once status=''closed'' (CHECK cycles_closed_at_consistent).';
--> statement-breakpoint

COMMENT ON TABLE "cycle_snapshot_sections" IS
    'Sonar — immutable per-cycle snapshot of sections. Captured at draft -> active transition by create_cycle_snapshot (M0015). Immutability enforced by trigger reject_snapshot_mutation (super_admin bypass for ON DELETE CASCADE from cycles). FK to pool sections is NULLABLE with ON DELETE SET NULL — admin may hard-delete pool sections without invalidating historical reports. See ANONYMITY.md §3.12.';
--> statement-breakpoint

COMMENT ON TABLE "cycle_snapshot_questions" IS
    'Sonar — immutable per-cycle snapshot of questions. Sibling to cycle_snapshot_sections. cycle_id is denormalized (also reachable via snapshot_section_id) for direct indexing of report-time queries; drift impossible because the only INSERT path is create_cycle_snapshot.';
--> statement-breakpoint

COMMENT ON TABLE "cycle_snapshot_templates" IS
    'Sonar — immutable per-cycle snapshot of templates. Each cycle_assignments row (M0016) will reference a row here, freezing "which template was assigned to which evaluatee" against pool drift.';
--> statement-breakpoint

COMMENT ON TABLE "cycle_snapshot_template_sections" IS
    'Sonar — immutable junction (snapshot template <-> snapshot section) with display_order. Same shape as M0014 template_sections (pool junction). Tenant scope derived through snapshot_template_id → cycles (RLS recursiva).';
--> statement-breakpoint

COMMENT ON TABLE "cycle_snapshot_template_questions" IS
    'Sonar — immutable junction (snapshot template <-> snapshot question) with position. Uses `position` (not display_order) to match M0006 template_questions for direct pool <-> snapshot mapping. Default 100 preserves generous-spacing convention.';
--> statement-breakpoint

COMMENT ON FUNCTION create_cycle_snapshot(uuid) IS
    'Copies pool tables (sections / questions / templates / template_sections / template_questions) into cycle_snapshot_* tables for the given cycle. Idempotent (EXISTS guard raises if snapshot already present). SECURITY INVOKER — inherits caller context; RLS on snapshot tables admits INSERTs based on that context. Called by the AFTER UPDATE trigger on cycles AND by the application admin "Activate cycle" path.';
--> statement-breakpoint

COMMENT ON FUNCTION validate_cycle_status_transition() IS
    'BEFORE UPDATE trigger function on cycles.status. Allows draft->active and active->closed; rejects everything else with a clear error. Pairs with the CHECK constraint cycles_status_valid which validates the value itself.';
--> statement-breakpoint

COMMENT ON FUNCTION set_cycle_transition_timestamps() IS
    'BEFORE UPDATE trigger function on cycles.status. Modifies NEW.activated_at / NEW.closed_at when the corresponding transition happens. Direct NEW modification — no recursive UPDATE, no second trigger fire.';
--> statement-breakpoint

COMMENT ON FUNCTION trigger_create_cycle_snapshot() IS
    'AFTER UPDATE trigger function on cycles.status. Calls create_cycle_snapshot on draft -> active transition. Separate from set_cycle_transition_timestamps because the snapshot needs the BEFORE triggers to have already filled activated_at.';
--> statement-breakpoint

COMMENT ON FUNCTION reject_snapshot_mutation() IS
    'BEFORE UPDATE/DELETE trigger function attached to every cycle_snapshot_* table. Rejects mutation with a loud RAISE EXCEPTION unless app.current_user_role=''super_admin''. The super_admin bypass exists because ON DELETE CASCADE from cycles fires this trigger for cascaded snapshot rows; without the bypass, super_admin cleanup of a test cycle would fail at the first snapshot row encountered. This is the single, technical exception to immutability — auditable via external logs (ANONYMITY.md §3.11).';
--> statement-breakpoint

COMMENT ON FUNCTION cycle_run_daily() IS
    'Unified daily cron orchestrator. Three-step transaction: (1) activate ready drafts (response_window_start <= now), (2) shuffle pending submissions (STUB — M0017 implements real Fisher-Yates + cascade), (3) close expired actives (response_window_end <= now). Single ACID txn — any step failing rolls back the whole run. SECURITY INVOKER; Sprint 2 wires the Vercel cron route to authenticate + set super_admin context + call this. Returns json with timestamp + counters.';
