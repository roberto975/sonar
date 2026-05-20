-- Migration 0016 — M0017 pending_submissions + responses + shuffle worker
--                   with hybrid cascade. Closes Sprint 1 dia 3.
--
-- Context:
--   - docs/PRODUCT.md §1, §3.5, §3.6, §3.10, §3.11.
--   - docs/ANONYMITY.md §3.5 (hybrid cascade ≥3), §3.9 (submission
--     pipeline), §3.10 (cron shuffle), §3.11 (buffer attack
--     mitigation).
--   - CLAUDE.md §7 (RLS ENABLE + FORCE; SECURITY DEFINER fenced
--     at 4 — every new function here is SECURITY INVOKER).
--
-- TABLES CREATED:
--   1. pending_submissions — temporary buffer (TTL ≤ 24h cleared
--      by shuffle). No evaluator_id, no assignment_id, created_at
--      is DATE (not timestamptz). RLS asymmetric: super_admin all,
--      member INSERT only (with ownership check via
--      cycle_assignments), admin and member SELECT/UPDATE/DELETE
--      have ZERO policies (fail-closed silent).
--   2. responses — immutable destination. RLS SELECT-only by role
--      (super_admin all, admin own-company, member own-as-evaluatee).
--      No UPDATE/DELETE policies for admin/member (silent fail).
--      Trigger reject_responses_mutation is defense in depth.
--
-- FUNCTIONS CREATED (all SECURITY INVOKER — 4-door invariant intact):
--   3. reject_responses_mutation() — BEFORE UPDATE/DELETE trigger.
--      Super_admin bypass for ON DELETE CASCADE from cycle cleanup.
--   4. compute_cascade_for_evaluatee(uuid, uuid) — hybrid cascade
--      algorithm. Counts come from cycle_assignments (NOT from
--      pending — see Q1 in pre-impl review). Returns TABLE
--      (original_slug, effective_slug). Algorithm:
--        (a) self always 'separate' with target_slug = 'self'
--        (b) cnt >= 3 (non-self) → 'separate' with target_slug = slug
--        (c) cnt < 3 (non-self) iteratively absorb into best
--            neighbor — order by cnt DESC, distance ASC,
--            hierarchy_level ASC. Only absorb if sum >= 3;
--            otherwise → 'general'.
--        (d) chain resolution: walk target_slug chains until stable.
--        (e) sum of 'general' bucket: if >= 2, emit each as
--            'general'; otherwise mark 'omitted' (NULL target_slug).
--   5. shuffle_pending_to_responses() — for each (cycle, evaluatee)
--      pair in pending, JOINs with cascade map, INSERTs to
--      responses with the effective slug (Fisher-Yates via
--      ORDER BY random()), and DELETEs pending in one transaction.
--      Returns json {shuffled, omitted, timestamp}.
--
-- FUNCTIONS REPLACED:
--   6. cycle_run_daily() — STEP 2 is no longer a stub; it calls
--      shuffle_pending_to_responses() and embeds the JSON result.
--
-- TRIGGERS CREATED on responses:
--   7. trg_responses_reject_update (BEFORE UPDATE)
--   8. trg_responses_reject_delete (BEFORE DELETE)

-- ----------------------------------------------------------------------
-- Drizzle-generated DDL
-- ----------------------------------------------------------------------

