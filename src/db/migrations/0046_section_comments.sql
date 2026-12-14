-- Sonar — M0046: a comment at the end of each section (board request
-- 14/12/2026, item 3; decision in CLAUDE.md §6). PRIVACY-CRITICAL
-- (docs/ANONYMITY.md §3.1, §3.4, §3.9).
--
-- The board asked for a comment field at the end of every section of the
-- questionnaire, about the section as a whole, that a cycle may make
-- required. The per-question comment and its own toggle
-- (cycles.comments_required) stay as they are.
--
-- Where the text goes: the SAME two tables that hold the question answers.
-- A row of `pending_submissions` or `responses` is now one of two shapes:
--   - a question answer: snapshot_question_id + score (+ optional comment);
--   - a section comment: snapshot_section_id + comment, no score.
-- One CHECK per table admits exactly these two.
--
-- Why not tables of their own: who may read what was said about an
-- evaluatee is decided by the policies on `responses`, changed five times
-- so far (M0037, M0041, M0042, M0043, M0045). A second table would need
-- the same policies kept in step forever, and a reader rule applied to one
-- and forgotten in the other would be a leak. In the same table, a section
-- comment gets by construction what a question answer has: no evaluator
-- id, the DATE-only stamp, the INSERT-only buffer, immutability, the
-- post-grouping role written at close, and every reader rule.
--
-- What this migration changes:
-- 1. cycles.section_comments ('off' | 'optional' | 'required'). Cycles
--    already active or closed get 'off': their respondents never see the
--    form change. Drafts and new cycles get 'optional'.
-- 2. pending_submissions and responses: snapshot_question_id and score
--    become nullable, snapshot_section_id is added (FK to the immutable
--    snapshot, ON DELETE CASCADE like the question), plus the shape CHECK
--    and an index for the cascade.
--
-- ADDITIVE: the deployed code only writes question answers, which the
-- CHECK admits, and reads rows that all have a question and a score until
-- the response screen starts sending section comments (a later PR). No
-- policy, grant or trigger changes: the existing ones cover the new shape.
-- No SECURITY DEFINER (still 5).

-- ===== 1. The cycle's setting =====
-- Added with 'off' so every existing cycle takes it; the default for new
-- rows becomes 'optional' right after.
ALTER TABLE "cycles" ADD COLUMN "section_comments" text DEFAULT 'off' NOT NULL;
--> statement-breakpoint
ALTER TABLE "cycles" ADD CONSTRAINT "cycles_section_comments_valid" CHECK ("cycles"."section_comments" IN ('off', 'optional', 'required'));
--> statement-breakpoint

-- Drafts have not started: they follow the new default. DML on an
-- RLS-forced table: set_config is defense in depth for a runner without
-- BYPASSRLS (CLAUDE.md §7).
DO $$
BEGIN
    PERFORM set_config('app.current_user_role', 'super_admin', true);
    UPDATE cycles SET section_comments = 'optional' WHERE status = 'draft';
END;
$$;
--> statement-breakpoint
ALTER TABLE "cycles" ALTER COLUMN "section_comments" SET DEFAULT 'optional';
--> statement-breakpoint

-- ===== 2. The two shapes of an answer row =====
ALTER TABLE "pending_submissions" ALTER COLUMN "snapshot_question_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "pending_submissions" ALTER COLUMN "score" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "responses" ALTER COLUMN "snapshot_question_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "responses" ALTER COLUMN "score" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "pending_submissions" ADD COLUMN "snapshot_section_id" uuid;
--> statement-breakpoint
ALTER TABLE "responses" ADD COLUMN "snapshot_section_id" uuid;
--> statement-breakpoint
ALTER TABLE "pending_submissions" ADD CONSTRAINT "pending_submissions_snapshot_section_id_cycle_snapshot_sections_id_fk" FOREIGN KEY ("snapshot_section_id") REFERENCES "public"."cycle_snapshot_sections"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "responses" ADD CONSTRAINT "responses_snapshot_section_id_cycle_snapshot_sections_id_fk" FOREIGN KEY ("snapshot_section_id") REFERENCES "public"."cycle_snapshot_sections"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "pending_submissions_snapshot_section_id_idx" ON "pending_submissions" USING btree ("snapshot_section_id");
--> statement-breakpoint
CREATE INDEX "responses_snapshot_section_id_idx" ON "responses" USING btree ("snapshot_section_id");
--> statement-breakpoint

-- Exactly one of the two shapes. Every existing row is a question answer
-- with a score, so both constraints validate against the data in place.
ALTER TABLE "pending_submissions" ADD CONSTRAINT "pending_submissions_question_or_section" CHECK (("pending_submissions"."snapshot_question_id" IS NOT NULL AND "pending_submissions"."snapshot_section_id" IS NULL AND "pending_submissions"."score" IS NOT NULL)
          OR ("pending_submissions"."snapshot_question_id" IS NULL AND "pending_submissions"."snapshot_section_id" IS NOT NULL AND "pending_submissions"."score" IS NULL
              AND "pending_submissions"."comment" IS NOT NULL AND length(trim("pending_submissions"."comment")) > 0));
--> statement-breakpoint
ALTER TABLE "responses" ADD CONSTRAINT "responses_question_or_section" CHECK (("responses"."snapshot_question_id" IS NOT NULL AND "responses"."snapshot_section_id" IS NULL AND "responses"."score" IS NOT NULL)
          OR ("responses"."snapshot_question_id" IS NULL AND "responses"."snapshot_section_id" IS NOT NULL AND "responses"."score" IS NULL
              AND "responses"."comment" IS NOT NULL AND length(trim("responses"."comment")) > 0));
--> statement-breakpoint

-- ===== Comments =====
COMMENT ON COLUMN "cycles"."section_comments" IS
  'The comment field at the end of each section (M0046): off (no field; every cycle started before M0046), optional (the default) or required. Independent of comments_required, which is about the per-question comment.';
--> statement-breakpoint
COMMENT ON COLUMN "pending_submissions"."snapshot_section_id" IS
  'Set on a section comment (M0046): the section the text is about, in the cycle''s immutable snapshot. NULL on a question answer. See pending_submissions_question_or_section.';
--> statement-breakpoint
COMMENT ON COLUMN "responses"."snapshot_section_id" IS
  'Set on a section comment (M0046): the section the text is about, in the cycle''s immutable snapshot. NULL on a question answer. A section comment carries no score and is read under the same policies as every other row of this table. See responses_question_or_section.';
--> statement-breakpoint
COMMENT ON CONSTRAINT "pending_submissions_question_or_section" ON "pending_submissions" IS
  'A row is a question answer (question + score, comment optional) or a section comment (section + non-empty comment, no score). Never half of each. M0046.';
--> statement-breakpoint
COMMENT ON CONSTRAINT "responses_question_or_section" ON "responses" IS
  'A row is a question answer (question + score, comment optional) or a section comment (section + non-empty comment, no score). Never half of each. M0046.';
