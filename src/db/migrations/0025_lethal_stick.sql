-- Sonar — M0025: scales (per-company catalog of Likert answer scales).
--
-- A 360 cycle answers every question on ONE Likert scale. Until now the
-- response screen hardcoded the agreement scale (LIKERT_LABELS in
-- src/components/ui/Likert.tsx). This migration makes the scale a
-- first-class, per-company catalog so a cycle can pick "Concordância",
-- "Frequência", "Satisfação", or an admin-defined custom (client request,
-- 2026-06-08). The cycle wiring (cycles.scale_id + the frozen
-- cycles.scale_labels) lands in the NEXT migration (M0026); this one only
-- creates the catalog + its 3 system seeds.
--
-- Design (decisions 2026-06-08):
--   - Exactly 5 ordered labels (Likert/score are 1–5 system-wide). Enforced
--     by the function-based CHECK scales_labels_valid + zod (app, E5).
--   - System scales are VIEW-ONLY: locked against soft-delete (CHECK) and
--     hard-delete (BEFORE DELETE trigger), mirroring evaluator_role_categories
--     (M0013/M0024). Admins create customs to vary.
--   - NO member RLS policy. Members render the response screen from the
--     FROZEN cycles.scale_labels (M0026), never the live catalog, so they
--     need no read access here — tighter least-privilege than
--     evaluator_role_categories (whose reports read display_name live).
--
-- SECURITY DEFINER "4 doors" invariant (CLAUDE.md §7 / ANONYMITY.md §3.8.1)
-- is UNCHANGED: all 4 functions added here are SECURITY INVOKER
-- (scale_labels_valid is pure validation; the seed/trigger/guard functions
-- inherit the super_admin context that creates companies).

CREATE TABLE "scales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"labels" text[] NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scales_company_id_name_unique" UNIQUE("company_id","name"),
	CONSTRAINT "scales_name_not_empty" CHECK (length(trim("scales"."name")) > 0),
	CONSTRAINT "scales_system_always_active" CHECK (NOT ("scales"."is_system" = true AND "scales"."is_active" = false))
);
--> statement-breakpoint
ALTER TABLE "scales" ADD CONSTRAINT "scales_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scales_company_id_idx" ON "scales" USING btree ("company_id");--> statement-breakpoint