CREATE TABLE "pending_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cycle_id" uuid NOT NULL,
	"evaluatee_id" uuid NOT NULL,
	"snapshot_question_id" uuid NOT NULL,
	"evaluator_role_slug" text NOT NULL,
	"hierarchy_level" integer NOT NULL,
	"score" integer NOT NULL,
	"comment" text,
	"created_at" date DEFAULT now() NOT NULL,
	CONSTRAINT "pending_submissions_score_range" CHECK ("pending_submissions"."score" BETWEEN 1 AND 5),
	CONSTRAINT "pending_submissions_hierarchy_level_non_negative" CHECK ("pending_submissions"."hierarchy_level" >= 0),
	CONSTRAINT "pending_submissions_evaluator_role_slug_length" CHECK (length("pending_submissions"."evaluator_role_slug") BETWEEN 1 AND 50),
	CONSTRAINT "pending_submissions_comment_max_length" CHECK ("pending_submissions"."comment" IS NULL OR length("pending_submissions"."comment") <= 1000)
);
--> statement-breakpoint
CREATE TABLE "responses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cycle_id" uuid NOT NULL,
	"evaluatee_id" uuid NOT NULL,
	"snapshot_question_id" uuid NOT NULL,
	"evaluator_role" text NOT NULL,
	"score" integer NOT NULL,
	"comment" text,
	"inserted_at_day" date DEFAULT now() NOT NULL,
	CONSTRAINT "responses_score_range" CHECK ("responses"."score" BETWEEN 1 AND 5),
	CONSTRAINT "responses_evaluator_role_length" CHECK (length("responses"."evaluator_role") BETWEEN 1 AND 50),
	CONSTRAINT "responses_comment_max_length" CHECK ("responses"."comment" IS NULL OR length("responses"."comment") <= 1000)
);
--> statement-breakpoint
ALTER TABLE "pending_submissions" ADD CONSTRAINT "pending_submissions_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_submissions" ADD CONSTRAINT "pending_submissions_evaluatee_id_users_id_fk" FOREIGN KEY ("evaluatee_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_submissions" ADD CONSTRAINT "pending_submissions_snapshot_question_id_cycle_snapshot_questions_id_fk" FOREIGN KEY ("snapshot_question_id") REFERENCES "public"."cycle_snapshot_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "responses" ADD CONSTRAINT "responses_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "responses" ADD CONSTRAINT "responses_evaluatee_id_users_id_fk" FOREIGN KEY ("evaluatee_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "responses" ADD CONSTRAINT "responses_snapshot_question_id_cycle_snapshot_questions_id_fk" FOREIGN KEY ("snapshot_question_id") REFERENCES "public"."cycle_snapshot_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pending_submissions_cycle_evaluatee_idx" ON "pending_submissions" USING btree ("cycle_id","evaluatee_id");--> statement-breakpoint
CREATE INDEX "pending_submissions_snapshot_question_id_idx" ON "pending_submissions" USING btree ("snapshot_question_id");--> statement-breakpoint
CREATE INDEX "responses_evaluatee_cycle_idx" ON "responses" USING btree ("evaluatee_id","cycle_id");--> statement-breakpoint
CREATE INDEX "responses_snapshot_question_id_idx" ON "responses" USING btree ("snapshot_question_id");--> statement-breakpoint
CREATE INDEX "responses_cycle_role_idx" ON "responses" USING btree ("cycle_id","evaluator_role");--> statement-breakpoint

-- ----------------------------------------------------------------------
-- Manual additions: functions, triggers, RLS, GRANTs, COMMENT ON
-- ----------------------------------------------------------------------

-- ===== Functions =====

-- BEFORE UPDATE/DELETE trigger on responses. Same pattern as M0015
-- reject_snapshot_mutation: super_admin bypass for ON DELETE CASCADE
-- from cycle cleanup; everyone else gets a loud RAISE. In practice,
-- the admin/member RLS policies are SELECT-only, so this trigger
-- only fires for super_admin operations — but the bypass ensures
-- cascade works, and the RAISE is defense in depth against a future
-- migration that accidentally admits non-super_admin UPDATE/DELETE.
CREATE OR REPLACE FUNCTION reject_responses_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF current_setting('app.current_user_role', true) = 'super_admin' THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    RAISE EXCEPTION
        'Responses table is immutable. Operation % rejected.',
        TG_OP;
END;
$$;
--> statement-breakpoint

-- Hybrid cascade algorithm. Counts come from cycle_assignments (Q1
-- decision in pre-impl review): is_completed=true is the source of
-- truth, not pending_submissions. This avoids the "divide by N
-- questions per template" trap when templates differ per evaluator.
--
-- Algorithm:
--   1. Insert counts grouped by role into tmp_cascade.
--   2. self always separate (target_slug = 'self').
--   3. Non-self with cnt >= 3: separate (target_slug = own slug).
--   4. Iteratively process weak categories (cnt < 3, status='pending'):
--      Pick the weakest (smallest cnt, then smallest level). Find
--      the best neighbor by (cnt DESC, distance ASC, level ASC).
--      If neighbor.cnt + weakest.cnt >= 3, absorb (target =
--      neighbor); else → 'general'.
--   5. Chain resolution: walk target_slug chains until stable
--      (A → B → C becomes A → C).
--   6. General threshold: sum of original_cnt where status='general'.
--      If >= 2 → emit as 'general'; else → 'omitted' (NULL).
--   7. Return (original_slug, effective_slug) — excludes 'omitted'.
CREATE OR REPLACE FUNCTION compute_cascade_for_evaluatee(
    p_cycle_id uuid,
    p_evaluatee_id uuid
)
RETURNS TABLE (original_slug text, effective_slug text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_current_slug text;
    v_current_level int;
    v_current_cnt int;
    v_neighbor_slug text;
    v_neighbor_cnt int;
    v_combined int;
    v_updated int;
    v_general_total int;
BEGIN
    CREATE TEMP TABLE IF NOT EXISTS tmp_cascade (
        slug text PRIMARY KEY,
        hierarchy_level int NOT NULL,
        cnt int NOT NULL,
        original_cnt int NOT NULL,
        status text NOT NULL,
        target_slug text
    ) ON COMMIT DROP;
    TRUNCATE tmp_cascade;

    -- 1. Initial counts from cycle_assignments (is_completed=true)
    INSERT INTO tmp_cascade
        (slug, hierarchy_level, cnt, original_cnt, status, target_slug)
    SELECT
        erc.slug,
        erc.hierarchy_level,
        count(*)::int,
        count(*)::int,
        'pending',
        NULL
    FROM cycle_assignments ca
    INNER JOIN evaluator_role_categories erc
        ON erc.id = ca.evaluator_role_category_id
    WHERE ca.cycle_id = p_cycle_id
        AND ca.evaluatee_id = p_evaluatee_id
        AND ca.is_completed = true
    GROUP BY erc.slug, erc.hierarchy_level;

    -- 2. self always separate
    UPDATE tmp_cascade
    SET status = 'separate', target_slug = slug
    WHERE slug = 'self';

    -- 3. Strong (cnt >= 3, non-self) separate
    UPDATE tmp_cascade
    SET status = 'separate', target_slug = slug
    WHERE slug IS DISTINCT FROM 'self' AND cnt >= 3;

    -- 4. Weak processing loop (one category at a time)
    LOOP
        SELECT slug, hierarchy_level, cnt
            INTO v_current_slug, v_current_level, v_current_cnt
        FROM tmp_cascade
        WHERE status = 'pending'
            AND slug IS DISTINCT FROM 'self'
        ORDER BY cnt ASC, hierarchy_level ASC
        LIMIT 1;

        EXIT WHEN v_current_slug IS NULL;

        -- Find best candidate (cnt DESC, distance ASC, level ASC).
        -- 'absorbed' categories are excluded — their data has moved
        -- to their target, and selecting them as a destination
        -- would orphan our row.
        SELECT slug INTO v_neighbor_slug
        FROM tmp_cascade
        WHERE slug IS DISTINCT FROM 'self'
            AND slug IS DISTINCT FROM v_current_slug
            AND status IN ('separate', 'pending')
        ORDER BY
            cnt DESC,
            ABS(hierarchy_level - v_current_level) ASC,
            hierarchy_level ASC
        LIMIT 1;

        IF v_neighbor_slug IS NOT NULL THEN
            SELECT cnt INTO v_neighbor_cnt
            FROM tmp_cascade WHERE slug = v_neighbor_slug;
            v_combined := v_neighbor_cnt + v_current_cnt;

            IF v_combined >= 3 THEN
                -- Absorb: neighbor's cnt grows; weakest becomes
                -- 'absorbed' pointing at neighbor.
                UPDATE tmp_cascade
                SET cnt = v_combined,
                    status = 'separate',
                    target_slug = slug
                WHERE slug = v_neighbor_slug;

                UPDATE tmp_cascade
                SET status = 'absorbed',
                    target_slug = v_neighbor_slug
                WHERE slug = v_current_slug;

                CONTINUE;
            END IF;
        END IF;

        -- No qualifying neighbor: goto 'general'.
        UPDATE tmp_cascade
        SET status = 'general', target_slug = 'general'
        WHERE slug = v_current_slug;
    END LOOP;

    -- 5. Chain resolution: A→B→C becomes A→C, etc., until stable.
    LOOP
        WITH chains AS (
            SELECT t1.slug, t2.target_slug AS new_target
            FROM tmp_cascade t1
            INNER JOIN tmp_cascade t2 ON t1.target_slug = t2.slug
            WHERE t1.status = 'absorbed'
                AND t2.status = 'absorbed'
                AND t1.target_slug IS DISTINCT FROM t2.target_slug
        )
        UPDATE tmp_cascade
        SET target_slug = chains.new_target
        FROM chains
        WHERE tmp_cascade.slug = chains.slug;
        GET DIAGNOSTICS v_updated = ROW_COUNT;
        EXIT WHEN v_updated = 0;
    END LOOP;

    -- 6. General threshold check
    SELECT coalesce(sum(original_cnt), 0) INTO v_general_total
    FROM tmp_cascade
    WHERE status = 'general';

    IF v_general_total < 2 THEN
        UPDATE tmp_cascade
        SET status = 'omitted', target_slug = NULL
        WHERE status = 'general';
    END IF;

    -- 7. Return mapping (excludes 'omitted')
    RETURN QUERY
    SELECT t.slug, t.target_slug
    FROM tmp_cascade t
    WHERE t.target_slug IS NOT NULL;
END;
$$;
--> statement-breakpoint

-- Shuffle worker. Reads pending_submissions, applies cascade per
-- (cycle, evaluatee), INSERTs into responses in random order
-- (Fisher-Yates via ORDER BY random()), DELETEs pending. One ACID
-- transaction (inherits caller's txn from cycle_run_daily).
--
-- Returns json: {shuffled: int, omitted: int, timestamp: timestamptz}.
-- shuffled = rows actually written to responses.
-- omitted = rows discarded because cascade returned no effective
-- slug (the 'general' threshold failed, or no category had any data).
CREATE OR REPLACE FUNCTION shuffle_pending_to_responses()
RETURNS json
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_count_before int;
    v_count_inserted int;
    v_count_omitted int;
    r record;
BEGIN
    SELECT count(*) INTO v_count_before FROM pending_submissions;

    IF v_count_before = 0 THEN
        RETURN json_build_object(
            'shuffled', 0,
            'omitted', 0,
            'timestamp', now()
        );
    END IF;

    -- Stage rows with cascade applied + random sort key
    CREATE TEMP TABLE IF NOT EXISTS tmp_shuffled (
        cycle_id uuid,
        evaluatee_id uuid,
        snapshot_question_id uuid,
        evaluator_role text,
        score int,
        comment text,
        sort_key float8 NOT NULL DEFAULT random()
    ) ON COMMIT DROP;
    TRUNCATE tmp_shuffled;

    -- Iterate over each (cycle, evaluatee) pair. compute_cascade
    -- is a TABLE-returning function, so we JOIN within each loop
    -- iteration. Per-iteration JOIN is cheap (cascade returns a
    -- small mapping); a single CROSS JOIN over all pairs would
    -- need correlated function calls which plpgsql doesn't allow
    -- inside a single SELECT statement.
    FOR r IN SELECT DISTINCT cycle_id, evaluatee_id FROM pending_submissions LOOP
        INSERT INTO tmp_shuffled (
            cycle_id, evaluatee_id, snapshot_question_id,
            evaluator_role, score, comment
        )
        SELECT
            ps.cycle_id,
            ps.evaluatee_id,
            ps.snapshot_question_id,
            cascade.effective_slug,
            ps.score,
            ps.comment
        FROM pending_submissions ps
        INNER JOIN compute_cascade_for_evaluatee(r.cycle_id, r.evaluatee_id) cascade
            ON cascade.original_slug = ps.evaluator_role_slug
        WHERE ps.cycle_id = r.cycle_id
            AND ps.evaluatee_id = r.evaluatee_id;
        -- INNER JOIN drops 'omitted' (cascade.effective_slug IS NULL).
    END LOOP;

    -- Insert into responses with Fisher-Yates order. inserted_at_day
    -- = CURRENT_DATE for ALL rows — date-only is the timestamp
    -- precision (defeats hour-level timing correlation).
    INSERT INTO responses (
        cycle_id, evaluatee_id, snapshot_question_id,
        evaluator_role, score, comment, inserted_at_day
    )
    SELECT
        cycle_id, evaluatee_id, snapshot_question_id,
        evaluator_role, score, comment, CURRENT_DATE
    FROM tmp_shuffled
    ORDER BY sort_key;

    GET DIAGNOSTICS v_count_inserted = ROW_COUNT;
    v_count_omitted := v_count_before - v_count_inserted;

    -- Clear pending. DELETE (not TRUNCATE) so RLS applies — the
    -- caller's session vars (super_admin set by cron route) admit
    -- the DELETE. Using TRUNCATE would need a separate TRUNCATE
    -- privilege grant.
    DELETE FROM pending_submissions;

    DROP TABLE IF EXISTS tmp_shuffled;

    RETURN json_build_object(
        'shuffled', v_count_inserted,
        'omitted', v_count_omitted,
        'timestamp', now()
    );
END;
$$;
--> statement-breakpoint

-- ===== REPLACE cycle_run_daily — STEP 2 is no longer a stub =====
--
-- The M0015 version of this function had STEP 2 return 0; M0017
-- wires in shuffle_pending_to_responses. The other steps are
-- unchanged.
CREATE OR REPLACE FUNCTION cycle_run_daily()
RETURNS json
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_activated_count int := 0;
    v_closed_count int := 0;
    v_shuffle_result json;
    v_now timestamptz := now();
BEGIN
    -- STEP 1: activate drafts whose response_window_start has arrived.
    -- The AFTER UPDATE trigger trg_cycles_create_snapshot_on_activate
    -- fires for each transitioned row, creating the snapshot and
    -- populating self assignments (M0015 + M0016).
    WITH activated AS (
        UPDATE cycles
        SET status = 'active', updated_at = v_now
        WHERE status = 'draft' AND response_window_start <= v_now
        RETURNING id
    )
    SELECT count(*) INTO v_activated_count FROM activated;

    -- STEP 2: shuffle pending → responses with hybrid cascade.
    -- All in one ACID txn — any failure inside rolls back this
    -- whole cron run.
    SELECT shuffle_pending_to_responses() INTO v_shuffle_result;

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
        'shuffle_result', v_shuffle_result,
        'closed_cycles', v_closed_count
    );
END;
$$;
--> statement-breakpoint

-- ===== Triggers on responses =====

CREATE TRIGGER trg_responses_reject_update
BEFORE UPDATE ON "responses"
FOR EACH ROW EXECUTE FUNCTION reject_responses_mutation();
--> statement-breakpoint

CREATE TRIGGER trg_responses_reject_delete
BEFORE DELETE ON "responses"
FOR EACH ROW EXECUTE FUNCTION reject_responses_mutation();
--> statement-breakpoint

-- ===== RLS: pending_submissions (asymmetric) =====

ALTER TABLE "pending_submissions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "pending_submissions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- super_admin: FOR ALL (only role with SELECT access — the shuffle
-- worker invoked via cron route reads here).
CREATE POLICY "pending_submissions_super_admin_all" ON "pending_submissions"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

-- member: FOR INSERT only. Ownership validated via cycle_assignments:
-- the (evaluator=current_user_id, evaluatee=row.evaluatee_id) pair
-- must exist with is_completed=false in an active cycle. After the
-- INSERT, the member has no SELECT/UPDATE/DELETE policy — they
-- cannot read back their own pending rows. This is the strongest
-- write-only pattern.
CREATE POLICY "pending_submissions_member_insert" ON "pending_submissions"
FOR INSERT
WITH CHECK (
    current_setting('app.current_user_role', true) = 'member'
    AND EXISTS (
        SELECT 1 FROM cycle_assignments ca
        INNER JOIN cycles c ON c.id = ca.cycle_id
        WHERE ca.cycle_id = pending_submissions.cycle_id
            AND ca.evaluatee_id = pending_submissions.evaluatee_id
            AND ca.evaluator_id::text = current_setting('app.current_user_id', true)
            AND ca.is_completed = false
            AND c.status = 'active'
    )
);
--> statement-breakpoint

-- No policy for admin (any operation). No SELECT/UPDATE/DELETE for
-- member. Default-deny — admin and member never observe pending
-- rows. This is the anonymity envelope: the most likely insider
-- attacker (HR admin of the company) cannot inspect submissions
-- in flight.

GRANT SELECT, INSERT, UPDATE, DELETE ON "pending_submissions" TO sonar_app;
--> statement-breakpoint

-- ===== RLS: responses (SELECT-only by role) =====

ALTER TABLE "responses" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "responses" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY "responses_super_admin_all" ON "responses"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

-- admin: SELECT within own company (via cycle scope). NO
-- UPDATE/DELETE/INSERT — silent fail-closed at RLS for those ops.
CREATE POLICY "responses_admin_company_select" ON "responses"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = responses.cycle_id
            AND cycles.company_id::text = current_setting('app.current_company_id', true)
    )
);
--> statement-breakpoint

-- member: SELECT own responses (where the member IS the evaluatee).
-- "What was said about me." NO access to what they said about
-- others — that is anonymous post-shuffle anyway, but defense in
-- depth at policy layer too.
CREATE POLICY "responses_member_own_evaluatee_select" ON "responses"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND evaluatee_id::text = current_setting('app.current_user_id', true)
);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON "responses" TO sonar_app;
--> statement-breakpoint

