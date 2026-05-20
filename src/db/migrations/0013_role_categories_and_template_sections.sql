-- Migration 0013 — M0014 pool: evaluator_role_categories + template_sections
--                  + column additions to sections / templates / questions
--
-- Context:
--   - docs/PRODUCT.md §1 (Modelo de avaliação 360 — template por cargo
--     do avaliado), §2.3 (Categorias de avaliadores — sub-screen).
--   - docs/ANONYMITY.md §3.5 (hybrid cascade ≥3 per categoria via
--     evaluator_role_categories.hierarchy_level).
--   - docs/ANONYMITY.md §3.8.1 (multi-tenant RLS, recursive subquery
--     pattern for junctions).
--   - CLAUDE.md §7 (RLS ENABLE + FORCE non-negotiable; explicit GRANTs
--     per table; SECURITY DEFINER count fenced at 4 — both new
--     functions in this migration are SECURITY INVOKER by deliberate
--     choice).
--
-- Six DDL operations + three new functions + three triggers + RLS +
-- backfill. Breakdown:
--
-- TABLES CREATED:
--   1. evaluator_role_categories: per-company catalog of "kinds of
--      respondent" (self/peer/leader/manager + custom). System rows
--      are seeded by trigger on company creation; their is_system
--      flag locks them against soft-delete (CHECK) and hard-delete
--      (BEFORE DELETE trigger). hierarchy_level orders the cascade
--      axis used by the shuffle worker.
--   2. template_sections: junction templates ↔ sections with
--      display_order, so admins compose templates by picking sections
--      first (then questions per section via template_questions).
--      Same shape as template_questions (composite PK, no surrogate
--      id, RLS recursiva via subquery on templates).
--
-- TABLES ALTERED:
--   3. sections: + description (nullable), + display_order (NOT NULL
--      DEFAULT 0). Plus UNIQUE (company_id, name) and CHECK name not
--      empty — admin-input quality bars that M0006 hadn't yet added.
--   4. templates: + description (nullable). Plus UNIQUE (company_id,
--      name) and CHECK name not empty.
--   5. questions: + supports_comment (NOT NULL DEFAULT true). Plus
--      CHECK text not empty. No UNIQUE — questions has no company_id
--      column, and same text across sections is intentional.
--
-- FUNCTIONS CREATED (all SECURITY INVOKER):
--   6. seed_default_evaluator_role_categories(uuid): inserts the 4
--      defaults for one company. Idempotent (ON CONFLICT DO NOTHING).
--      Called by the trigger wrapper and by this migration's backfill.
--      EXECUTE revoked from PUBLIC — only callable by the function
--      owner (neondb_owner) and the trigger.
--   7. seed_evaluator_role_categories_for_company(): trigger wrapper.
--   8. prevent_system_evaluator_role_category_delete(): BEFORE DELETE
--      hook that rejects DELETE of is_system=true rows.
--
-- TRIGGERS CREATED:
--   9. evaluator_role_categories_set_updated_at — uses shared
--      set_updated_at() from M0000.
--   10. evaluator_role_categories_prevent_system_delete — hooks
--       prevent_system_evaluator_role_category_delete().
--   11. companies_seed_evaluator_role_categories — AFTER INSERT on
--       companies, calls the trigger wrapper which seeds the 4
--       defaults for the new row.
--
-- RLS:
--   ENABLE + FORCE on evaluator_role_categories and template_sections.
--   Existing tables (sections/questions/templates) already have RLS
--   from M0006 — no change needed; the new columns are protected by
--   those existing policies.
--   Standard triplet: super_admin all / admin company-scoped /
--   member SELECT company-scoped. template_sections uses recursive
--   subquery on templates for tenant scope (same as template_questions
--   in M0006).
--
-- BACKFILL:
--   For each existing company (Jobin today), call
--   seed_default_evaluator_role_categories(c.id) to populate the 4
--   defaults. Runs as neondb_owner with super_admin session context
--   set (same pattern as M0011 backfill).
--
-- Why both functions are SECURITY INVOKER (not DEFINER):
--   The only path that inserts into companies is super_admin (per
--   companies_super_admin_all policy from M0000). The AFTER INSERT
--   trigger fires in the inserting user's session — which already has
--   super_admin role context set. SECURITY INVOKER inherits that
--   context. The INSERT inside the seed function is admitted by the
--   evaluator_role_categories_super_admin_all policy (also super_admin).
--   No bypass needed → no SECURITY DEFINER needed. The invariant
--   "exactly 4 SECURITY DEFINER doors that bypass RLS" (find_user_for_login,
--   find_session_user, consume_onboarding_token, create_onboarding_token,
--   per CLAUDE.md §7) is preserved.

