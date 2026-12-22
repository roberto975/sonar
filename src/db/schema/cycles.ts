/**
 * Sonar — cycles table.
 *
 * One row per 360 evaluation cycle. Tenant-scoped via `company_id`.
 * The cycle is the top-level container for an evaluation campaign —
 * everything below (assignments, pending submissions, responses,
 * snapshots) hangs off it.
 *
 * State machine (PRODUCT.md §3.10): `draft` → `active` → `closed`.
 * Transitions are irreversible and enforced by trigger
 * `cycles_validate_status_transition` (M0015) — the CHECK constraint
 * only validates that `status` is one of the three values; the
 * trigger validates that any transition is one of the allowed pairs.
 * Direct draft→closed or active→draft are rejected loud.
 *
 * Date model — TWO periods (PRODUCT.md §3.10):
 *   - `evaluation_period_start/end`: the window the responses REFLECT
 *     ON ("avalie a Carla considerando o período de…"). Stored as
 *     `timestamp with time zone` even though it represents whole-day
 *     calendar dates — the type is uniform, the UI normalizes input.
 *   - `response_window_start/end`: when respondents MAY actually
 *     SUBMIT. Must start at-or-after `evaluation_period_end`
 *     (constraint cycles_response_after_evaluation) — you cannot
 *     answer "about Q1 2026" before Q1 has ended.
 *
 * Transition timestamps (`activated_at`, `closed_at`) are filled
 * automatically by the BEFORE UPDATE trigger
 * `cycles_set_transition_timestamps` (M0015) when status moves
 * forward. They are NULLable only while status='draft' or
 * status='active' respectively — the CHECK constraints
 * `cycles_activated_at_consistent` / `cycles_closed_at_consistent`
 * enforce this.
 *
 * `comments_required` (PRODUCT.md §3.5, decision C1): cycle-level
 * global flag. When true, the response screen makes the comment
 * textarea required for every question that has
 * `questions.supports_comment = true`. When false, comments are
 * optional. This is independent of the per-question
 * `supports_comment` flag from M0014: a cycle with
 * `comments_required=true` still respects `supports_comment=false`
 * questions (those never render a textarea regardless).
 *
 * `section_comments` (M0046, board request 14/12/2026): whether each
 * section of the questionnaire ends with a comment field, about the
 * section as a whole. 'off': no field (every cycle started before M0046;
 * respondents of a running cycle never see the form change under them).
 * 'optional': the field is there and may stay empty (the default for new
 * cycles). 'required': the response screen and the server require it.
 * Independent of `comments_required`, which is about the per-question
 * comment. The answers are stored next to the question answers, in the
 * same tables and under the same rules (pending_submissions.ts,
 * responses.ts).
 *
 * `has_self_assessment` (M0016): cycle-level toggle for whether
 * self-evaluation rows are auto-generated at activation. Default
 * `true`. When the cycle transitions draft → active,
 * `populate_cycle_self_assignments` (called from
 * trigger_create_cycle_snapshot) inserts one `cycle_assignments`
 * row per evaluatee with `evaluator_id = evaluatee_id` and the
 * 'self' role category — provided this flag is true. When false,
 * the populate function exits early and any manual attempt to
 * insert a self-pair (`evaluator_id = evaluatee_id`) is rejected
 * by the validate_cycle_assignment trigger. The decision is
 * cycle-scoped (some campaigns drop self; others keep it).
 *
 * Answer scale (M0026): `scale_id` is the admin's DRAFT-time selection — a
 * live FK into the per-company `scales` catalog (M0025), ON DELETE RESTRICT.
 * At activation the BEFORE-UPDATE trigger `freeze_cycle_scale_on_activate`
 * copies the chosen scale's `name` + 5 `labels` into the frozen columns
 * `scale_name` / `scale_labels`, so editing or archiving the catalog scale
 * afterwards never retro-changes this cycle (same freeze rationale as the
 * cycle_snapshot_* tables — the response screen and reports read the FROZEN
 * columns, never the live catalog). The freeze runs in a BEFORE trigger (not
 * create_cycle_snapshot, which is AFTER) because the CHECK
 * `cycles_scale_frozen_when_active` is evaluated before AFTER-triggers fire;
 * the trigger also requires the scale's company_id to match the cycle's, so
 * the super_admin cron can never freeze another tenant's scale. Both frozen
 * columns are NULL while draft and NOT NULL once active/closed.
 *
 * Lifecycle: ACTIVATION is the wizard's "Iniciar ciclo" (activateCycle)
 * only — NOT the cron. M0029 removed draft auto-activation from
 * `cycle_run_daily()` because a `draft` is always wizard-incomplete
 * (auto-activating it crashed on cycles_draft_state_empty_when_active or
 * produced an assignment-less active cycle). STEP 1 dated to when a cycle's
 * response window could start on a FUTURE date (the cron activated it then);
 * locking response_window_start to now() at activation orphaned it. The daily
 * cron now only CLOSES actives past response_window_end; the Node closing
 * shuffle (src/lib/anonymity/shuffle.ts) then drains the buffer — one cron
 * transaction.
 *
 * RLS triplet (super_admin/admin/member) with FORCE. Member SELECT
 * is additionally filtered to `status IN ('active', 'closed')` —
 * drafts are admin-only by design (member has no reason to see them
 * and a draft listing would imply work that hasn't started). Created
 * by admin or super_admin (no member INSERT policy).
 *
 * No is_active soft-delete: cycles live in their final state forever
 * (closed). A "deleted" cycle would destroy the historical record;
 * super_admin CAN hard-delete for cleanup (cleanup of test data in
 * dev/staging), and ON DELETE CASCADE then propagates to assignments
 * + snapshots (the reject trigger on snapshot tables has a
 * super_admin bypass exactly for this — see M0015 SQL header).
 */

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { companies } from "./companies";
import { scales } from "./scales";

