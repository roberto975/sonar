-- Sonar — M0047: early release of a report by the feedback owner (board
-- request 21/12/2026, items 1 to 3; decisions 9 to 11 in CLAUDE.md §6).
-- PRIVACY-CRITICAL (docs/ANONYMITY.md §3.13, §3.15, §3.16).
--
-- Since M0041 the evaluatee reads their report from cycles.report_release_at
-- on. The board asked for a button: the feedback owner, once the feedback
-- conversation has happened, releases that one report before the date. The
-- date still applies to everyone the owner did not release.
--
-- What this migration changes:
-- 1. report_releases: one row per (cycle, evaluatee) the owner released.
--    APPEND-ONLY (SELECT + INSERT for sonar_app), so a release is never
--    undone or re-dated. cycles.report_release_at and cycle_evaluatees are
--    not touched.
-- 2. Who inserts: ONLY the evaluatee's feedback owner, as themself, with the
--    cycle closed and its release date still ahead. One INSERT policy for
--    admin and member owners. The super_admin context has NO insert policy:
--    the super_admin is never a feedback owner, so nothing the application
--    runs as super_admin (the crons, the close) can release a report.
-- 3. The four policies that gate the evaluatee's OWN rows on the date
--    (M0041; the admin pair last rewritten in M0045) get one more way in:
--    "or a release row exists". Everything else in them is unchanged.
-- 4. cycles.last_feedback_reminder_at: throttle of the reminder e-mail to
--    feedback owners (the 08:00 BRT cron of a later PR).
--
-- Anonymity: a release changes WHEN the evaluatee reads, never WHAT. No new
-- reader (the M0037 rule and the owner-aware quorum of M0045 are untouched)
-- and nothing about answers is stored: released_by is the feedback owner,
-- already known to everyone in the cycle, and released_at is the instant of
-- a management act, not of a response.
--
-- Without quorum there is no report, but the owner still releases: the
-- evaluatee then reads the "no report" verdict (cycle_report_meta.quorum_met
-- = false, or no meta row at all) before the date. That is why the INSERT
-- policy does not ask for a meta row.
--
-- ADDITIVE: the deployed code never writes report_releases, so the new
-- branch of the four policies is false for every row until a later PR adds
-- the button. No DML, no SECURITY DEFINER (still 5), no trigger.

CREATE TABLE "report_releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cycle_id" uuid NOT NULL,
	"evaluatee_id" uuid NOT NULL,
	"released_by" uuid NOT NULL,
	"released_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "report_releases_cycle_evaluatee_unique" UNIQUE("cycle_id","evaluatee_id"),
	CONSTRAINT "report_releases_not_by_evaluatee" CHECK ("report_releases"."released_by" <> "report_releases"."evaluatee_id")
);
--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "last_feedback_reminder_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "report_releases" ADD CONSTRAINT "report_releases_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_releases" ADD CONSTRAINT "report_releases_evaluatee_id_users_id_fk" FOREIGN KEY ("evaluatee_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_releases" ADD CONSTRAINT "report_releases_released_by_users_id_fk" FOREIGN KEY ("released_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint

-- ===== report_releases: RLS (ENABLE + FORCE) =====
ALTER TABLE "report_releases" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "report_releases" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- super_admin: reads only. The crons run in this context and need to know
-- who was already released (reminder, results e-mail). No INSERT policy on
-- purpose: see the header, item 2.
CREATE POLICY "report_releases_super_admin_select" ON "report_releases"
FOR SELECT
USING (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

-- Admin: the releases of their company's cycles (the per-owner count on the
-- cycle page), via cycle_id → cycles.company_id like cycle_evaluatees.
CREATE POLICY "report_releases_admin_company_select" ON "report_releases"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = report_releases.cycle_id
            AND cycles.company_id::text = current_setting('app.current_company_id', true)
    )
);
--> statement-breakpoint

-- Member: the row about themself (it is what opens their report early) and
-- the rows they released. Nothing else, so a member cannot list who else
-- was released.
CREATE POLICY "report_releases_member_select" ON "report_releases"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND (
        evaluatee_id::text = current_setting('app.current_user_id', true)
        OR released_by::text = current_setting('app.current_user_id', true)
    )
);
--> statement-breakpoint