-- ===== GRANTs on new functions =====

-- shuffle_pending_to_responses: called by cycle_run_daily (which
-- runs as super_admin via the cron route).
GRANT EXECUTE ON FUNCTION shuffle_pending_to_responses() TO sonar_app;
--> statement-breakpoint

-- compute_cascade_for_evaluatee: callable by sonar_app for the
-- shuffle path. SECURITY INVOKER means it runs in caller's RLS
-- context — only super_admin sees enough of cycle_assignments to
-- compute meaningful counts.
GRANT EXECUTE ON FUNCTION compute_cascade_for_evaluatee(uuid, uuid) TO sonar_app;
--> statement-breakpoint

-- reject_responses_mutation: trigger function only, no GRANT needed.

-- ----------------------------------------------------------------------
-- COMMENT ON
-- ----------------------------------------------------------------------

COMMENT ON TABLE "pending_submissions" IS
    'Sonar — write-only buffer for member submissions (TTL ≤ 24h, cleared by shuffle worker). No evaluator_id by design; identity is tracked only via cycle_assignments.is_completed (flipped atomically with the INSERT in the same transaction). RLS asymmetric: super_admin all, member INSERT only with ownership validation, admin/member zero SELECT/UPDATE/DELETE. created_at is DATE (not timestamptz) — defeats hour-level timing correlation. See ANONYMITY.md §3.9 + §3.11.';
