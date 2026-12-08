-- Sonar — M0043: the feedback owner evaluates, identified (board request
-- 07/12/2026, item 1c, option A; docs/ANONYMITY.md §3.16).
--
-- M0042 kept the feedback owner out of the evaluatee's evaluators. Here the
-- owner answers the evaluation too, under a new system category,
-- `feedback_owner`, that is IDENTIFIED: a structural exception like `self`.
-- Its answers are never grouped with anonymous ones, are shown with the
-- owner's name, count in the evaluators' means and the final score, and do
-- NOT count toward the ≥2 anonymous quorum (with "owner + 1 anonymous", the
-- one anonymous answer would stand alone). That logic lives in
-- src/lib/anonymity (grouping, planning, shuffle); this migration changes
-- what the database allows:
--
-- 1. Category: `feedback_owner` seeded for every company (system, level 0,
--    like `self`; display name editable, slug locked).
-- 2. Assignments: the owner may evaluate the person ONLY under the
--    `feedback_owner` category, and only the person's owner may use that
--    category (both M0042 triggers replaced).
-- 3. M0037: an admin's identified owner evaluation is not "rated" for the
--    subtraction rule. The admin's own answers are shown, named, in the
--    report; there is nothing hidden to subtract them from.
--
-- No new table, column, grant or SECURITY DEFINER (still 5).

-- ===== 1. Category =====
CREATE OR REPLACE FUNCTION seed_default_evaluator_role_categories(p_company_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM companies WHERE id = p_company_id) THEN
        RAISE EXCEPTION 'Company % not found', p_company_id;
    END IF;

    -- The 6 system defaults (PRODUCT.md §1). `self` and `feedback_owner`
    -- (M0043) are structural: never grouped, outside the anonymous quorum;
    -- their level only orders the category list. ON CONFLICT DO NOTHING
    -- keeps admin renames and makes the backfill below idempotent.
    INSERT INTO evaluator_role_categories
        (company_id, slug, display_name, hierarchy_level, is_system)
    VALUES
        (p_company_id, 'self',           'Autoavaliação',             0,  true),
        (p_company_id, 'feedback_owner', 'Responsável pelo feedback', 0,  true),
        (p_company_id, 'subordinate',    'Liderados',                 10, true),
        (p_company_id, 'peer',           'Pares',                     20, true),
        (p_company_id, 'leader',         'Líderes',                   30, true),
        (p_company_id, 'manager',        'Gestores',                  40, true)
    ON CONFLICT (company_id, slug) DO NOTHING;
END;
$$;
--> statement-breakpoint

-- Backfill existing companies. DML on an RLS-forced table: set_config is
-- defense in depth for a runner without BYPASSRLS (CLAUDE.md §7).
DO $$
DECLARE
    c_id uuid;
BEGIN
    PERFORM set_config('app.current_user_role', 'super_admin', true);
    FOR c_id IN SELECT id FROM companies LOOP
        PERFORM seed_default_evaluator_role_categories(c_id);
    END LOOP;
END;
$$;
--> statement-breakpoint

-- ===== 2. Who evaluates under feedback_owner =====
-- cycle_evaluatees side: the owner is of the cycle's company and has no
-- assignment for this person under any OTHER category.
CREATE OR REPLACE FUNCTION cycle_evaluatees_feedback_owner_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.feedback_owner_id IS NULL THEN
        RETURN NEW;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM users u
        JOIN cycles c ON c.id = NEW.cycle_id
        WHERE u.id = NEW.feedback_owner_id AND u.company_id = c.company_id
    ) THEN
        RAISE EXCEPTION
            'Cycle %: the feedback owner must be a user of the cycle''s company (M0042).',
            NEW.cycle_id
            USING ERRCODE = '23514';
    END IF;
    IF EXISTS (
        SELECT 1 FROM cycle_assignments ca
        JOIN evaluator_role_categories erc ON erc.id = ca.evaluator_role_category_id
        WHERE ca.cycle_id = NEW.cycle_id
            AND ca.evaluatee_id = NEW.evaluatee_id
            AND ca.evaluator_id = NEW.feedback_owner_id
            AND erc.slug <> 'feedback_owner'
    ) THEN
        RAISE EXCEPTION
            'Cycle %: the feedback owner evaluates the person only as feedback owner, never anonymously (M0043).',
            NEW.cycle_id
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint

-- cycle_assignments side: `feedback_owner` is reserved to the person's
-- owner, and the owner gets no other category for that person.
CREATE OR REPLACE FUNCTION cycle_assignments_not_feedback_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_slug text;
    v_owner uuid;