-- The only way in. The acting user is the row's released_by AND the
-- evaluatee's feedback owner in that cycle; the cycle is of the acting
-- user's company, closed, and its release date is still ahead (after the
-- date the evaluatee already reads, and a row here would only blur what the
-- table means: "released before the date"). A cycle without a release date
-- (created before M0041) released at close: `> now()` is not true for NULL.
-- The subquery runs under the caller's own RLS: a member reads the
-- cycle_evaluatees rows they own (M0042) and their company's closed cycles.
CREATE POLICY "report_releases_feedback_owner_insert" ON "report_releases"
FOR INSERT
WITH CHECK (
    current_setting('app.current_user_role', true) IN ('admin', 'member')
    AND released_by::text = current_setting('app.current_user_id', true)
    AND EXISTS (
        SELECT 1
        FROM cycle_evaluatees ce
        JOIN cycles c ON c.id = ce.cycle_id
        WHERE ce.cycle_id = report_releases.cycle_id
            AND ce.evaluatee_id = report_releases.evaluatee_id
            AND ce.feedback_owner_id = report_releases.released_by
            AND c.company_id::text = current_setting('app.current_company_id', true)
            AND c.status = 'closed'
            AND c.report_release_at > now()
    )
);
--> statement-breakpoint

-- Append-only: SELECT + INSERT. ALTER DEFAULT PRIVILEGES (M0003) would grant
-- all four, so UPDATE and DELETE are revoked explicitly (CLAUDE.md §7,
-- precedent M0005). A cycle DELETE still cascades: the referential action
-- does not go through sonar_app's privileges.
GRANT SELECT, INSERT ON "report_releases" TO sonar_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON "report_releases" FROM sonar_app;
--> statement-breakpoint

-- ===== Read gates: the date has come OR the owner released =====
-- Same four policies, names and commands as M0041 (admin pair as rewritten
-- by M0045); only the release condition gains the EXISTS on report_releases.
-- Under the reader's own RLS that subquery sees the row: a member reads the
-- release about themself, an admin reads their company's.
ALTER POLICY "responses_member_own_evaluatee_select" ON "responses"
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND evaluatee_id::text = current_setting('app.current_user_id', true)
    AND (
        EXISTS (
            SELECT 1 FROM cycles c
            WHERE c.id = responses.cycle_id
                AND (c.report_release_at IS NULL OR c.report_release_at <= now())
        )
        OR EXISTS (
            SELECT 1 FROM report_releases rr
            WHERE rr.cycle_id = responses.cycle_id
                AND rr.evaluatee_id = responses.evaluatee_id
        )
    )
);
--> statement-breakpoint
ALTER POLICY "cycle_report_meta_member_read_own" ON "cycle_report_meta"
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND evaluatee_id::text = current_setting('app.current_user_id', true)
    AND (
        EXISTS (
            SELECT 1 FROM cycles c
            WHERE c.id = cycle_report_meta.cycle_id
                AND (c.report_release_at IS NULL OR c.report_release_at <= now())
        )
        OR EXISTS (
            SELECT 1 FROM report_releases rr
            WHERE rr.cycle_id = cycle_report_meta.cycle_id
                AND rr.evaluatee_id = cycle_report_meta.evaluatee_id
        )
    )
);
--> statement-breakpoint

-- Admin: company rows as in M0045, except their OWN rows before the release
-- (date or early release, now).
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
                OR EXISTS (
                    SELECT 1 FROM report_releases rr
                    WHERE rr.cycle_id = responses.cycle_id
                        AND rr.evaluatee_id = responses.evaluatee_id
                )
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
                OR EXISTS (
                    SELECT 1 FROM report_releases rr
                    WHERE rr.cycle_id = "cycle_report_meta".cycle_id
                        AND rr.evaluatee_id = "cycle_report_meta".evaluatee_id
                )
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