--> statement-breakpoint

COMMENT ON COLUMN "pending_submissions"."evaluator_role_slug" IS
    'Snapshot text of the role category slug at submit time. NOT a FK — the cascade may relabel to a synthetic slug (general) not in evaluator_role_categories.';
--> statement-breakpoint

COMMENT ON COLUMN "pending_submissions"."hierarchy_level" IS
    'Snapshot of the category level at submit time. Defensive — the cascade (M0017) uses cycle_assignments + evaluator_role_categories for counts, not this column; the snapshot survives category renames/soft-deletes and keeps rows audit-self-contained.';
--> statement-breakpoint

COMMENT ON COLUMN "pending_submissions"."created_at" IS
    'DATE, not timestamptz. Collapses 24h of submissions into one bucket; defeats hour-level timing correlation against external signals (door-badge logs, calendar blocks).';
--> statement-breakpoint

COMMENT ON TABLE "responses" IS
    'Sonar — immutable destination for shuffled responses. Written only by shuffle_pending_to_responses (M0017). evaluator_role is post-cascade text (may be a real category slug, ''self'', or the synthetic ''general''). RLS SELECT-only for admin/member; super_admin FOR ALL. UPDATE/DELETE for admin/member fail silently at RLS. Trigger reject_responses_mutation is defense in depth.';
