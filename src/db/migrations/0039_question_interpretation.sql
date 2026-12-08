-- Sonar — M0039: how to interpret a question (board request 07/12/2026,
-- item 2).
--
-- questions.description is an optional text (up to 1000 chars) the admin
-- writes under "Como interpretar esta pergunta". The respondent sees it
-- collapsed below the question, and the report shows it too.
--
-- Like the question text, it is frozen at activation: create_cycle_snapshot
-- copies it into cycle_snapshot_questions.description (step 4 below), so
-- editing the pool never changes what a running or closed cycle shows
-- (docs/ANONYMITY.md §3.12). Cycles activated before this migration have no
-- description in their snapshot, and keep none.
--
-- Additive only: two nullable columns, one CHECK, and the snapshot function
-- recreated with the extra column. No DML.

ALTER TABLE "cycle_snapshot_questions" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_description_length" CHECK ("questions"."description" IS NULL OR (length(trim("questions"."description")) > 0 AND length("questions"."description") <= 1000));
--> statement-breakpoint
COMMENT ON COLUMN "questions"."description" IS
  'How to interpret the question (optional, 1-1000 chars, never whitespace-only). Shown collapsed under the question on the response screen and in the report. Frozen per cycle via cycle_snapshot_questions.description. M0039.';
--> statement-breakpoint
COMMENT ON COLUMN "cycle_snapshot_questions"."description" IS
  'questions.description as it was when the cycle was activated (create_cycle_snapshot step 4). NULL when the question had none, or for cycles activated before M0039. M0039.';
--> statement-breakpoint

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

    -- 3. Snapshot ALL active sections of the company.
    INSERT INTO cycle_snapshot_sections
        (cycle_id, original_section_id, name, description, display_order)
    SELECT p_cycle_id, s.id, s.name, s.description, s.display_order
    FROM sections s
    WHERE s.company_id = v_company_id AND s.is_active = true;

    -- 4. Snapshot all active questions whose section was just
    -- snapshotted. Join through cycle_snapshot_sections to get the
    -- snapshot_section_id. M0022: copy display_order so the response
    -- screen has a stable intra-section order (frozen at activation).
    -- M0039: copy description ("como interpretar esta pergunta").
    INSERT INTO cycle_snapshot_questions
        (cycle_id, original_question_id, snapshot_section_id, text, description, supports_comment, display_order)
    SELECT
        p_cycle_id,
        q.id,
        css.id,
        q.text,
        q.description,
        q.supports_comment,
        q.display_order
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

    -- 6. Snapshot template_sections junction WITH WEIGHT. `weight`
    -- is copied verbatim from the pool — this is the value the report
    -- formula will use forever for this cycle.
    INSERT INTO cycle_snapshot_template_sections
        (snapshot_template_id, snapshot_section_id, display_order, weight)
    SELECT cst.id, css.id, ts.display_order, ts.weight
    FROM template_sections ts
    INNER JOIN cycle_snapshot_templates cst
        ON cst.cycle_id = p_cycle_id
        AND cst.original_template_id = ts.template_id
    INNER JOIN cycle_snapshot_sections css
        ON css.cycle_id = p_cycle_id
        AND css.original_section_id = ts.section_id;

    -- (M0014 had a step 7 here snapshotting template_questions. M0019
    -- removed both the pool and snapshot junctions — section
    -- composition is now fixed: all active questions of every
    -- snapshotted section belong to every template that includes that
    -- section.)
END;
$$;--> statement-breakpoint
COMMENT ON FUNCTION create_cycle_snapshot(uuid) IS
    'Copies pool tables (sections / questions / templates / template_sections) into cycle_snapshot_* tables for the given cycle. Idempotent (EXISTS guard raises if snapshot already present). SECURITY INVOKER — inherits caller context; RLS on snapshot tables admits INSERTs based on that context. Called by the AFTER UPDATE trigger on cycles AND by the application admin "Activate cycle" path. M0019: copies template_sections.weight; template_questions junction removed. M0022: copies questions.display_order into the snapshot. M0039: copies questions.description.';