export const cycles = pgTable(
  "cycles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    // State machine. CHECK validates the value; trigger validates
    // the transition between values (M0015 SQL).
    status: text("status").notNull().default("draft"),

    // What window the responses reflect on (admin-facing semantic
    // date). Stored as timestamptz for column uniformity; the UI
    // treats them as whole-day calendar dates.
    evaluationPeriodStart: timestamp("evaluation_period_start", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    evaluationPeriodEnd: timestamp("evaluation_period_end", {
      withTimezone: true,
      mode: "date",
    }).notNull(),

    // When respondents may actually submit. Must start at-or-after
    // evaluation_period_end.
    responseWindowStart: timestamp("response_window_start", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    responseWindowEnd: timestamp("response_window_end", {
      withTimezone: true,
      mode: "date",
    }).notNull(),

    // Cycle-level global "comment required" toggle. See header.
    commentsRequired: boolean("comments_required").notNull().default(false),
    // The comment field at the end of each section (M0046): 'off' |
    // 'optional' | 'required'. See header.
    sectionComments: text("section_comments").notNull().default("optional"),
    // Cycle-level toggle for auto-generation of self-evaluation
    // assignments at activation (M0016). See header.
    hasSelfAssessment: boolean("has_self_assessment").notNull().default(true),
    // Self-assessment disclosure (M0038, docs/ANONYMITY.md §3.14). TRUE: the
    // respondent was told the self-assessment is identified, so its comments
    // go into the report for every reader. FALSE: cycles created before
    // M0038, whose self-assessments were written under the anonymity notice;
    // their self comments reach only the evaluatee. Fixed at creation by the
    // trigger trg_cycles_00_self_assessment_disclosed_fixed: flipping an old
    // cycle to TRUE would expose comments written under that notice.
    selfAssessmentDisclosed: boolean("self_assessment_disclosed")
      .notNull()
      .default(true),

    // Answer scale (M0026). See header. `scale_id` is the draft-time
    // selection (live FK into scales). `scale_name` / `scale_labels` are
    // frozen from the chosen scale at activation by the BEFORE-UPDATE
    // trigger freeze_cycle_scale_on_activate — NULL while draft, NOT NULL
    // once active/closed (made structural by the manual CHECK
    // cycles_scale_frozen_when_active, which is function-based and so lives
    // in the M0026 migration SQL rather than here).
    scaleId: uuid("scale_id").references(() => scales.id, {
      onDelete: "restrict",
    }),
    scaleName: text("scale_name"),
    scaleLabels: text("scale_labels").array(),

    // Transition timestamps. NULL while in the predecessor state;
    // auto-filled by the BEFORE UPDATE trigger when status moves
    // forward. CHECK constraints below ensure NOT NULL once the
    // state has been entered.
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),

    // Reminder throttle (M0027). NULL until the daily cron first emails this
    // cycle's pending evaluators; then set to now() each time it reminds. The
    // cron reminds when COALESCE(last_reminded_at, activated_at) is older than
    // the cadence (3 days), so the first nudge lands ~3 days after activation
    // without seeding this at activation time. Written by the super_admin cron
    // only (src/lib/cycles/dispatch-reminders.ts) — a plain non-status UPDATE,
    // so it fires no cycles status trigger.
    lastRemindedAt: timestamp("last_reminded_at", { withTimezone: true }),

    // Results-email idempotency (M0035). NULL until the "ciclo encerrado /
    // resultados" email batch for this cycle's EVALUATEES has been
    // dispatched; then set to now(). Both close paths converge on the same
    // picker (status='closed' AND results_notified_at IS NULL): the manual
    // close dispatches immediately, and the daily cron is the retry/backstop
    // — a cycle whose dispatch crashed mid-way is picked up again next run.
    // Marked after the attempt (partial send failures are logged as counts,
    // not retried per-recipient — same philosophy as invitations). Plain
    // non-status UPDATE, fires no status trigger.
    resultsNotifiedAt: timestamp("results_notified_at", { withTimezone: true }),

    // Report release (M0041, board item 1a). Until this instant only the
    // administration (and, from PR 12, the feedback owner) reads the
    // reports; the evaluatee reads theirs from it on. Chosen in Tela 1:
    // default window end + 14 days, at least the day after the window
    // ends (CHECK cycles_report_release_after_window), stored as 00:00 BRT
    // of the chosen day. NULL = cycles created before M0041: released at
    // close, as before. Checked at READ time (RLS on responses and
    // cycle_report_meta + getReportStatus), never by the cron, so the
    // release happens on time even if the cron fails.
    reportReleaseAt: timestamp("report_release_at", {
      withTimezone: true,
      mode: "date",
    }),
    // When the "cycle closed, your result comes out on DD/MM" e-mail went
    // to the evaluatees (M0041). Same idempotency pattern as
    // results_notified_at: the manual close sends at once, the daily cron
    // is the backstop. Only for cycles with a future report_release_at.
    closeNoticeSentAt: timestamp("close_notice_sent_at", {
      withTimezone: true,
    }),
    // Feedback-owner reminder throttle (M0047, board request 21/12/2026).
    // NULL until the 08:00 BRT cron first reminds this cycle's feedback
    // owners that they still have someone to release; then set to now()
    // each time. The cron only runs the cycle on the three days before
    // report_release_at and skips it when this already falls on today's
    // BRT day, so a retried or repeated run never sends twice in a day.
    // Written by the super_admin cron only; a plain non-status UPDATE.
    lastFeedbackReminderAt: timestamp("last_feedback_reminder_at", {
      withTimezone: true,
    }),

    // Wizard scratch space (M0020). While status='draft', the admin
    // wizard incrementally writes evaluatees / participating
    // categories / template-per-evaluatee / respondents-per-evaluatee
    // here — none of these slot into cycle_assignments cleanly until
    // the whole picture is complete, because that table has
    // NOT NULL FKs and the validate_cycle_assignment trigger needs
    // every row internally consistent. On activation (draft → active),
    // activateCycle expands the JSON into real cycle_assignments rows
    // and clears the field — the CHECK constraint
    // `cycles_draft_state_empty_when_active` makes the cleared state
    // structural, not a convention. Shape is documented in
    // src/app/admin/ciclos/schema.ts (DraftStateSchema).
    draftState: jsonb("draft_state")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // Status must be one of the three values. The transition is
    // additionally validated by trigger validate_cycle_status_transition.
    check(
      "cycles_status_valid",
      sql`${table.status} IN ('draft', 'active', 'closed')`,
    ),
    check(
      "cycles_section_comments_valid",
      sql`${table.sectionComments} IN ('off', 'optional', 'required')`,
    ),
    // evaluation_period bounds.
    check(
      "cycles_evaluation_period_ordered",
      sql`${table.evaluationPeriodStart} < ${table.evaluationPeriodEnd}`,
    ),
    // response_window bounds.
    check(
      "cycles_response_window_ordered",
      sql`${table.responseWindowStart} < ${table.responseWindowEnd}`,
    ),
    // Response window starts at-or-after evaluation period ends —
    // you cannot answer "about Q1" before Q1 has ended.
    check(
      "cycles_response_after_evaluation",
      sql`${table.responseWindowStart} >= ${table.evaluationPeriodEnd}`,
    ),
    check(
      "cycles_report_release_after_window",
      sql`${table.reportReleaseAt} IS NULL OR ${table.reportReleaseAt} > ${table.responseWindowEnd}`,
    ),
    check(
      "cycles_name_not_empty",
      sql`length(trim(${table.name})) > 0`,
    ),
    // Once status has moved past draft, activated_at must be set.
    check(
      "cycles_activated_at_consistent",
      sql`(${table.status} = 'draft') OR (${table.activatedAt} IS NOT NULL)`,
    ),
    // closed_at must be set once status='closed'.
    check(
      "cycles_closed_at_consistent",
      sql`(${table.status} != 'closed') OR (${table.closedAt} IS NOT NULL)`,
    ),
    // draft_state is admin scratch space and is only meaningful while
    // status='draft'. Once the cycle activates, the source of truth
    // moves to cycle_assignments + cycle_snapshot_* and draft_state
    // is cleared. The CHECK makes the cleared state structural so a
    // stale JSON blob cannot survive past activation (which would
    // otherwise drift from cycle_assignments without anyone noticing).
    check(
      "cycles_draft_state_empty_when_active",
      sql`(${table.status} = 'draft') OR (${table.draftState} = '{}'::jsonb)`,
    ),
    // Hot path: per-company cycle listing.
    index("cycles_company_id_idx").on(table.companyId),
    // Hot path: cron orchestrator filters by status.
    index("cycles_status_idx").on(table.status),
    // Hot path: cron orchestrator filters by response_window_start
    // (activate readiness) and response_window_end (close readiness).
    index("cycles_response_window_start_idx").on(
      table.responseWindowStart,
    ),
    index("cycles_response_window_end_idx").on(table.responseWindowEnd),
  ],
);

export type Cycle = typeof cycles.$inferSelect;
export type NewCycle = typeof cycles.$inferInsert;
