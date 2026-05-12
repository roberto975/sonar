-- Migration 0006 — cycle structure: sections + questions + templates + template_questions
--
-- Context:
--   - docs/PRODUCT.md §1 (modelo conceitual: Seção / Pergunta /
--     Template / Assignment) and §2.3 (Tela 3 do wizard: criação de
--     perguntas, seções e templates).
--   - docs/ANONYMITY.md §3.8 + §3.8.1 (multi-tenant via RLS; subquery
--     pattern for tables that derive tenancy from a parent; RLS
--     recursive via parent's own RLS).
--   - CLAUDE.md §7 (is_active precedent for tenant-scoped tables
--     referenced by historical data; explicit GRANT per table; RLS
--     ENABLE + FORCE non-negotiable).
--
-- Four tables, all tenant-scoped:
--   - sections: company_id direct → standard RLS on company_id.
--   - questions: no company_id → RLS subquery on sections.
--   - templates: company_id direct → standard RLS on company_id.
--   - template_questions: junction with COMPOSITE PK (template_id,
--     question_id) — no surrogate id, the natural pair both keys the
--     row and structurally rejects "same question twice in the same
--     template". RLS subquery on templates.
--
-- Lifecycle:
--   - sections, questions, templates carry `is_active` for soft-delete
--     (each may be referenced by historical responses/assignments and
--     must not be hard-removed).
--   - template_questions is a pure link; deleting the row unlinks
--     without losing history (responses reference question_id direct).
--
-- Privileges: full 4 DML to sonar_app on all 4 tables (default chain
-- from M0003 + explicit GRANT per CLAUDE.md §7). No REVOKEs needed —
-- these tables are admin-managed and members read freely.
--
-- Policies (3 per table, 12 total):
--   - super_admin: FOR ALL (operational debugging + setup)
--   - admin: FOR ALL within own company (or own-company-via-parent)
--   - member: FOR SELECT within own company (members need to read
--     all four for the response screen)

-- ----------------------------------------------------------------------
-- Drizzle-generated section
-- ----------------------------------------------------------------------

CREATE TABLE "sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"section_id" uuid NOT NULL,
	"text" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "template_questions" (
	"template_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "template_questions_template_id_question_id_pk" PRIMARY KEY("template_id","question_id")
);
--> statement-breakpoint
ALTER TABLE "sections" ADD CONSTRAINT "sections_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "templates" ADD CONSTRAINT "templates_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_questions" ADD CONSTRAINT "template_questions_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_questions" ADD CONSTRAINT "template_questions_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint

-- ----------------------------------------------------------------------
-- Manual additions: triggers + RLS + policies + GRANTs + COMMENT ON
-- ----------------------------------------------------------------------

-- ===== set_updated_at triggers (sections, questions, templates) =====
-- template_questions has no updated_at — junction rows change only by
-- position updates, which we deliberately don't audit at the trigger
-- level (template-level audit covers it if needed later).

CREATE TRIGGER sections_set_updated_at
BEFORE UPDATE ON "sections"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

CREATE TRIGGER questions_set_updated_at
BEFORE UPDATE ON "questions"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

CREATE TRIGGER templates_set_updated_at
BEFORE UPDATE ON "templates"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

-- ===== sections =====

ALTER TABLE "sections" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sections" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY "sections_super_admin_all" ON "sections"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

CREATE POLICY "sections_admin_company_scope" ON "sections"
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

CREATE POLICY "sections_member_company_read" ON "sections"
FOR SELECT
USING (
	current_setting('app.current_user_role', true) = 'member'
	AND company_id::text = current_setting('app.current_company_id', true)
);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON "sections" TO sonar_app;
--> statement-breakpoint

-- ===== questions =====
-- Tenant scope derived via section_id → sections.company_id. The
-- subquery is itself subject to RLS on sections, so when admin@A
-- queries questions, the inner EXISTS only resolves sections in
-- company A (RLS recursiva via subqueries — ANONYMITY.md §3.8.1).

ALTER TABLE "questions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "questions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY "questions_super_admin_all" ON "questions"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

-- This policy depends on the structure of the sections table
-- (specifically sections.id and sections.company_id). If sections
-- schema changes, verify this policy still produces the intended scope.
CREATE POLICY "questions_admin_company_scope" ON "questions"
FOR ALL
USING (
	current_setting('app.current_user_role', true) = 'admin'
	AND EXISTS (
		SELECT 1 FROM sections
		WHERE sections.id = questions.section_id
		  AND sections.company_id::text = current_setting('app.current_company_id', true)
	)
)
WITH CHECK (
	current_setting('app.current_user_role', true) = 'admin'
	AND EXISTS (
		SELECT 1 FROM sections
		WHERE sections.id = questions.section_id
		  AND sections.company_id::text = current_setting('app.current_company_id', true)
	)
);
--> statement-breakpoint

CREATE POLICY "questions_member_company_read" ON "questions"
FOR SELECT
USING (
	current_setting('app.current_user_role', true) = 'member'
	AND EXISTS (
		SELECT 1 FROM sections
		WHERE sections.id = questions.section_id
		  AND sections.company_id::text = current_setting('app.current_company_id', true)
	)
);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON "questions" TO sonar_app;
--> statement-breakpoint

-- ===== templates =====

ALTER TABLE "templates" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "templates" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY "templates_super_admin_all" ON "templates"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

CREATE POLICY "templates_admin_company_scope" ON "templates"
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

CREATE POLICY "templates_member_company_read" ON "templates"
FOR SELECT
USING (
	current_setting('app.current_user_role', true) = 'member'
	AND company_id::text = current_setting('app.current_company_id', true)
);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON "templates" TO sonar_app;
--> statement-breakpoint

-- ===== template_questions =====
-- Junction. Tenant scope derived via template_id → templates.company_id.
-- Same subquery-on-parent pattern as questions (via sections), and
-- benefits from the RLS recursiva property (ANONYMITY.md §3.8.1).

ALTER TABLE "template_questions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "template_questions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY "template_questions_super_admin_all" ON "template_questions"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint

-- This policy depends on BOTH the templates and questions tables.
-- The templates EXISTS scopes the template_id to admin's company;
-- the questions EXISTS scopes the question_id via RLS recursiva
-- (the inner SELECT is filtered by questions' own policy, which
-- itself goes through sections — admin only sees questions in their
-- company). Both subqueries together prevent: (a) writing a junction
-- with a template in another company AND (b) writing a junction with
-- a question in another company. If only the templates subquery
-- existed, admin@A could link question_B into template_A — that
-- vector is closed by the questions subquery.
--
-- The USING clause carries both subqueries for symmetry: even if a
-- cross-company row sneaks in via raw SQL (super_admin one-off),
-- admin doesn't see it through this policy and cannot interact with
-- it. Debugging such rows requires super_admin context.
CREATE POLICY "template_questions_admin_company_scope" ON "template_questions"
FOR ALL
USING (
	current_setting('app.current_user_role', true) = 'admin'
	AND EXISTS (
		SELECT 1 FROM templates
		WHERE templates.id = template_questions.template_id
		  AND templates.company_id::text = current_setting('app.current_company_id', true)
	)
	AND EXISTS (
		SELECT 1 FROM questions
		WHERE questions.id = template_questions.question_id
	)
)
WITH CHECK (
	current_setting('app.current_user_role', true) = 'admin'
	AND EXISTS (
		SELECT 1 FROM templates
		WHERE templates.id = template_questions.template_id
		  AND templates.company_id::text = current_setting('app.current_company_id', true)
	)
	AND EXISTS (
		SELECT 1 FROM questions
		WHERE questions.id = template_questions.question_id
	)
);
--> statement-breakpoint

CREATE POLICY "template_questions_member_company_read" ON "template_questions"
FOR SELECT
USING (
	current_setting('app.current_user_role', true) = 'member'
	AND EXISTS (
		SELECT 1 FROM templates
		WHERE templates.id = template_questions.template_id
		  AND templates.company_id::text = current_setting('app.current_company_id', true)
	)
	AND EXISTS (
		SELECT 1 FROM questions
		WHERE questions.id = template_questions.question_id
	)
);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON "template_questions" TO sonar_app;
--> statement-breakpoint

-- ----------------------------------------------------------------------
-- Persistent COMMENT ON for the new objects.
-- ----------------------------------------------------------------------

COMMENT ON TABLE "sections" IS
	'Sonar — thematic grouping of questions ("Comportamental", "Engajamento", etc.). Tenant-scoped via company_id. RLS standard triplet (super_admin all / admin full within company / member SELECT within company). Soft-delete via is_active per CLAUDE.md §7 precedent — historical reports may reference archived sections.';
--> statement-breakpoint

COMMENT ON TABLE "questions" IS
	'Sonar — individual Likert 1-5 questions belonging to a section. Tenant scope DERIVED via section_id → sections.company_id (not stored directly on this row). RLS policies cross-table via EXISTS subquery on sections; the inner query is itself RLS-protected (ANONYMITY.md §3.8.1 "RLS recursiva via subqueries"), so admin@A''s subquery naturally only resolves sections in company A. Soft-delete via is_active — questions referenced by past responses are never hard-deleted.';
--> statement-breakpoint

COMMENT ON TABLE "templates" IS
	'Sonar — named subset of questions, used at cycle creation to define which questions a particular evaluator answers about a particular evaluatee. Tenant-scoped via company_id. Reusable across cycles (the same "Liderança completa" template can apply to many evaluatees over many cycles). Soft-delete via is_active. The composition lives in template_questions.';
--> statement-breakpoint

COMMENT ON TABLE "template_questions" IS
	'Sonar — JUNCTION TABLE linking templates to the questions they contain, with `position` for UI ordering. Composite PRIMARY KEY (template_id, question_id) — no surrogate id, the natural pair structurally rejects "same question added twice to the same template". Not a domain entity: adding INSERTs, removing DELETEs, reordering UPDATEs position. No is_active — the row itself IS the link, and historical responses reference question_id directly (not the junction). Tenant scope derived via template_id → templates.company_id (RLS recursiva via subqueries — ANONYMITY.md §3.8.1).';
--> statement-breakpoint

COMMENT ON COLUMN "template_questions"."position" IS
	'Plain integer for UI ordering. NO unique constraint per (template_id, position) — the UI inserts new rows with generous spacing (100, 200, 300, ...) so a new question can land between two existing ones as 150 without renumbering. If reordering UX ever needs continuous numeric positions, migrate this column to numeric and use float midpoints (recorded in TODO.md).';
--> statement-breakpoint

COMMENT ON COLUMN "questions"."text" IS
	'The question prompt shown to evaluators (e.g., "How well does this person communicate under pressure?"). The Likert 1-5 scale is implicit — it lives in the response UI and in the responses.score CHECK constraint (Etapa C). Prompt text is owned by the company''s admin and may be edited; historical responses keep their numeric score independent of any future edits to the prompt.';
--> statement-breakpoint

COMMENT ON COLUMN "sections"."is_active" IS
	'Soft-delete flag. UI hides is_active=false sections from new templates and from the admin section list (with an "archived" filter to recover). Historical reports / templates that reference the section continue to render normally — the row is not removed.';
--> statement-breakpoint

COMMENT ON COLUMN "questions"."is_active" IS
	'Soft-delete flag. UI hides is_active=false questions from new templates. Existing template_questions rows that reference this question stay valid; the question continues to appear in historical reports referencing past responses.';
--> statement-breakpoint

COMMENT ON COLUMN "templates"."is_active" IS
	'Soft-delete flag. UI hides is_active=false templates from new cycle creation. Templates referenced by past assignments stay valid — the audit trail of "this evaluator used this template" is preserved.';
