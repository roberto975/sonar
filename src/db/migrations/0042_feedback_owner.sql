-- Sonar — M0042: feedback owner (board request 07/12/2026, item 1b;
-- docs/ANONYMITY.md §3.16).
--
-- cycle_evaluatees.feedback_owner_id names who gives each evaluatee the
-- feedback conversation. Chosen in Tela 5 (default: the direct leader) and
-- written at activation by activateCycle together with the frozen title.
-- NULL only for cycles activated before this migration.
--
-- The owner reads the evaluatee's report from the close on, before the
-- evaluatee's own release date (M0041): new SELECT policies on responses and
-- cycle_report_meta, and the cycle_evaluatees member policy now also returns
-- the rows the member owns. An admin owner already reads the company's
-- reports (M0033).
--
-- The owner may NOT evaluate the person (two triggers, one per table, so the
-- order of the writes does not matter): someone who reads a report holding
-- their own anonymous answers can subtract them (§3.13). PLANO-DIRETORIA
-- PR 13 replaces this with an identified evaluation by the owner.
--
-- No DML, no new grant (cycle_evaluatees stays SELECT + INSERT), no
-- SECURITY DEFINER (still 5).

ALTER TABLE "cycle_evaluatees" ADD COLUMN "feedback_owner_id" uuid;--> statement-breakpoint
ALTER TABLE "cycle_evaluatees" ADD CONSTRAINT "cycle_evaluatees_feedback_owner_id_users_id_fk" FOREIGN KEY ("feedback_owner_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cycle_evaluatees_feedback_owner_id_idx" ON "cycle_evaluatees" USING btree ("feedback_owner_id");--> statement-breakpoint
ALTER TABLE "cycle_evaluatees" ADD CONSTRAINT "cycle_evaluatees_owner_not_evaluatee" CHECK ("cycle_evaluatees"."feedback_owner_id" IS NULL OR "cycle_evaluatees"."feedback_owner_id" <> "cycle_evaluatees"."evaluatee_id");
--> statement-breakpoint

-- ===== The owner is of the cycle's company and does not evaluate =====
CREATE FUNCTION cycle_evaluatees_feedback_owner_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.feedback_owner_id IS NULL THEN
        RETURN NEW;
    END IF;
    -- Same company as the cycle. Under RLS an admin cannot see another
    -- company's users, so a foreign owner is not found: fail closed.
    IF NOT EXISTS (
        SELECT 1 FROM users u
        JOIN cycles c ON c.id = NEW.cycle_id
        WHERE u.id = NEW.feedback_owner_id AND u.company_id = c.company_id
    ) THEN
        RAISE EXCEPTION
            'Cycle %: the feedback owner must be a user of the cycle''s company (M0042).',
            NEW.cycle_id
            USING ERRCODE = '23514';
    END IF;
    IF EXISTS (
        SELECT 1 FROM cycle_assignments ca
        WHERE ca.cycle_id = NEW.cycle_id
            AND ca.evaluatee_id = NEW.evaluatee_id
            AND ca.evaluator_id = NEW.feedback_owner_id
    ) THEN
        RAISE EXCEPTION
            'Cycle %: the feedback owner cannot evaluate the person they give feedback to (M0042).',
            NEW.cycle_id
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_cycle_evaluatees_feedback_owner_guard
    BEFORE INSERT OR UPDATE OF feedback_owner_id ON "cycle_evaluatees"
    FOR EACH ROW
    EXECUTE FUNCTION cycle_evaluatees_feedback_owner_guard();
--> statement-breakpoint

-- The same rule from the other side: an assignment cannot make an
-- evaluatee's feedback owner one of their evaluators. Self-assignments
-- pass (the CHECK already keeps the owner apart from the evaluatee).
CREATE FUNCTION cycle_assignments_not_feedback_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.evaluator_id = NEW.evaluatee_id THEN
        RETURN NEW;
    END IF;
    IF EXISTS (
        SELECT 1 FROM cycle_evaluatees ce
        WHERE ce.cycle_id = NEW.cycle_id
            AND ce.evaluatee_id = NEW.evaluatee_id
            AND ce.feedback_owner_id = NEW.evaluator_id
    ) THEN
        RAISE EXCEPTION
            'Cycle %: the feedback owner cannot evaluate the person they give feedback to (M0042).',
            NEW.cycle_id
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_cycle_assignments_05_not_feedback_owner
    BEFORE INSERT OR UPDATE OF evaluator_id, evaluatee_id ON "cycle_assignments"
    FOR EACH ROW
    EXECUTE FUNCTION cycle_assignments_not_feedback_owner();
--> statement-breakpoint

-- ===== The owner reads the report =====
ALTER POLICY "cycle_evaluatees_member_read" ON "cycle_evaluatees"
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND (
        evaluatee_id::text = current_setting('app.current_user_id', true)
        OR feedback_owner_id::text = current_setting('app.current_user_id', true)
        OR EXISTS (
            SELECT 1 FROM cycle_assignments ca
            WHERE ca.cycle_id = cycle_evaluatees.cycle_id
                AND ca.evaluatee_id = cycle_evaluatees.evaluatee_id
                AND ca.evaluator_id::text = current_setting('app.current_user_id', true)
        )
    )
);
--> statement-breakpoint
-- Member owner: the responses about the people they own, from the close on
-- (responses only exist after the closing shuffle). Not gated by the
-- evaluatee's release date: the owner prepares the feedback in that gap.
CREATE POLICY "responses_feedback_owner_select" ON "responses"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND EXISTS (
        SELECT 1 FROM cycle_evaluatees ce
        WHERE ce.cycle_id = responses.cycle_id
            AND ce.evaluatee_id = responses.evaluatee_id
            AND ce.feedback_owner_id::text = current_setting('app.current_user_id', true)
    )
);
--> statement-breakpoint
CREATE POLICY "cycle_report_meta_feedback_owner_select" ON "cycle_report_meta"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND EXISTS (
        SELECT 1 FROM cycle_evaluatees ce
        WHERE ce.cycle_id = cycle_report_meta.cycle_id
            AND ce.evaluatee_id = cycle_report_meta.evaluatee_id
            AND ce.feedback_owner_id::text = current_setting('app.current_user_id', true)
    )
);
--> statement-breakpoint

