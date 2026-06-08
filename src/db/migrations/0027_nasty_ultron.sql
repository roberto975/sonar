-- Sonar — M0027: cycles.last_reminded_at (reminder cron throttle).
--
-- The daily cron (/api/cron/daily) emails the pending evaluators of each
-- active cycle and stamps this column with now(). It reminds a cycle when
-- COALESCE(last_reminded_at, activated_at) is older than the cadence (3 days)
-- — so the first nudge lands ~3 days after activation, and subsequent ones
-- every ~3 days, without seeding this at activation. NULL = never reminded.
--
-- Throttle lives on cycles (one timestamp per cycle), NOT on cycle_assignments:
-- all of a cycle's evaluators share the same window, and writing a per-cycle
-- column avoids the cycle_assignments member/status update guards (M0016) that
-- lock assignments after activation. Written by the super_admin cron only — a
-- plain non-status UPDATE, so it fires no cycles status trigger. No RLS/grant
-- change (cycles already grants UPDATE to sonar_app; super_admin policy admits
-- the cron).

ALTER TABLE "cycles" ADD COLUMN "last_reminded_at" timestamp with time zone;--> statement-breakpoint

COMMENT ON COLUMN "cycles"."last_reminded_at" IS
    'Reminder cron throttle (M0027). NULL until the daily cron first emails this cycle''s pending evaluators, then set to now() each reminder. The cron reminds when COALESCE(last_reminded_at, activated_at) <= now() - 3 days. Written by the super_admin cron only; see src/lib/cycles/dispatch-reminders.ts.';