-- ----------------------------------------------------------------------
-- Drizzle-generated DDL
-- ----------------------------------------------------------------------

CREATE TABLE "evaluator_role_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"hierarchy_level" integer NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evaluator_role_categories_company_id_slug_unique" UNIQUE("company_id","slug"),
	CONSTRAINT "evaluator_role_categories_hierarchy_level_non_negative" CHECK ("evaluator_role_categories"."hierarchy_level" >= 0),
	CONSTRAINT "evaluator_role_categories_system_always_active" CHECK (NOT ("evaluator_role_categories"."is_system" = true AND "evaluator_role_categories"."is_active" = false))
);
--> statement-breakpoint
CREATE TABLE "template_sections" (
	"template_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "template_sections_template_id_section_id_pk" PRIMARY KEY("template_id","section_id")
);
--> statement-breakpoint
ALTER TABLE "sections" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "sections" ADD COLUMN "display_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "supports_comment" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "templates" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "evaluator_role_categories" ADD CONSTRAINT "evaluator_role_categories_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_sections" ADD CONSTRAINT "template_sections_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_sections" ADD CONSTRAINT "template_sections_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "evaluator_role_categories_company_id_idx" ON "evaluator_role_categories" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "evaluator_role_categories_company_hierarchy_idx" ON "evaluator_role_categories" USING btree ("company_id","hierarchy_level");--> statement-breakpoint
ALTER TABLE "sections" ADD CONSTRAINT "sections_company_id_name_unique" UNIQUE("company_id","name");--> statement-breakpoint
ALTER TABLE "templates" ADD CONSTRAINT "templates_company_id_name_unique" UNIQUE("company_id","name");--> statement-breakpoint
ALTER TABLE "sections" ADD CONSTRAINT "sections_name_not_empty" CHECK (length(trim("sections"."name")) > 0);--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_text_not_empty" CHECK (length(trim("questions"."text")) > 0);--> statement-breakpoint
ALTER TABLE "templates" ADD CONSTRAINT "templates_name_not_empty" CHECK (length(trim("templates"."name")) > 0);--> statement-breakpoint

-- ----------------------------------------------------------------------
-- Manual additions: functions, triggers, RLS, GRANTs, backfill, COMMENT ON
-- ----------------------------------------------------------------------

-- ===== Functions =====