-- ===== Label validation (function-based CHECK) =====
-- A plain column CHECK cannot iterate an array; this IMMUTABLE helper does.
-- SECURITY INVOKER, pure validation — NOT a SECURITY DEFINER door. Must be
-- created BEFORE the constraint that references it.
CREATE OR REPLACE FUNCTION scale_labels_valid(p_labels text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
    SELECT p_labels IS NOT NULL
       AND cardinality(p_labels) = 5
       AND NOT EXISTS (
           SELECT 1 FROM unnest(p_labels) AS label
           WHERE label IS NULL OR length(btrim(label)) = 0
       );
$$;
--> statement-breakpoint

ALTER TABLE "scales"
    ADD CONSTRAINT "scales_labels_valid" CHECK (scale_labels_valid("labels"));
--> statement-breakpoint

-- ===== RLS: scales =====

ALTER TABLE "scales" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "scales" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- super_admin: full access across all companies (transversal role).
CREATE POLICY "scales_super_admin_all" ON "scales"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

-- admin: full access within own company. Admin manages scales (creating
-- customs, archiving customs). System rows are still protected from
-- delete/deactivate by the CHECK + BEFORE DELETE trigger below, regardless
-- of policy.
CREATE POLICY "scales_admin_company_scope" ON "scales"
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

-- NO member policy: members render the response screen from the frozen
-- cycles.scale_labels (M0026), never this live catalog. With FORCE RLS and
-- no matching policy, a member read returns zero rows (fail-closed) — the
-- intended least-privilege posture.

GRANT SELECT, INSERT, UPDATE, DELETE ON "scales" TO sonar_app;
--> statement-breakpoint

-- ===== Triggers + guards =====

-- Standard updated_at maintenance, reusing the shared function from M0000.
CREATE TRIGGER scales_set_updated_at
BEFORE UPDATE ON "scales"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

-- BEFORE DELETE guard. Rejects DELETE of is_system=true rows. Paired with
-- the CHECK scales_system_always_active (blocks soft-delete via UPDATE
-- is_active=false): together they make system scales immutable in lifecycle
-- (view-only). SECURITY INVOKER.
CREATE OR REPLACE FUNCTION prevent_system_scale_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF OLD.is_system = true THEN
        RAISE EXCEPTION 'Cannot delete system scale'
            USING DETAIL = format(
                'scale %s (name=%s) has is_system=true; system scales are view-only and cannot be removed (decision 2026-06-08)',
                OLD.id, OLD.name
            );
    END IF;
    RETURN OLD;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER scales_prevent_system_delete
BEFORE DELETE ON "scales"
FOR EACH ROW EXECUTE FUNCTION prevent_system_scale_delete();
--> statement-breakpoint

-- ===== Seed: 3 system scales per company =====

CREATE OR REPLACE FUNCTION seed_default_scales(p_company_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    -- Defensive: a malformed call path (trigger wrapper or backfill loop)
    -- might pass a stale id. Surface the error explicitly rather than no-op.
    IF NOT EXISTS (SELECT 1 FROM companies WHERE id = p_company_id) THEN
        RAISE EXCEPTION 'Company % not found', p_company_id;
    END IF;

    -- The 3 system scales (client request, 2026-06-08). Labels are PT-BR
    -- (per-company seed, Jobin pilot is PT-BR). "Concordância" reproduces the
    -- prior hardcoded LIKERT_LABELS so existing behavior is preserved when a
    -- cycle defaults to it (M0026 backfill). System scales are view-only, so
    -- unlike evaluator_role_categories there is no rename path — ON CONFLICT
    -- (company_id, name) DO NOTHING only matters for backfill idempotency.
    INSERT INTO scales (company_id, name, labels, is_system)
    VALUES
        (p_company_id, 'Concordância',
            ARRAY['Discordo totalmente', 'Discordo', 'Neutro', 'Concordo', 'Concordo totalmente'], true),
        (p_company_id, 'Frequência',
            ARRAY['Nunca', 'Raramente', 'Às vezes', 'Frequentemente', 'Sempre'], true),
        (p_company_id, 'Satisfação',
            ARRAY['Muito insatisfeito', 'Insatisfeito', 'Neutro', 'Satisfeito', 'Muito satisfeito'], true)
    ON CONFLICT (company_id, name) DO NOTHING;
END;
$$;
--> statement-breakpoint

-- Revoke EXECUTE from PUBLIC (PostgreSQL grants it by default). The function
-- is intended only for the trigger wrapper and the migration backfill;
-- sonar_app must not call it directly (defense in depth — no back door for
-- unauthorized seeding even if a future role gained INSERT on scales).
REVOKE EXECUTE ON FUNCTION seed_default_scales(uuid) FROM PUBLIC;
--> statement-breakpoint

-- Trigger wrapper. SECURITY INVOKER inherits the inserting user's session
-- context (super_admin per companies_super_admin_all), so the INSERT into
-- scales is admitted by scales_super_admin_all. No GRANT EXECUTE needed — a
-- trigger function is callable only via trigger context.
CREATE OR REPLACE FUNCTION seed_scales_for_company()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    PERFORM seed_default_scales(NEW.id);
    RETURN NEW;
END;
$$;
--> statement-breakpoint

-- New-company autoseed: every INSERT into companies seeds the 3 system
-- scales. AFTER INSERT so NEW.id is definitive.
CREATE TRIGGER companies_seed_scales
AFTER INSERT ON "companies"
FOR EACH ROW EXECUTE FUNCTION seed_scales_for_company();
--> statement-breakpoint

-- ===== Backfill: seed the 3 system scales into every existing company =====
-- Runs as neondb_owner (migrations role) during drizzle-kit migrate.
-- neondb_owner has BYPASSRLS, so the policies on scales would not block this
-- anyway; the super_admin session context is set as defense in depth +
-- consistency with the established backfill pattern (M0013/M0024), at zero
-- cost. Idempotent via ON CONFLICT inside the seed function.
DO $$
DECLARE
    c_id uuid;
BEGIN
    PERFORM set_config('app.current_user_role', 'super_admin', true);
    FOR c_id IN SELECT id FROM companies LOOP
        PERFORM seed_default_scales(c_id);
    END LOOP;
END;
$$;
--> statement-breakpoint

-- ===== Persistent COMMENT ON for new objects =====

COMMENT ON TABLE "scales" IS
    'Sonar — per-company catalog of Likert answer scales for 360 cycles. 3 system scales (Concordância/Frequência/Satisfação) seeded by trigger on company creation; admins add customs via /admin/escalas. Exactly 5 ordered labels (Likert 1–5). A cycle references one scale (cycles.scale_id, M0026) and FREEZES its labels at activation (cycles.scale_labels) so editing/archiving never retro-changes a running/closed cycle. Members read only the frozen copy — hence no member RLS policy. System rows are view-only (CHECK + BEFORE DELETE trigger). See PRODUCT.md (Escalas) + docs/ANONYMITY.md snapshot discipline.';
--> statement-breakpoint

COMMENT ON COLUMN "scales"."labels" IS
    'The 5 ordered Likert labels: index 0 → score 1 … index 4 → score 5. Exactly 5, each non-empty — enforced by CHECK scales_labels_valid (function-based; array validation a plain CHECK cannot express inline) and by zod at the app layer. Arity is fixed at 5 because the Likert control and the response score are 1–5 system-wide (decision 2026-06-08).';
--> statement-breakpoint

COMMENT ON COLUMN "scales"."is_system" IS
    'true for the 3 seeded scales. View-only in the UI (decision 2026-06-08 — not renamable/relabelable; admins create customs to vary). Locked against soft-delete (CHECK scales_system_always_active) AND hard-delete (BEFORE DELETE trigger scales_prevent_system_delete).';
--> statement-breakpoint

COMMENT ON FUNCTION scale_labels_valid(text[]) IS
    'Returns true iff p_labels is a 5-element text[] with no NULL and no blank (btrim) element. IMMUTABLE SECURITY INVOKER — backs the CHECK constraint scales_labels_valid. Pure validation, no RLS bypass; not a SECURITY DEFINER door (CLAUDE.md §7).';
--> statement-breakpoint

COMMENT ON FUNCTION seed_default_scales(uuid) IS
    'Seeds the 3 system scales (Concordância/Frequência/Satisfação) for a company. SECURITY INVOKER — inherits caller context (super_admin on company creation / migration backfill). Idempotent via ON CONFLICT (company_id, name) DO NOTHING. EXECUTE revoked from PUBLIC; called only by seed_scales_for_company (trigger) and the M0025 backfill.';
--> statement-breakpoint

COMMENT ON FUNCTION seed_scales_for_company() IS
    'Trigger wrapper for seed_default_scales. Fires AFTER INSERT on companies; the inserting user is always super_admin, and SECURITY INVOKER inherits that context so the INSERT into scales is admitted by scales_super_admin_all. No SECURITY DEFINER bypass — preserves the "4 doors" invariant (CLAUDE.md §7).';
