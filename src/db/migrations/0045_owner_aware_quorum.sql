-- Sonar — M0045: every evaluator anonymous (board request 14/12/2026,
-- item 1; decision in CLAUDE.md §6). PRIVACY-CRITICAL
-- (docs/ANONYMITY.md §3.5, §3.13, §3.16).
--
-- M0043 made the feedback owner's evaluation identified and kept the owner
-- out of the anonymous evaluators. The board walked that back: in new
-- cycles the owner answers under an ordinary anonymous category and still
-- reads the report. Someone who reads a report holding their own anonymous
-- answers can subtract them (§3.13), so the closing grouping stops counting
-- the owner's own answer toward the floors of the group it falls in
-- (src/lib/anonymity/grouping.ts). This migration changes what the database
-- stores and allows so that rule can exist:
--
-- 1. cycle_report_meta.quorum_met: the closing grouping's verdict "this
--    evaluatee has a report". Until now every reader derived it from
--    non_self_respondent_count >= 2, which stops being true when the owner
--    is one of the respondents (owner + 1 other is 2, and is not enough).
--    Backfilled from the old rule, which is exact for every row written so
--    far (no owner was ever anonymous).
-- 2. The two M0042/M0043 triggers no longer forbid the owner among the
--    anonymous evaluators. The `feedback_owner` category stays reserved to
--    the evaluatee's owner.
-- 3. The M0037 rule ("an admin does not read the report of someone they
--    rated") gets one exception: the evaluatee's feedback owner. The
--    grouping already left their answer out of the floors, which is what
--    M0037 protects against.
-- 4. Catalog comments that M0043 left stale, rewritten.
--
-- ADDITIVE by design: nothing the deployed code does stops being accepted.
-- The application still creates the identified evaluation until the wizard
-- changes (next PR of the queue), so this migration does NOT yet refuse a
-- new assignment under `feedback_owner`; that trigger is in the lock
-- migration listed in TODO.md, for when the last cycle started under the
-- identified model has closed. Cycles already activated keep their
-- identified evaluation: `responses` is immutable and those answers were
-- given under the "identified" notice.
--
-- Same policy names and commands (only USING changes), no new grant, no
-- SECURITY DEFINER (still 5).

ALTER TABLE "cycle_report_meta" ADD COLUMN "quorum_met" boolean DEFAULT false NOT NULL;
--> statement-breakpoint

-- ===== 1. Backfill the verdict =====
-- DML on an RLS-forced table: set_config is defense in depth for a runner
-- without BYPASSRLS (CLAUDE.md §7).
DO $$
BEGIN
    PERFORM set_config('app.current_user_role', 'super_admin', true);
    UPDATE cycle_report_meta
       SET quorum_met = (non_self_respondent_count >= 2);
END;
$$;
--> statement-breakpoint

-- ===== 2. The owner may be one of the anonymous evaluators =====
-- cycle_evaluatees side: only the company check is left.
CREATE OR REPLACE FUNCTION cycle_evaluatees_feedback_owner_guard()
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
    RETURN NEW;
END;
$$;
--> statement-breakpoint

-- cycle_assignments side: `feedback_owner` (the identified category of
-- M0043) stays reserved to the evaluatee's owner. The owner under any other
-- category is now allowed. One person still has a single assignment per
-- evaluatee in a cycle (cycle_assignments_cycle_evaluator_evaluatee_unique),
-- so nobody answers both identified and anonymously.
CREATE OR REPLACE FUNCTION cycle_assignments_not_feedback_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_slug text;
    v_owner uuid;
BEGIN
    IF NEW.evaluator_id = NEW.evaluatee_id THEN
        RETURN NEW;
    END IF;
    SELECT slug INTO v_slug
    FROM evaluator_role_categories WHERE id = NEW.evaluator_role_category_id;
    IF v_slug IS DISTINCT FROM 'feedback_owner' THEN
        RETURN NEW;
    END IF;
    SELECT feedback_owner_id INTO v_owner
    FROM cycle_evaluatees
    WHERE cycle_id = NEW.cycle_id AND evaluatee_id = NEW.evaluatee_id;
    IF v_owner IS DISTINCT FROM NEW.evaluator_id THEN
        RAISE EXCEPTION
            'Cycle %: only the person''s feedback owner evaluates as feedback owner (M0043).',
            NEW.cycle_id
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint

-- ===== 3. M0037: the evaluatee's feedback owner is not "rated" =====
-- Same policies as M0043, with one more way in: the reader is the
-- evaluatee's feedback owner. Their own answer was left out of the floors
-- by the closing grouping (quorum_met above), so what they can subtract
-- leaves the same aggregation every other reader sees.
ALTER POLICY "responses_admin_company_select" ON "responses"
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = responses.cycle_id
            AND cycles.company_id::text = current_setting('app.current_company_id', true)
            AND (
                responses.evaluatee_id::text <> current_setting('app.current_user_id', true)
                OR cycles.report_release_at IS NULL
                OR cycles.report_release_at <= now()
            )
    )
    AND (
        EXISTS (
            SELECT 1 FROM cycle_evaluatees ce
            WHERE ce.cycle_id = responses.cycle_id
                AND ce.evaluatee_id = responses.evaluatee_id
                AND ce.feedback_owner_id::text = current_setting('app.current_user_id', true)
        )
        OR NOT EXISTS (
            SELECT 1 FROM cycle_assignments ca
            JOIN evaluator_role_categories erc ON erc.id = ca.evaluator_role_category_id
            WHERE ca.cycle_id = responses.cycle_id
                AND ca.evaluatee_id = responses.evaluatee_id
                AND ca.evaluator_id::text = current_setting('app.current_user_id', true)
                AND ca.evaluator_id <> ca.evaluatee_id
                AND ca.is_completed
                AND erc.slug <> 'feedback_owner'
        )
    )
);
--> statement-breakpoint
COMMENT ON POLICY "responses_admin_company_select" ON "responses" IS
    'Admin reads company responses (M0016), except (a) those about an evaluatee the admin rated anonymously in that cycle (M0037, docs/ANONYMITY.md §3.13), unless the admin is that evaluatee''s feedback owner, whose own answer the closing grouping left out of the floors (M0045); and (b) those about the admin themself before the cycle''s report_release_at (M0041). The identified feedback-owner evaluation of older cycles never counted as rating (M0043). Fail-closed without app.current_user_id.';