-- Seed function. Idempotent via ON CONFLICT. EXECUTE revoked from
-- PUBLIC below so only the trigger wrapper (which runs in trigger
-- context) and the migration role can call it.
CREATE OR REPLACE FUNCTION seed_default_evaluator_role_categories(p_company_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    -- Defensive: a malformed call path (the trigger wrapper or a
    -- backfill loop) might pass a stale id. Surface the error
    -- explicitly rather than silently no-op.
    IF NOT EXISTS (SELECT 1 FROM companies WHERE id = p_company_id) THEN
        RAISE EXCEPTION 'Company % not found', p_company_id;
    END IF;

    -- The 4 system defaults (see PRODUCT.md §1 "Modelo de avaliação 360").
    -- Spacing of 5 between levels is intentional: admins can insert
    -- custom categories at levels 3, 7, 12, etc. without renumbering.
    -- display_name is Portuguese because the seed is per-company and
    -- the Jobin pilot is PT-BR; admins may rename freely (slug stays
    -- locked, see PRODUCT.md §2.3).
    INSERT INTO evaluator_role_categories
        (company_id, slug, display_name, hierarchy_level, is_system)
    VALUES
        (p_company_id, 'self',    'Autoavaliação', 0,  true),
        (p_company_id, 'peer',    'Pares',         5,  true),
        (p_company_id, 'leader',  'Líderes',       10, true),
        (p_company_id, 'manager', 'Gestores',      15, true)
    ON CONFLICT (company_id, slug) DO NOTHING;
END;
$$;
--> statement-breakpoint

-- Revoke EXECUTE from PUBLIC. PostgreSQL grants EXECUTE on new
-- functions to PUBLIC by default; we revoke explicitly because the
-- function is intended only for the trigger and the migration role.
-- sonar_app must NOT be able to call this directly (defense in depth:
-- even if a future admin role gained INSERT on evaluator_role_categories,
-- the seed function won't be a back door for unauthorized seeding).
REVOKE EXECUTE ON FUNCTION seed_default_evaluator_role_categories(uuid) FROM PUBLIC;
--> statement-breakpoint

-- Trigger wrapper. Returns TRIGGER (required by AFTER INSERT trigger),
-- delegates to the parameterless seed function. SECURITY INVOKER —
-- inherits the inserting user's session context (super_admin per
-- companies_super_admin_all policy). No need for GRANT EXECUTE: a
-- trigger function is callable only via trigger context; it cannot be
-- invoked directly because RETURN TRIGGER requires OLD/NEW which only
-- trigger context provides.
CREATE OR REPLACE FUNCTION seed_evaluator_role_categories_for_company()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    PERFORM seed_default_evaluator_role_categories(NEW.id);
    RETURN NEW;
END;
$$;
--> statement-breakpoint

-- BEFORE DELETE guard. Rejects DELETE of is_system=true rows with a
-- clear error. Paired with the CHECK constraint
-- evaluator_role_categories_system_always_active above: CHECK blocks
-- soft-delete via UPDATE is_active=false, this trigger blocks hard-
-- delete via DELETE. Together they make is_system=true rows immutable
-- in their lifecycle state — exactly the contract PRODUCT.md §2.3
-- promises ("system categories renamable but not removable").
CREATE OR REPLACE FUNCTION prevent_system_evaluator_role_category_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF OLD.is_system = true THEN
        RAISE EXCEPTION 'Cannot delete system role category'
            USING DETAIL = format(
                'category %s (slug=%s) has is_system=true; system categories cannot be removed (PRODUCT.md §2.3)',
                OLD.id, OLD.slug
            );
    END IF;
    RETURN OLD;
END;
$$;
--> statement-breakpoint

-- ===== Triggers =====

-- Standard updated_at maintenance, reusing the shared function from M0000.
CREATE TRIGGER evaluator_role_categories_set_updated_at
BEFORE UPDATE ON "evaluator_role_categories"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

-- Hard-delete guard for is_system rows.
CREATE TRIGGER evaluator_role_categories_prevent_system_delete
BEFORE DELETE ON "evaluator_role_categories"
FOR EACH ROW EXECUTE FUNCTION prevent_system_evaluator_role_category_delete();
--> statement-breakpoint

-- New-company autoseed: every INSERT into companies fires this trigger,
-- which seeds the 4 system defaults into evaluator_role_categories for
-- that company. The trigger fires AFTER INSERT so NEW.id is the
-- definitive company id (default UUID has been computed by then).
CREATE TRIGGER companies_seed_evaluator_role_categories
AFTER INSERT ON "companies"
FOR EACH ROW EXECUTE FUNCTION seed_evaluator_role_categories_for_company();
--> statement-breakpoint

-- ===== RLS: evaluator_role_categories =====

ALTER TABLE "evaluator_role_categories" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "evaluator_role_categories" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- super_admin: full access across all companies (transversal role).
CREATE POLICY "evaluator_role_categories_super_admin_all" ON "evaluator_role_categories"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

-- admin: full access within own company. Admin manages categories
-- (renaming system rows' display_name, creating customs, archiving
-- customs). System rows are still protected from delete/deactivate by
-- the CHECK + BEFORE DELETE trigger above, regardless of policy.
CREATE POLICY "evaluator_role_categories_admin_company_scope" ON "evaluator_role_categories"
FOR ALL
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND company_id::text = current_setting('app.current_company_id', true)
)
WITH CHECK (
    current_setting('app.current_user_role', true) = 'admin'
    AND company_id::text = current_setting('app.current_company_id', true)
);
--> statement-breakpoint

