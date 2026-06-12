ALTER TABLE "cycles" ADD COLUMN "results_notified_at" timestamp with time zone;
--> statement-breakpoint
-- M0035 — idempotency marker for the cycle-results email (PRODUCT.md §3.10,
-- decision 2026-06-12: implement the "ciclo encerrado / resultados" email).
--
-- NULL = the evaluatees of this closed cycle have not been emailed yet.
-- Both close paths converge on the same picker (status = 'closed' AND
-- results_notified_at IS NULL): the manual close dispatches immediately and
-- the daily cron is the retry/backstop. Set to now() after the attempt.
COMMENT ON COLUMN "cycles"."results_notified_at" IS
  'When the results e-mail batch for this cycle''s evaluatees was dispatched (NULL = pending). Picker: closed AND NULL. Manual close sends at once; the daily cron retries anything missed. M0035.';
--> statement-breakpoint

-- Backfill: cycles already closed before M0035 are TEST data (no real
-- company is live yet) — mark them notified so the first cron run after
-- deploy does not blast e-mails about long-dead smoke cycles. DML on an
-- RLS-forced table: set_config is defense in depth for any runner without
-- BYPASSRLS (CLAUDE.md §7 nuance — neondb_owner bypasses, restricted
-- replays do not), wrapped in one DO block so the local var survives.
DO $$
BEGIN
	PERFORM set_config('app.current_user_role', 'super_admin', true);
	UPDATE "cycles"
	SET "results_notified_at" = "closed_at"
	WHERE "status" = 'closed' AND "results_notified_at" IS NULL;
END;
$$;
