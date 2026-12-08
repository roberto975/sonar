-- Sonar — M0038: the self-assessment is identified (board request 07/12/2026,
-- item 6; docs/ANONYMITY.md §3.14).
--
-- The self-assessment screen used to show the same anonymity notice as every
-- other evaluation, which is false for it: the evaluatee is its only possible
-- author. From now on the screen says the self-assessment is identified, and
-- its comments enter the report for every reader (evaluatee, feedback owner,
-- administration). Self scores were already shown to those readers.
--
-- Cycles created before this migration were answered under the anonymity
-- notice. Their self comments must keep reaching only the evaluatee, so each
-- cycle records which notice its respondents saw:
--   - existing active/closed cycles → false (old notice; comments stay
--     with the evaluatee);
--   - drafts → true (nobody has answered yet; respondents will see the new
--     notice);
--   - every cycle created from now on → true (column default).
--
-- The flag never changes after that (trigger below). Flipping an old cycle to
-- true would expose comments written under the anonymity notice, so the
-- guarantee holds against any role, operators included: changing it takes a
-- new, reviewed migration.

-- 1. Existing rows get false, then the default becomes true for new rows.
ALTER TABLE "cycles" ADD COLUMN "self_assessment_disclosed" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "cycles" ALTER COLUMN "self_assessment_disclosed" SET DEFAULT true;
--> statement-breakpoint
COMMENT ON COLUMN "cycles"."self_assessment_disclosed" IS
  'TRUE: respondents were told the self-assessment is identified; self comments go into the report for every reader. FALSE: cycle created before M0038, answered under the anonymity notice; self comments reach only the evaluatee. Immutable (trigger trg_cycles_00_self_assessment_disclosed_fixed). M0038.';
--> statement-breakpoint

-- 2. Drafts have no answers yet: they get the new notice. DML on an
-- RLS-forced table: set_config is defense in depth for a runner without
-- BYPASSRLS (CLAUDE.md §7), inside one DO block so the local var survives.
DO $$
BEGIN
	PERFORM set_config('app.current_user_role', 'super_admin', true);
	UPDATE "cycles"
	SET "self_assessment_disclosed" = true
	WHERE "status" = 'draft';
END;
$$;
--> statement-breakpoint

-- 3. Fixed from creation on. Created AFTER the draft backfill above.
CREATE OR REPLACE FUNCTION cycles_self_assessment_disclosed_fixed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.self_assessment_disclosed IS DISTINCT FROM OLD.self_assessment_disclosed THEN
        RAISE EXCEPTION
            'Cycle %: self_assessment_disclosed is fixed at creation (M0038). Its respondents answered under the notice it records.',
            NEW.id;
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint
COMMENT ON FUNCTION cycles_self_assessment_disclosed_fixed() IS
  'BEFORE UPDATE OF self_assessment_disclosed on cycles: rejects any change. The flag records which notice the respondents saw (identified vs anonymous self-assessment); flipping it would expose or hide comments against that notice. SECURITY INVOKER. M0038.';
--> statement-breakpoint
CREATE TRIGGER trg_cycles_00_self_assessment_disclosed_fixed
    BEFORE UPDATE OF self_assessment_disclosed ON "cycles"
    FOR EACH ROW
    EXECUTE FUNCTION cycles_self_assessment_disclosed_fixed();