BEGIN
    IF NEW.evaluator_id = NEW.evaluatee_id THEN
        RETURN NEW;
    END IF;
    SELECT slug INTO v_slug
    FROM evaluator_role_categories WHERE id = NEW.evaluator_role_category_id;
    SELECT feedback_owner_id INTO v_owner
    FROM cycle_evaluatees
    WHERE cycle_id = NEW.cycle_id AND evaluatee_id = NEW.evaluatee_id;

    IF v_slug = 'feedback_owner' AND v_owner IS DISTINCT FROM NEW.evaluator_id THEN
        RAISE EXCEPTION
            'Cycle %: only the person''s feedback owner evaluates as feedback owner (M0043).',
            NEW.cycle_id
            USING ERRCODE = '23514';
    END IF;
    IF v_slug IS DISTINCT FROM 'feedback_owner' AND v_owner = NEW.evaluator_id THEN
        RAISE EXCEPTION
            'Cycle %: the feedback owner evaluates the person only as feedback owner, never anonymously (M0043).',
            NEW.cycle_id
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER trg_cycle_assignments_05_not_feedback_owner ON "cycle_assignments";
--> statement-breakpoint
CREATE TRIGGER trg_cycle_assignments_05_not_feedback_owner
    BEFORE INSERT OR UPDATE OF evaluator_id, evaluatee_id, evaluator_role_category_id
    ON "cycle_assignments"
    FOR EACH ROW
    EXECUTE FUNCTION cycle_assignments_not_feedback_owner();
--> statement-breakpoint

-- ===== 3. M0037 ignores the owner's identified evaluation =====
-- Same policies as M0041, with the "rated" subquery skipping assignments
-- under `feedback_owner`.
ALTER POLICY "responses_admin_company_select" ON "responses"
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = responses.cycle_id
            AND cycles.company_id::text = current_setting('app.current_company_id', true)
            AND (
                responses.evaluatee_id::text <> current_setting('app.current_user_id', true)
                OR cycles.report_release_at IS NULL
                OR cycles.report_release_at <= now()
            )
    )
    AND NOT EXISTS (
        SELECT 1 FROM cycle_assignments ca
        JOIN evaluator_role_categories erc ON erc.id = ca.evaluator_role_category_id
        WHERE ca.cycle_id = responses.cycle_id
            AND ca.evaluatee_id = responses.evaluatee_id
            AND ca.evaluator_id::text = current_setting('app.current_user_id', true)
            AND ca.evaluator_id <> ca.evaluatee_id
            AND ca.is_completed
            AND erc.slug <> 'feedback_owner'
    )
);
--> statement-breakpoint
COMMENT ON POLICY "responses_admin_company_select" ON "responses" IS
    'Admin reads company responses (M0016), except (a) those about an evaluatee the admin rated anonymously in that cycle (M0037, docs/ANONYMITY.md §3.13; an identified feedback-owner evaluation does not count, M0043) and (b) those about the admin themself before the cycle''s report_release_at (M0041). Fail-closed without app.current_user_id.';
--> statement-breakpoint
ALTER POLICY "cycle_report_meta_admin_read_company" ON "cycle_report_meta"
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL
    AND EXISTS (
        SELECT 1 FROM "cycles" c
        WHERE c.id = "cycle_report_meta".cycle_id
            AND (
                "cycle_report_meta".evaluatee_id::text <> current_setting('app.current_user_id', true)
                OR c.report_release_at IS NULL
                OR c.report_release_at <= now()
            )
    )
    AND NOT (
        "cycle_report_meta".non_self_respondent_count = 2
        AND EXISTS (
            SELECT 1 FROM cycle_assignments ca
            JOIN evaluator_role_categories erc ON erc.id = ca.evaluator_role_category_id
            WHERE ca.cycle_id = "cycle_report_meta".cycle_id
                AND ca.evaluatee_id = "cycle_report_meta".evaluatee_id
                AND ca.evaluator_id::text = current_setting('app.current_user_id', true)
                AND ca.evaluator_id <> ca.evaluatee_id
                AND ca.is_completed
                AND erc.slug <> 'feedback_owner'
        )
    )
);
--> statement-breakpoint
COMMENT ON POLICY "cycle_report_meta_admin_read_company" ON "cycle_report_meta" IS
    'Admin reads the company report meta (M0033), except (a) when the admin was one of exactly 2 anonymous raters of that evaluatee (M0037, docs/ANONYMITY.md §3.13; the identified feedback-owner evaluation does not count, M0043) and (b) their own row before the cycle''s report_release_at (M0041). Fail-closed without app.current_user_id.';
--> statement-breakpoint

-- ===== Comments =====
COMMENT ON FUNCTION cycle_evaluatees_feedback_owner_guard() IS
  'BEFORE INSERT/UPDATE OF feedback_owner_id on cycle_evaluatees: the owner is a user of the cycle''s company and has no assignment for that evaluatee except under feedback_owner. SECURITY INVOKER. M0042, M0043.';
--> statement-breakpoint
COMMENT ON FUNCTION cycle_assignments_not_feedback_owner() IS
  'BEFORE INSERT/UPDATE OF evaluator_id, evaluatee_id, evaluator_role_category_id on cycle_assignments: only the evaluatee''s feedback owner evaluates under feedback_owner, and the owner evaluates them under nothing else. SECURITY INVOKER. M0042, M0043.';
