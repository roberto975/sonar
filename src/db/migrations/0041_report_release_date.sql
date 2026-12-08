-- Sonar — M0041: report release date (board request 07/12/2026, item 1a;
-- docs/ANONYMITY.md §3.15).
--
-- cycles.report_release_at is the instant the evaluatee starts reading their
-- report. Between the close and that instant, the administration (and, from
-- PR 12, the feedback owner) reads the reports to prepare the feedback
-- conversation. Chosen in Tela 1: default window end + 14 days, at least
-- the day after the window ends, stored as 00:00 BRT of the chosen day.
--
-- The release is checked when the report is READ, never by the cron, so it
-- happens on time even if the cron fails: the four policies below gate the
-- evaluatee's own rows in responses and cycle_report_meta on
-- report_release_at <= now() — for members, and for an admin reading their
-- OWN report (an admin is evaluated too and waits like everyone else). An
-- admin reading someone else's report is not gated.
--
-- NULL = cycles created before this migration: released at close, as
-- before. Drafts get the default (window end + 14 days) so a draft prepared
-- before the deploy starts with the new behavior; Tela 1 shows and edits it.
--
-- close_notice_sent_at marks the "cycle closed, your result comes out on
-- DD/MM" e-mail (same idempotency pattern as results_notified_at, M0035).

ALTER TABLE "cycles" ADD COLUMN "report_release_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "close_notice_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cycles" ADD CONSTRAINT "cycles_report_release_after_window" CHECK ("cycles"."report_release_at" IS NULL OR "cycles"."report_release_at" > "cycles"."response_window_end");
--> statement-breakpoint
COMMENT ON COLUMN "cycles"."report_release_at" IS
  'When the evaluatee starts reading their report (00:00 BRT of the chosen day; after response_window_end by CHECK). Until then only the administration and the feedback owner read it. Gated at read time by RLS on responses and cycle_report_meta. NULL = pre-M0041 cycle, released at close. M0041.';
--> statement-breakpoint
COMMENT ON COLUMN "cycles"."close_notice_sent_at" IS
  'When the close notice (cycle closed, result on DD/MM) was e-mailed to the evaluatees. Picker: closed AND NULL AND report_release_at in the future. Manual close sends at once; the daily cron retries. M0041.';
--> statement-breakpoint

-- Drafts: default release = the BRT day 14 days after the window's last day,
-- at 00:00 BRT. DML on an RLS-forced table: set_config is defense in depth
-- for a runner without BYPASSRLS (CLAUDE.md §7).
DO $$
BEGIN
	PERFORM set_config('app.current_user_role', 'super_admin', true);
	UPDATE "cycles"
	SET "report_release_at" =
		(((response_window_end AT TIME ZONE 'America/Sao_Paulo')::date + 14)::timestamp
			AT TIME ZONE 'America/Sao_Paulo')
	WHERE "status" = 'draft' AND "report_release_at" IS NULL;
END;
$$;
--> statement-breakpoint

-- ===== Read gates =====
-- Member: own rows, once released.
ALTER POLICY "responses_member_own_evaluatee_select" ON "responses"
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND evaluatee_id::text = current_setting('app.current_user_id', true)
    AND EXISTS (
        SELECT 1 FROM cycles c
        WHERE c.id = responses.cycle_id
            AND (c.report_release_at IS NULL OR c.report_release_at <= now())
    )
);
--> statement-breakpoint
COMMENT ON POLICY "responses_member_own_evaluatee_select" ON "responses" IS
    'Member reads the responses about themself (M0016), once the cycle''s report_release_at has passed (M0041; NULL = released at close).';
--> statement-breakpoint
ALTER POLICY "cycle_report_meta_member_read_own" ON "cycle_report_meta"
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND evaluatee_id::text = current_setting('app.current_user_id', true)
    AND EXISTS (
        SELECT 1 FROM cycles c
        WHERE c.id = cycle_report_meta.cycle_id
            AND (c.report_release_at IS NULL OR c.report_release_at <= now())
    )
);
--> statement-breakpoint
COMMENT ON POLICY "cycle_report_meta_member_read_own" ON "cycle_report_meta" IS
    'Member reads their own report meta (M0028), once the cycle''s report_release_at has passed (M0041; NULL = released at close).';
--> statement-breakpoint

-- Admin: company rows as in M0037, except their OWN rows before the release.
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
    'Admin reads company responses (M0016), except (a) those about an evaluatee the admin rated in that cycle (M0037, docs/ANONYMITY.md §3.13) and (b) those about the admin themself before the cycle''s report_release_at (M0041, §3.15). Fail-closed without app.current_user_id.';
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
    'Admin reads the company report meta (M0033), except (a) when the admin was one of exactly 2 non-self raters of that evaluatee (M0037, docs/ANONYMITY.md §3.13) and (b) their own row before the cycle''s report_release_at (M0041, §3.15). Fail-closed without app.current_user_id.';