--> statement-breakpoint

COMMENT ON COLUMN "responses"."evaluator_role" IS
    'Post-cascade slug text. NOT a FK. Values: a real evaluator_role_categories.slug (when the category had >= 3 respondents or absorbed others to reach the threshold), or ''self'' (always separate), or ''general'' (synthetic — categories that didn''t meet the threshold but whose total >= 2). See ANONYMITY.md §3.5.';
--> statement-breakpoint

COMMENT ON COLUMN "responses"."inserted_at_day" IS
    'DATE, not timestamptz. Set by the shuffle worker at write time. Same anonymity rationale as pending_submissions.created_at.';
--> statement-breakpoint

COMMENT ON FUNCTION reject_responses_mutation() IS
    'BEFORE UPDATE/DELETE trigger function for responses. Super_admin bypass for ON DELETE CASCADE from cycle cleanup. Non-super_admin gets RAISE EXCEPTION. In practice, admin/member RLS policies are SELECT-only — this trigger only fires for super_admin (or hypothetically if a future migration mistakenly admits non-super_admin write). Same pattern as M0015 reject_snapshot_mutation.';
--> statement-breakpoint

COMMENT ON FUNCTION compute_cascade_for_evaluatee(uuid, uuid) IS
    'Hybrid cascade (ANONYMITY.md §3.5). Counts from cycle_assignments (is_completed=true), not pending_submissions. Algorithm: self always separate; cnt >= 3 separate; cnt < 3 absorbs into best neighbor (cnt DESC, distance ASC, level ASC) if sum >= 3, else ''general''; chain-resolves A→B→C to A→C; ''general'' bucket emitted only if total >= 2 (else omitted). Returns (original_slug, effective_slug); ''omitted'' rows excluded.';
--> statement-breakpoint

COMMENT ON FUNCTION shuffle_pending_to_responses() IS
    'Shuffle worker (ANONYMITY.md §3.10). Per (cycle, evaluatee) pair in pending_submissions: applies cascade, stages rows with random sort_key, INSERTs into responses ORDER BY sort_key (Fisher-Yates), DELETEs pending. One ACID txn (inherits caller). Returns json {shuffled, omitted, timestamp}.';
--> statement-breakpoint

COMMENT ON FUNCTION cycle_run_daily() IS
    'Unified daily cron orchestrator (UPDATED in M0017 — STEP 2 no longer stub). Three-step transaction: (1) activate drafts whose response_window_start <= now; (2) shuffle pending → responses with hybrid cascade; (3) close actives whose response_window_end <= now. Single ACID txn — any step failing rolls back the whole run. SECURITY INVOKER; Sprint 2 wires the Vercel cron route to authenticate + set super_admin context + call this. Returns json with timestamp + per-step counters.';
