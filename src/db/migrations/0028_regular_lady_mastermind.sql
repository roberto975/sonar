CREATE TABLE "cycle_report_meta" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cycle_id" uuid NOT NULL,
	"evaluatee_id" uuid NOT NULL,
	"non_self_respondent_count" integer NOT NULL,
	"final_score" numeric(5, 2),
	"final_score_self" numeric(5, 2),
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cycle_report_meta_cycle_evaluatee_unique" UNIQUE("cycle_id","evaluatee_id"),
	CONSTRAINT "cycle_report_meta_non_self_count_non_negative" CHECK ("cycle_report_meta"."non_self_respondent_count" >= 0),
	CONSTRAINT "cycle_report_meta_final_score_range" CHECK (("cycle_report_meta"."final_score" IS NULL OR ("cycle_report_meta"."final_score" >= 0 AND "cycle_report_meta"."final_score" <= 100))
          AND ("cycle_report_meta"."final_score_self" IS NULL OR ("cycle_report_meta"."final_score_self" >= 0 AND "cycle_report_meta"."final_score_self" <= 100)))
);
--> statement-breakpoint
ALTER TABLE "cycle_report_meta" ADD CONSTRAINT "cycle_report_meta_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_report_meta" ADD CONSTRAINT "cycle_report_meta_evaluatee_id_users_id_fk" FOREIGN KEY ("evaluatee_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint

-- ===== M0028: RLS for cycle_report_meta =====
-- Per-evaluatee report aggregates written by the closing shuffle worker.
-- Holds ONLY counts + scores — never per-evaluator data (who responded).

ALTER TABLE "cycle_report_meta" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cycle_report_meta" FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- super_admin: full access. The closing shuffle worker writes here under the
-- super_admin context (DB role sonar_app, RLS-gated — no BYPASSRLS).
CREATE POLICY "cycle_report_meta_super_admin_all" ON "cycle_report_meta"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');--> statement-breakpoint

-- member: read OWN report meta only (evaluatee = self). SELECT only — the
-- member never writes here.
CREATE POLICY "cycle_report_meta_member_read_own" ON "cycle_report_meta"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND evaluatee_id::text = current_setting('app.current_user_id', true)
);--> statement-breakpoint

-- NOTE: NO admin policy by design. final_score is report CONTENT, and admin V1
-- sees completion status only, never content (PRODUCT §2). Admin SELECT here
-- fails closed (no policy admits the row) — same fail-closed pattern as the
-- responses admin-mutation gap.

GRANT SELECT, INSERT, UPDATE, DELETE ON "cycle_report_meta" TO sonar_app;