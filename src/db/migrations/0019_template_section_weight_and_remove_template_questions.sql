-- Sonar — M0019: template_section weights + remove template_questions.
--
-- Two coupled changes:
--
--   1) Each template's section gets a `weight INTEGER NOT NULL` used by
--      the final-grade formula. The aggregated contribution of a
--      section is `(Σ scores / Σ max_score) × weight`, and the final
--      grade is `Σ contributions / Σ weights × 100%`. Weight defaults
--      to 10 (admin can tune per section, integer-positive only —
--      enforced by CHECK and by the form).
--
--   2) `template_questions` (M0006) and its snapshot sibling
--      `cycle_snapshot_template_questions` (M0014) are removed.
--      Composition is now template → sections (with weight) → fixed
--      set of questions per section. A template no longer curates a
--      subset of questions inside a section: all active questions of
--      every section belong to the template that includes that
--      section. Templates differentiate by which SECTIONS they pick
--      and how those sections are WEIGHTED.
--
-- Safe to drop with zero data loss: no templates have been composed
-- in production yet (`templates` and `template_sections` are empty),
-- and no cycle has reached `active` (so the snapshot tables are also
-- empty).
--
-- Snapshot integrity preserved without `cycle_snapshot_template_questions`:
-- `cycle_snapshot_questions.snapshot_section_id` is `NOT NULL`, so
-- the section→questions linkage in the immutable snapshot survives
-- via the section row. The function `create_cycle_snapshot()` is
-- updated below to (a) copy the new `weight` column and (b) skip the
-- removed junction.

-- ===== 1. Drop the removed junctions =====
--
-- DISABLE RLS first because DROP TABLE on an FORCE-RLS table from a
-- non-bypassrls role would refuse (we run migrations as neondb_owner,
-- which is fine, but the DISABLE is what drizzle-kit generates and is
-- harmless under any role).

ALTER TABLE "cycle_snapshot_template_questions" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "template_questions" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "cycle_snapshot_template_questions" CASCADE;--> statement-breakpoint
DROP TABLE "template_questions" CASCADE;--> statement-breakpoint

-- ===== 2. Add `weight` to template_sections + cycle_snapshot_template_sections =====
--
-- DEFAULT 10 backfills any existing row (there are none in prod yet,
-- but the default keeps the migration safe under any environment).
-- CHECK (weight > 0) is defense in depth: the admin form rejects
-- zero/negatives/decimals/letters, and the DB rejects them too.
--
-- The snapshot column carries the same shape — the report formula
-- consumes the SNAPSHOT value (frozen at "Iniciar ciclo"), so
-- tuning the pool weight afterwards does NOT rewrite history.

ALTER TABLE "cycle_snapshot_template_sections" ADD COLUMN "weight" integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "template_sections" ADD COLUMN "weight" integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "cycle_snapshot_template_sections" ADD CONSTRAINT "cycle_snapshot_template_sections_weight_positive" CHECK ("cycle_snapshot_template_sections"."weight" > 0);--> statement-breakpoint
ALTER TABLE "template_sections" ADD CONSTRAINT "template_sections_weight_positive" CHECK ("template_sections"."weight" > 0);--> statement-breakpoint

COMMENT ON COLUMN "template_sections"."weight" IS
    'Weight of this section inside the template, used by the final-grade formula: contribution = (sum(scores)/sum(max_scores)) * weight; grade = sum(contributions)/sum(weights) * 100. Integer-positive (CHECK weight > 0). Default 10 mirrors the admin form''s default.';--> statement-breakpoint

COMMENT ON COLUMN "cycle_snapshot_template_sections"."weight" IS
    'Frozen copy of template_sections.weight at the moment of cycle activation. Reports compute the final grade from this column — changing the pool weight afterwards does NOT rewrite history.';--> statement-breakpoint

-- ===== 3. Recreate create_cycle_snapshot() =====
--
-- Two changes vs. M0014:
--   - Step 6 now copies `weight` into the snapshot.
--   - Step 7 (snapshot of template_questions) is removed.
--
-- The rest of the function is byte-identical to M0014 (the only safe
-- way to keep INVOKER context, search_path, idempotency guard and
-- ordering aligned). SECURITY INVOKER is preserved — the count of
-- SECURITY DEFINER functions in the codebase stays at 4 (no new
-- exception to ANONYMITY.md §3.8.1).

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
    'Copies pool tables (sections / questions / templates / template_sections) into cycle_snapshot_* tables for the given cycle. Idempotent (EXISTS guard raises if snapshot already present). SECURITY INVOKER — inherits caller context; RLS on snapshot tables admits INSERTs based on that context. Called by the AFTER UPDATE trigger on cycles AND by the application admin "Activate cycle" path. M0019: copies template_sections.weight; template_questions junction removed.';
