-- Sonar — M0023: retire the SQL shuffle/cascade; the Node worker takes over.
--
-- Option 1 (decision 2026-06-02): the class-grouping cascade now lives ONLY
-- in TypeScript (src/lib/anonymity/grouping.ts `simulateGrouping` + the
-- response-planning + shuffle worker), so the wizard preview, the shuffle
-- worker, and the report can never diverge again. The SQL re-implementation
-- had diverged from docs/ANONYMITY.md §3.5 and is removed here.
--
--   1) cycle_run_daily() loses STEP 2 (the shuffle). It now only activates
--      due drafts and closes due cycles. The cron route
--      (src/app/api/cron/daily/route.ts) calls runDailyShuffle (Node) and
--      then this function, in one super_admin transaction.
--   2) shuffle_pending_to_responses() and compute_cascade_for_evaluatee()
--      are dropped.
--
-- All three functions were SECURITY INVOKER — the "4 doors" SECURITY DEFINER
-- count (ANONYMITY.md §3.8.1) is unchanged.
--
-- NOTE(roberto, db:check): scripts/check-db.mjs still references the two
-- dropped functions in its M0017 structural + behavioral checks. db:check is
-- out of CI and un-runnable on the single Neon branch today; update it
-- alongside the sonar-dev/sonar-prod split (TODO.md). Do NOT run db:check
-- against a branch that has this migration applied until then.

CREATE OR REPLACE FUNCTION cycle_run_daily()
RETURNS json
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_activated_count int := 0;
    v_closed_count int := 0;
    v_now timestamptz := now();
BEGIN
    -- STEP 1: activate drafts whose response_window_start has arrived. The
    -- AFTER UPDATE trigger trg_cycles_create_snapshot_on_activate fires for
    -- each transitioned row, creating the snapshot + self assignments.
    WITH activated AS (
        UPDATE cycles
        SET status = 'active', updated_at = v_now
        WHERE status = 'draft' AND response_window_start <= v_now
        RETURNING id
    )
    SELECT count(*) INTO v_activated_count FROM activated;

    -- STEP 2 (shuffle pending → responses) MOVED to the Node worker
    -- (src/lib/anonymity/shuffle.ts runDailyShuffle), called by the cron
    -- route BEFORE this function. See the M0023 header.

    -- STEP 3: close actives whose response_window_end has passed.
    WITH closed AS (
        UPDATE cycles
        SET status = 'closed', updated_at = v_now
        WHERE status = 'active' AND response_window_end <= v_now
        RETURNING id
    )
    SELECT count(*) INTO v_closed_count FROM closed;

    RETURN json_build_object(
        'timestamp', v_now,
        'activated_cycles', v_activated_count,
        'closed_cycles', v_closed_count
    );
END;
$$;--> statement-breakpoint

DROP FUNCTION IF EXISTS shuffle_pending_to_responses();--> statement-breakpoint

DROP FUNCTION IF EXISTS compute_cascade_for_evaluatee(uuid, uuid);--> statement-breakpoint

COMMENT ON FUNCTION cycle_run_daily() IS
    'Daily cron lifecycle: activates drafts whose response_window_start has arrived (firing the snapshot trigger) and closes actives past response_window_end. SECURITY INVOKER. M0023: STEP 2 (shuffle) removed — the shuffle is now the Node worker src/lib/anonymity/shuffle.ts, called by /api/cron/daily before this function. Returns {timestamp, activated_cycles, closed_cycles}.';