-- member: read-only within own company. Needed so the report UI can
-- look up the display_name for category slugs that appear in the
-- member's own cycle report (responses.evaluator_role stores the slug;
-- the UI joins on this table for the label).
CREATE POLICY "evaluator_role_categories_member_company_read" ON "evaluator_role_categories"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND company_id::text = current_setting('app.current_company_id', true)
);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON "evaluator_role_categories" TO sonar_app;
--> statement-breakpoint

-- ===== RLS: template_sections =====

ALTER TABLE "template_sections" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "template_sections" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- Junction has no company_id column; tenant scope is DERIVED via
-- template_id → templates.company_id. Same RLS recursiva pattern as
-- template_questions in M0006 (ANONYMITY.md §3.8.1). The subquery on
-- templates is itself protected by the policies on templates, so the
-- EXISTS only ever resolves to in-tenant rows.

CREATE POLICY "template_sections_super_admin_all" ON "template_sections"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

CREATE POLICY "template_sections_admin_company_scope" ON "template_sections"
FOR ALL
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM templates
        WHERE templates.id = template_sections.template_id
          AND templates.company_id::text = current_setting('app.current_company_id', true)
    )
)
WITH CHECK (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM templates
        WHERE templates.id = template_sections.template_id
          AND templates.company_id::text = current_setting('app.current_company_id', true)
    )
);
--> statement-breakpoint

CREATE POLICY "template_sections_member_company_read" ON "template_sections"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND EXISTS (
        SELECT 1 FROM templates
        WHERE templates.id = template_sections.template_id
          AND templates.company_id::text = current_setting('app.current_company_id', true)
    )
);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON "template_sections" TO sonar_app;
--> statement-breakpoint

-- ----------------------------------------------------------------------
-- Backfill: seed the 4 system categories into every existing company.
-- ----------------------------------------------------------------------
--
-- Runs as neondb_owner (migrations role) during drizzle-kit migrate.
-- neondb_owner is subject to FORCE RLS on the newly-created
-- evaluator_role_categories table (M0002 + this migration), so the
-- DO block must establish a super_admin session context before
-- invoking the seed function. Same pattern as the M0011 backfill.
--
-- Idempotent: ON CONFLICT (company_id, slug) DO NOTHING inside the
-- function makes re-runs safe.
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

-- ----------------------------------------------------------------------
-- Persistent COMMENT ON for new objects.
-- ----------------------------------------------------------------------

COMMENT ON TABLE "evaluator_role_categories" IS
    'Sonar — per-company catalog of "kinds of respondent" in 360 cycles. The 4 defaults (self/peer/leader/manager) are seeded by trigger on company creation and locked against removal (CHECK + BEFORE DELETE trigger). Customs are admin-managed and soft-deletable via is_active. hierarchy_level orders the cascade axis used by the shuffle worker (ANONYMITY.md §3.5). See PRODUCT.md §1 + §2.3.';
--> statement-breakpoint

COMMENT ON COLUMN "evaluator_role_categories"."slug" IS
    'Machine-readable identifier persisted as responses.evaluator_role (Etapa C). Stable across the lifetime of a category. UNIQUE per company. System slugs: self / peer / leader / manager. Custom slugs are free-form lowercase ASCII (UI normalizes input).';
--> statement-breakpoint

