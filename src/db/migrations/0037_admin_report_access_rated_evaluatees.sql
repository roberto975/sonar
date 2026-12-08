-- Sonar — M0037: an admin does not read the report of someone they rated.
-- PRIVACY-CRITICAL (docs/ANONYMITY.md §3.13).
--
-- The gap (open since M0030 + M0033): admins take part in cycles as raters
-- (M0030) and read every report of their company (M0033). An admin who rated
-- a colleague knows their own answers, so reading that colleague's report lets
-- them subtract themselves from the aggregates. With exactly 2 non-self raters
-- (the "Geral" bucket) what remains IS the other rater's answers, scores and
-- comments, and the admin knows who that rater is: admins read
-- cycle_assignments. With 3+ raters what remains is the mean of the others.
--
-- Rule (decided 2026-12-07), enforced here and again in the app:
--   1. responses: an admin reads no row of an evaluatee they rated in that
--      cycle. The report PDF is closed to them at any rater count.
--   2. cycle_report_meta: the row stays readable (the grade sheet keeps the
--      final score, since with 3+ raters subtraction yields only the mean of
--      the others), EXCEPT with exactly 2 non-self raters: there
--      2 × final score − own score = the other rater's score.
--
-- "Rated" = a COMPLETED assignment with the admin as evaluator and someone
-- else as evaluatee. The self-assessment never blocks (an admin reads their
-- own report), and an unanswered assignment put nothing into the data.
-- Completion is final once the cycle closes, and reports exist only then.
--
-- Fail-closed on a missing user id: withTenant always sets
-- app.current_user_id; if a caller ever doesn't, these policies admit nothing
-- instead of silently skipping the check.
--
-- Same policy names and commands (SELECT); only USING changes, so the policy
-- counts checked by db:check and /api/audit/schema-hash stay the same. No DML,
-- no new grant, no SECURITY DEFINER (still 5). The subqueries hit the
-- (cycle_id, evaluator_id, evaluatee_id) UNIQUE index of cycle_assignments,
-- which admins read company-wide (M0015).

ALTER POLICY "responses_admin_company_select" ON "responses"
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = responses.cycle_id
            AND cycles.company_id::text = current_setting('app.current_company_id', true)
    )
    AND NOT EXISTS (
        SELECT 1 FROM cycle_assignments ca
        WHERE ca.cycle_id = responses.cycle_id
            AND ca.evaluatee_id = responses.evaluatee_id
            AND ca.evaluator_id::text = current_setting('app.current_user_id', true)
            AND ca.evaluator_id <> ca.evaluatee_id
            AND ca.is_completed
    )
);
--> statement-breakpoint

COMMENT ON POLICY "responses_admin_company_select" ON "responses" IS
    'Admin reads company responses (M0016), except those about an evaluatee the admin rated in that cycle (completed, non-self assignment): reading them would let the admin subtract their own answers (M0037, docs/ANONYMITY.md §3.13). Fail-closed without app.current_user_id.';
--> statement-breakpoint

ALTER POLICY "cycle_report_meta_admin_read_company" ON "cycle_report_meta"
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL
    AND EXISTS (
        SELECT 1 FROM "cycles" c
        WHERE c.id = "cycle_report_meta".cycle_id
    )
    AND NOT (
        "cycle_report_meta".non_self_respondent_count = 2
        AND EXISTS (
            SELECT 1 FROM cycle_assignments ca
            WHERE ca.cycle_id = "cycle_report_meta".cycle_id
                AND ca.evaluatee_id = "cycle_report_meta".evaluatee_id
                AND ca.evaluator_id::text = current_setting('app.current_user_id', true)
                AND ca.evaluator_id <> ca.evaluatee_id
                AND ca.is_completed
        )
    )
);
--> statement-breakpoint

COMMENT ON POLICY "cycle_report_meta_admin_read_company" ON "cycle_report_meta" IS
    'Admin reads the company report meta (M0033), except when the admin was one of exactly 2 non-self raters of that evaluatee: 2 x final score - own score = the other rater''s score (M0037, docs/ANONYMITY.md §3.13). Fail-closed without app.current_user_id.';