-- ===== Comments =====
COMMENT ON TABLE "report_releases" IS
  'One row = the feedback owner released one evaluatee''s report (or the no-report notice) before cycles.report_release_at. Changes when the evaluatee reads, never what. Append-only for sonar_app (SELECT + INSERT). INSERT only by the evaluatee''s feedback owner, cycle closed, date still ahead; no INSERT for the super_admin context. M0047.';
--> statement-breakpoint
COMMENT ON COLUMN "report_releases"."released_by" IS
  'The feedback owner who released: the acting user and cycle_evaluatees.feedback_owner_id, both required by the INSERT policy. Never the evaluatee (CHECK). M0047.';
--> statement-breakpoint
COMMENT ON COLUMN "report_releases"."released_at" IS
  'When the owner released. The instant of a management act, unrelated to when anyone answered. M0047.';
--> statement-breakpoint
COMMENT ON COLUMN "cycles"."last_feedback_reminder_at" IS
  'When the feedback owners of this cycle were last reminded that they still have someone to release. The 08:00 BRT cron runs a cycle only on the three days before report_release_at and skips it when this is already on today''s BRT day. Written by the super_admin cron only. M0047.';
--> statement-breakpoint
COMMENT ON COLUMN "cycles"."report_release_at" IS
  'When the evaluatee starts reading their report (00:00 BRT of the chosen day; after response_window_end by CHECK). Until then only the administration and the feedback owner read it, unless the owner released that evaluatee earlier (report_releases, M0047). Gated at read time by RLS on responses and cycle_report_meta. NULL = pre-M0041 cycle, released at close. M0041.';
--> statement-breakpoint
COMMENT ON POLICY "report_releases_feedback_owner_insert" ON "report_releases" IS
  'Only the evaluatee''s feedback owner, as themself (admin or member), releases: cycle of their company, closed, with report_release_at still ahead. M0047.';
--> statement-breakpoint
COMMENT ON POLICY "report_releases_member_select" ON "report_releases" IS
  'Member reads the release about themself (what opens their report early) and the releases they made as feedback owner. M0047.';
--> statement-breakpoint
COMMENT ON POLICY "report_releases_admin_company_select" ON "report_releases" IS
  'Admin reads the releases of their company''s cycles (per-owner count on the cycle page). M0047.';
--> statement-breakpoint
COMMENT ON POLICY "report_releases_super_admin_select" ON "report_releases" IS
  'super_admin context reads every release (reminder cron, results e-mail). Read-only on purpose: no INSERT policy for this role. M0047.';
--> statement-breakpoint
COMMENT ON POLICY "responses_member_own_evaluatee_select" ON "responses" IS
    'Member reads the responses about themself (M0016), once the cycle''s report_release_at has passed (M0041; NULL = released at close) or their feedback owner released them earlier (report_releases, M0047).';
--> statement-breakpoint
COMMENT ON POLICY "cycle_report_meta_member_read_own" ON "cycle_report_meta" IS
    'Member reads their own report meta (M0028), once the cycle''s report_release_at has passed (M0041; NULL = released at close) or their feedback owner released them earlier (report_releases, M0047).';
--> statement-breakpoint
COMMENT ON POLICY "responses_admin_company_select" ON "responses" IS
    'Admin reads company responses (M0016), except (a) those about an evaluatee the admin rated anonymously in that cycle (M0037, docs/ANONYMITY.md §3.13), unless the admin is that evaluatee''s feedback owner, whose own answer the closing grouping left out of the floors (M0045); and (b) those about the admin themself before the cycle''s report_release_at (M0041), unless their feedback owner released them earlier (report_releases, M0047). The identified feedback-owner evaluation of older cycles never counted as rating (M0043). Fail-closed without app.current_user_id.';
--> statement-breakpoint
COMMENT ON POLICY "cycle_report_meta_admin_read_company" ON "cycle_report_meta" IS
    'Admin reads the company report meta (M0033), except (a) when the admin was one of exactly 2 anonymous raters of that evaluatee (M0037, docs/ANONYMITY.md §3.13), unless the admin is that evaluatee''s feedback owner (M0045: with the owner among 2 respondents there is no report and no final score to subtract from); and (b) their own row before the cycle''s report_release_at (M0041), unless their feedback owner released them earlier (report_releases, M0047). Fail-closed without app.current_user_id.';