--> statement-breakpoint
ALTER POLICY "cycle_report_meta_admin_read_company" ON "cycle_report_meta"
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL
    AND EXISTS (
        SELECT 1 FROM "cycles" c
        WHERE c.id = "cycle_report_meta".cycle_id
            AND (
                "cycle_report_meta".evaluatee_id::text <> current_setting('app.current_user_id', true)
                OR c.report_release_at IS NULL
                OR c.report_release_at <= now()
            )
    )
    AND (
        EXISTS (
            SELECT 1 FROM cycle_evaluatees ce
            WHERE ce.cycle_id = "cycle_report_meta".cycle_id
                AND ce.evaluatee_id = "cycle_report_meta".evaluatee_id
                AND ce.feedback_owner_id::text = current_setting('app.current_user_id', true)
        )
        OR NOT (
            "cycle_report_meta".non_self_respondent_count = 2
            AND EXISTS (
                SELECT 1 FROM cycle_assignments ca
                JOIN evaluator_role_categories erc ON erc.id = ca.evaluator_role_category_id
                WHERE ca.cycle_id = "cycle_report_meta".cycle_id
                    AND ca.evaluatee_id = "cycle_report_meta".evaluatee_id
                    AND ca.evaluator_id::text = current_setting('app.current_user_id', true)
                    AND ca.evaluator_id <> ca.evaluatee_id
                    AND ca.is_completed
                    AND erc.slug <> 'feedback_owner'
            )
        )
    )
);
--> statement-breakpoint
COMMENT ON POLICY "cycle_report_meta_admin_read_company" ON "cycle_report_meta" IS
    'Admin reads the company report meta (M0033), except (a) when the admin was one of exactly 2 anonymous raters of that evaluatee (M0037, docs/ANONYMITY.md §3.13), unless the admin is that evaluatee''s feedback owner (M0045: with the owner among 2 respondents there is no report and no final score to subtract from); and (b) their own row before the cycle''s report_release_at (M0041). Fail-closed without app.current_user_id.';
--> statement-breakpoint

-- ===== 4. Comments =====
COMMENT ON COLUMN "cycle_report_meta"."quorum_met" IS
  'Whether this evaluatee has a report (M0045): the closing grouping''s verdict, written by the worker. Not derivable from non_self_respondent_count: a feedback owner who answered among the anonymous evaluators does not count toward the floor of the group their answer falls in. Readers decide "is there a report" from this column. Default false.';
--> statement-breakpoint
COMMENT ON COLUMN "cycle_evaluatees"."feedback_owner_id" IS
  'Who gives this evaluatee the feedback conversation (M0042). Reads the report from the close, before the evaluatee''s release date. Never the evaluatee (CHECK). May be one of the evaluatee''s anonymous evaluators (M0045): the closing grouping then leaves the owner''s own answer out of the floors. In cycles started before that, the owner evaluated under the identified feedback_owner category (M0043). NULL for cycles activated before M0042.';
--> statement-breakpoint
COMMENT ON FUNCTION cycle_evaluatees_feedback_owner_guard() IS
  'BEFORE INSERT/UPDATE OF feedback_owner_id on cycle_evaluatees: the owner is a user of the cycle''s company. SECURITY INVOKER. M0042; the "owner is not an anonymous evaluator" check of M0042/M0043 was removed in M0045.';
--> statement-breakpoint
COMMENT ON FUNCTION cycle_assignments_not_feedback_owner() IS
  'BEFORE INSERT/UPDATE OF evaluator_id, evaluatee_id, evaluator_role_category_id on cycle_assignments: only the evaluatee''s feedback owner evaluates under the identified feedback_owner category (M0043). Since M0045 the owner may also hold an anonymous category instead. SECURITY INVOKER.';
--> statement-breakpoint
COMMENT ON POLICY "responses_feedback_owner_select" ON "responses" IS
  'Member reads the responses about the evaluatees they are the feedback owner of (M0042), from the close, without waiting for the release date. The owner may have answered anonymously (M0045): the closing grouping left that answer out of the floors of its group, so subtracting it leaves at least a pair, or three in a named group (docs/ANONYMITY.md §3.13).';
--> statement-breakpoint
COMMENT ON POLICY "cycle_report_meta_feedback_owner_select" ON "cycle_report_meta" IS
  'Member reads the report meta of the evaluatees they are the feedback owner of (M0042). See responses_feedback_owner_select.';
