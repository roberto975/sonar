-- Sonar — M0029: cycle_run_daily stops auto-activating drafts; it only CLOSES.
--
-- Bug it fixes (decision 2026-06-09): the old STEP 1 auto-activated any
-- `draft` whose response_window_start had passed. But activation is exclusively
-- the wizard's "Iniciar ciclo" (activateCycle), which expands draft_state into
-- cycle_assignments, clears draft_state, and flips status='active' +
-- response_window_start=now() ATOMICALLY. So a `draft` row is ALWAYS
-- wizard-incomplete, and STEP 1 could only ever hit one of two broken cases:
--   1. populated draft_state → UPDATE status='active' violates
--      cycles_draft_state_empty_when_active → the whole cycle_run_daily()
--      transaction aborts (no closes, and the cron route's closing shuffle
--      never runs either). A single stuck draft breaks the daily cron.
--   2. empty draft_state (a freshly-created draft) → activates into an `active`
--      cycle with NO assignments (the wizard inserts them) — a broken, empty
--      cycle, silently.
-- STEP 1 dates back to when a cycle's response window could start on a FUTURE
-- date — the cron activated the cycle when that date arrived. Locking the
-- response_window_start to now() at activation removed future-start, which
-- orphaned STEP 1. Activation stays wizard-only; the cron only closes.

CREATE OR REPLACE FUNCTION cycle_run_daily()
RETURNS json
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_closed_count int := 0;
    v_now timestamptz := now();
BEGIN
    -- NO draft activation here (M0029). Activation is wizard-only — see the
    -- migration header. Auto-activating a draft would either crash on
    -- cycles_draft_state_empty_when_active or yield a broken assignment-less
    -- active cycle.

    -- Close actives whose response_window_end has passed. The cron route runs
    -- this, then the Node closing shuffle drains the just-closed cycles'
    -- buffers in the same transaction (src/app/api/cron/daily/route.ts).
    WITH closed AS (
        UPDATE cycles
        SET status = 'closed', updated_at = v_now
        WHERE status = 'active' AND response_window_end <= v_now
        RETURNING id
    )
    SELECT count(*) INTO v_closed_count FROM closed;

    RETURN json_build_object(
        'timestamp', v_now,
        'closed_cycles', v_closed_count
    );
END;
$$;--> statement-breakpoint

COMMENT ON FUNCTION cycle_run_daily() IS
    'Daily cron lifecycle: closes actives past response_window_end. SECURITY INVOKER. M0029: draft auto-activation removed — activation is exclusively the wizard (activateCycle); the cron only closes. M0023 had already moved the shuffle to the Node worker. Returns {timestamp, closed_cycles}.';