-- ===== Comments =====
COMMENT ON COLUMN "cycle_evaluatees"."feedback_owner_id" IS
  'Who gives this evaluatee the feedback conversation (M0042). Reads the report from the close, before the evaluatee''s release date. Never the evaluatee (CHECK) and never one of their evaluators (triggers on both tables). NULL for cycles activated before M0042.';
--> statement-breakpoint
COMMENT ON FUNCTION cycle_evaluatees_feedback_owner_guard() IS
  'BEFORE INSERT/UPDATE OF feedback_owner_id on cycle_evaluatees: the owner is a user of the cycle''s company and not an evaluator of that evaluatee in the cycle. SECURITY INVOKER. M0042.';
--> statement-breakpoint
COMMENT ON FUNCTION cycle_assignments_not_feedback_owner() IS
  'BEFORE INSERT/UPDATE OF evaluator_id, evaluatee_id on cycle_assignments: the evaluator is not the evaluatee''s feedback owner in that cycle. SECURITY INVOKER. M0042.';
--> statement-breakpoint
COMMENT ON POLICY "responses_feedback_owner_select" ON "responses" IS
  'Member reads the responses about the evaluatees they are the feedback owner of (M0042), from the close, without waiting for the release date. The owner never evaluated them (triggers), so there is nothing to subtract (docs/ANONYMITY.md §3.16).';
--> statement-breakpoint
COMMENT ON POLICY "cycle_report_meta_feedback_owner_select" ON "cycle_report_meta" IS
  'Member reads the report meta of the evaluatees they are the feedback owner of (M0042). See responses_feedback_owner_select.';
