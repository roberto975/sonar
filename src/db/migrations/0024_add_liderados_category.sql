-- Sonar — M0024: add "Liderados" as a 5th system evaluator-role category.
--
-- The 360 model gains the upward perspective: a person's direct reports
-- (subordinates) evaluating them. Until now the seed had only self / peer /
-- leader / manager (PRODUCT.md §1). "Liderados" sits at the BOTTOM of the
-- hierarchy axis (lower hierarchy_level = closer to the work), below Pares.
--
-- Re-leveling: to place `subordinate` below `peer` on a clean, well-spaced
-- axis, the four non-self defaults move to 10/20/30/40 (subordinate=10,
-- peer=20, leader=30, manager=40). The grouping rule (docs/ANONYMITY.md
-- §3.5) only cares about the RELATIVE order, which is preserved, so any
-- in-flight cycle would group identically — and there are no real cycles
-- yet (pre-launch). The wider spacing keeps room for custom categories
-- between any two levels.
--
-- No constraint/trigger/policy/GRANT changes: the system-category lock
-- (CHECK evaluator_role_categories_system_always_active + the BEFORE DELETE
-- guard, M0013) is generic over is_system, so the new is_system=true row is
-- protected automatically. The SECURITY DEFINER "4 doors" count
-- (ANONYMITY.md §3.8.1) is unchanged — this migration touches only a
-- SECURITY INVOKER seed function and data.

-- ===== DDL: refresh the seed function (new companies) =====
-- DDL does not pass through RLS, so no session vars needed here.
CREATE OR REPLACE FUNCTION seed_default_evaluator_role_categories(p_company_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    -- Defensive: a malformed call path (the trigger wrapper or a backfill
    -- loop) might pass a stale id. Surface the error explicitly.
    IF NOT EXISTS (SELECT 1 FROM companies WHERE id = p_company_id) THEN
        RAISE EXCEPTION 'Company % not found', p_company_id;
    END IF;

    -- The 5 system defaults (PRODUCT.md §1 "Modelo de avaliação 360").
    -- Spacing of 10 between non-self levels leaves room for custom
    -- categories. display_name is Portuguese (per-company seed, Jobin pilot
    -- is PT-BR); admins may rename freely, slug stays locked (PRODUCT.md
    -- §2.3). ON CONFLICT DO NOTHING preserves any admin rename and is what
    -- makes the backfill below idempotent for already-seeded slugs.
    INSERT INTO evaluator_role_categories
        (company_id, slug, display_name, hierarchy_level, is_system)
    VALUES
        (p_company_id, 'self',        'Autoavaliação', 0,  true),
        (p_company_id, 'subordinate', 'Liderados',     10, true),
        (p_company_id, 'peer',        'Pares',         20, true),
        (p_company_id, 'leader',      'Líderes',       30, true),
        (p_company_id, 'manager',     'Gestores',      40, true)
    ON CONFLICT (company_id, slug) DO NOTHING;
END;
$$;
--> statement-breakpoint

-- ===== DML: backfill existing companies =====
-- sonar_app is subject to RLS, and migrations run as the migration role;
-- set the super_admin session context before any DML so the policies on
-- evaluator_role_categories admit the UPDATE/INSERT (same pattern as the
-- M0013 backfill). The `true` third arg scopes the setting to this
-- transaction.
DO $$
DECLARE
    c_id uuid;
BEGIN
    PERFORM set_config('app.current_user_role', 'super_admin', true);

    -- Guard: re-leveling the system categories would reorder them relative
    -- to any admin-created custom category (e.g. a custom at level 12 meant
    -- to sit between the old leader=10 and manager=15). At pilot stage no
    -- customs exist; if that ever changes, abort and re-level by hand rather
    -- than silently scramble the axis.
    IF EXISTS (
        SELECT 1 FROM evaluator_role_categories WHERE is_system = false
    ) THEN
        RAISE EXCEPTION
            'M0024 aborted: custom evaluator_role_categories exist; re-leveling system categories could reorder them. Re-level manually and remove this guard.';
    END IF;

    -- Re-level the existing non-self system rows. self stays 0. Existing
    -- display_name (possibly renamed by an admin) is untouched.
    UPDATE evaluator_role_categories SET hierarchy_level = 20
        WHERE is_system = true AND slug = 'peer';
    UPDATE evaluator_role_categories SET hierarchy_level = 30
        WHERE is_system = true AND slug = 'leader';
    UPDATE evaluator_role_categories SET hierarchy_level = 40
        WHERE is_system = true AND slug = 'manager';

    -- Insert the new `subordinate` row for every company. The seed function
    -- skips self/peer/leader/manager (ON CONFLICT DO NOTHING), so the
    -- re-leveled values above persist and only `subordinate` is added.
    FOR c_id IN SELECT id FROM companies LOOP
        PERFORM seed_default_evaluator_role_categories(c_id);
    END LOOP;
END $$;
--> statement-breakpoint

-- ===== Documentation =====
COMMENT ON FUNCTION seed_default_evaluator_role_categories(uuid) IS
    'Seeds the 5 system categories (self/subordinate/peer/leader/manager) for a given company. SECURITY INVOKER — inherits caller context. Idempotent via ON CONFLICT (company_id, slug) DO NOTHING. EXECUTE revoked from PUBLIC; called only by seed_evaluator_role_categories_for_company (trigger) and migration backfill blocks.';
--> statement-breakpoint

COMMENT ON COLUMN "evaluator_role_categories"."slug" IS
    'Machine-readable identifier persisted as responses.evaluator_role (Etapa C). Stable across the lifetime of a category. UNIQUE per company. System slugs: self / subordinate / peer / leader / manager. Custom slugs are free-form lowercase ASCII (UI normalizes input).';