COMMENT ON COLUMN "evaluator_role_categories"."hierarchy_level" IS
    'Integer ordering for the cascade axis. Lower = closer to self, higher = farther. Defaults are spaced by 5 (0/5/10/15) so admins insert customs in between (3, 7, 12) without renumbering. See ANONYMITY.md §3.5 for cascade algorithm.';
--> statement-breakpoint

COMMENT ON COLUMN "evaluator_role_categories"."is_system" IS
    'true for the 4 defaults seeded by trigger. Locked against soft-delete (CHECK evaluator_role_categories_system_always_active) AND hard-delete (BEFORE DELETE trigger evaluator_role_categories_prevent_system_delete). Renaming display_name is still allowed.';
--> statement-breakpoint

COMMENT ON TABLE "template_sections" IS
    'Sonar — junction templates ↔ sections with display_order. Admins compose templates by picking sections first; questions per section live in template_questions. Composite PK (template_id, section_id) — no surrogate id. Tenant scope DERIVED via template_id → templates.company_id (RLS recursiva, ANONYMITY.md §3.8.1).';
--> statement-breakpoint

COMMENT ON COLUMN "template_sections"."display_order" IS
    'Plain integer, NO unique constraint per (template_id, display_order). UI inserts with generous spacing (100, 200, 300, …) so 150 lands between 100 and 200 without renumbering. Two sections with the same display_order is not a bug — UI breaks ties by section_id or created_at. Matches the M0006 decision in template_questions.position.';
--> statement-breakpoint

COMMENT ON COLUMN "sections"."description" IS
    'Optional admin-facing context for the section ("foco em performance individual nos últimos 6 meses"). Shown in admin UI when composing templates. Free text, no business logic, no normalization.';
--> statement-breakpoint

COMMENT ON COLUMN "sections"."display_order" IS
    'Integer ordering hint for admin UI when listing sections. NO unique constraint per company — same generous-spacing pattern as template_sections.display_order and template_questions.position.';
--> statement-breakpoint

COMMENT ON COLUMN "templates"."description" IS
    'Optional admin-facing description of what the template is for. Shown in template lists and cycle creation wizard. Free text, no business logic.';
--> statement-breakpoint

COMMENT ON COLUMN "questions"."supports_comment" IS
    'Per-question toggle: when false, the response screen renders the Likert score only (no comment textarea), regardless of the cycle-level "comment obrigatório" flag. Some questions are score-only by author intent — commenting on them risks identity leakage (docs/COMMENTS_RISK.md). Default true preserves prior behavior.';
--> statement-breakpoint

COMMENT ON FUNCTION seed_default_evaluator_role_categories(uuid) IS
    'Seeds the 4 system categories (self/peer/leader/manager) for a given company. SECURITY INVOKER — inherits caller context. Idempotent via ON CONFLICT (company_id, slug) DO NOTHING. EXECUTE revoked from PUBLIC; called only by seed_evaluator_role_categories_for_company (trigger) and by the M0014 backfill block.';
--> statement-breakpoint

COMMENT ON FUNCTION seed_evaluator_role_categories_for_company() IS
    'Trigger wrapper for seed_default_evaluator_role_categories. Fires AFTER INSERT on companies; the inserting user is always super_admin (per companies_super_admin_all policy). SECURITY INVOKER inherits that context, so the INSERT into evaluator_role_categories is admitted by the super_admin policy on that table. No SECURITY DEFINER bypass needed — preserves the "4 doors" invariant in CLAUDE.md §7.';
--> statement-breakpoint

COMMENT ON FUNCTION prevent_system_evaluator_role_category_delete() IS
    'Trigger function attached to BEFORE DELETE on evaluator_role_categories. Rejects DELETE of any row with is_system=true. Defense in depth with the CHECK evaluator_role_categories_system_always_active: CHECK blocks soft-delete via UPDATE is_active=false, this trigger blocks hard-delete. Together they make is_system=true rows immutable in their lifecycle state.';
