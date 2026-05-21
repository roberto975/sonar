-- ============================================================
-- M0018 — questions.display_order + 400-char text cap.
--
-- Adds an admin-defined ordering hint WITHIN each section (the
-- /admin/questions reorder arrows swap adjacent display_order values)
-- and caps question text at 400 chars (D4).
--
-- The backfill is wrapped in a DO block that first sets the session
-- role to super_admin: questions has FORCE ROW LEVEL SECURITY (scope
-- derived via section_id → sections.company_id), so without it the
-- UPDATE would be filtered to zero rows. Same set_config precedent as
-- migration 0013's per-company seed. is_local=true scopes it to this
-- migration transaction. (Today the table is empty, so the backfill is
-- a no-op, but it stays correct for any environment that has rows.)
-- ============================================================
ALTER TABLE "questions" ADD COLUMN "display_order" integer DEFAULT 100 NOT NULL;--> statement-breakpoint
DO $$
BEGIN
  PERFORM set_config('app.current_user_role', 'super_admin', true);

  WITH ordered AS (
    SELECT
      id,
      (row_number() OVER (
        PARTITION BY section_id
        ORDER BY created_at
      ) * 100)::int AS new_order
    FROM questions
  )
  UPDATE questions
  SET display_order = ordered.new_order
  FROM ordered
  WHERE questions.id = ordered.id;
END $$;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_text_max_length" CHECK (length("questions"."text") BETWEEN 1 AND 400);--> statement-breakpoint
CREATE INDEX "questions_section_id_display_order_idx" ON "questions" USING btree ("section_id","display_order");
