-- Sonar — M0040: job title and direct leader (board request 07/12/2026,
-- items 3 and 7).
--
-- 1. users.job_title (optional, 1-100 chars) and users.direct_leader_id
--    (optional; never the person themself; always someone of the same
--    company). Filled in the collaborator forms and the Excel import.
-- 2. cycle_evaluatees: one row per person evaluated in a cycle, created at
--    activation, freezing users.job_title. The evaluation header, the
--    report and the PDF read the title from here, so a later change never
--    rewrites an old cycle. Cycles activated before this migration have no
--    rows and show no title.
--
-- Additive only. No DML: existing users start with no title and no leader.

CREATE TABLE "cycle_evaluatees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cycle_id" uuid NOT NULL,
	"evaluatee_id" uuid NOT NULL,
	"job_title" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cycle_evaluatees_cycle_evaluatee_unique" UNIQUE("cycle_id","evaluatee_id")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "job_title" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "direct_leader_id" uuid;--> statement-breakpoint
ALTER TABLE "cycle_evaluatees" ADD CONSTRAINT "cycle_evaluatees_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_evaluatees" ADD CONSTRAINT "cycle_evaluatees_evaluatee_id_users_id_fk" FOREIGN KEY ("evaluatee_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_direct_leader_id_users_id_fk" FOREIGN KEY ("direct_leader_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "users_direct_leader_id_idx" ON "users" USING btree ("direct_leader_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_job_title_length" CHECK ("users"."job_title" IS NULL OR (length(trim("users"."job_title")) > 0 AND length("users"."job_title") <= 100));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_direct_leader_not_self" CHECK ("users"."direct_leader_id" IS NULL OR "users"."direct_leader_id" <> "users"."id");
--> statement-breakpoint

-- ===== users: direct leader in the same company =====
-- Under RLS an admin cannot see another company's users, so the lookup
-- below finds nothing and rejects; super_admin sees all and the company
-- comparison rejects. Fail closed either way.
CREATE FUNCTION enforce_direct_leader_same_company()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_leader_company uuid;
BEGIN
    SELECT company_id INTO v_leader_company
    FROM users WHERE id = NEW.direct_leader_id;
    IF NOT FOUND
       OR NEW.company_id IS NULL
       OR v_leader_company IS DISTINCT FROM NEW.company_id THEN
        RAISE EXCEPTION
            'User %: the direct leader must be a user of the same company (M0040).',
            NEW.id
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_users_direct_leader_same_company
    BEFORE INSERT OR UPDATE OF direct_leader_id, company_id ON "users"
    FOR EACH ROW
    WHEN (NEW.direct_leader_id IS NOT NULL)
    EXECUTE FUNCTION enforce_direct_leader_same_company();
--> statement-breakpoint

-- ===== cycle_evaluatees: RLS (ENABLE + FORCE) =====
ALTER TABLE "cycle_evaluatees" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "cycle_evaluatees" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "cycle_evaluatees_super_admin_all" ON "cycle_evaluatees"
FOR ALL
USING (current_setting('app.current_user_role', true) = 'super_admin')
WITH CHECK (current_setting('app.current_user_role', true) = 'super_admin');
--> statement-breakpoint
-- Admin: company scope via cycle_id → cycles.company_id, the same shape as
-- cycle_assignments. INSERT comes from the activation trigger, which runs as
-- the admin who activates.
CREATE POLICY "cycle_evaluatees_admin_company_scope" ON "cycle_evaluatees"
FOR ALL
USING (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = cycle_evaluatees.cycle_id
            AND cycles.company_id::text = current_setting('app.current_company_id', true)
    )
)
WITH CHECK (
    current_setting('app.current_user_role', true) = 'admin'
    AND EXISTS (
        SELECT 1 FROM cycles
        WHERE cycles.id = cycle_evaluatees.cycle_id
            AND cycles.company_id::text = current_setting('app.current_company_id', true)
    )
);
--> statement-breakpoint
-- Member: their own row, and the people they evaluate in that cycle (the
-- evaluation header). cycle_assignments' member policy is evaluator-scoped,
-- so the subquery only sees the member's own assignments.
CREATE POLICY "cycle_evaluatees_member_read" ON "cycle_evaluatees"
FOR SELECT
USING (
    current_setting('app.current_user_role', true) = 'member'
    AND (
        evaluatee_id::text = current_setting('app.current_user_id', true)
        OR EXISTS (
            SELECT 1 FROM cycle_assignments ca
            WHERE ca.cycle_id = cycle_evaluatees.cycle_id
                AND ca.evaluatee_id = cycle_evaluatees.evaluatee_id
                AND ca.evaluator_id::text = current_setting('app.current_user_id', true)
        )
    )
);
--> statement-breakpoint
-- Frozen values: SELECT + INSERT only. ALTER DEFAULT PRIVILEGES (M0003)
-- would grant all four, so UPDATE and DELETE are revoked explicitly
-- (CLAUDE.md §7, precedent M0005). A cycle DELETE still cascades: the
-- referential action runs as the table owner.
GRANT SELECT, INSERT ON "cycle_evaluatees" TO sonar_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON "cycle_evaluatees" FROM sonar_app;
--> statement-breakpoint

-- ===== Freeze at activation =====
CREATE FUNCTION freeze_cycle_evaluatees_on_activate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    -- The evaluatees are whoever the assignments name; the activation
    -- inserts the assignments before flipping the status (activateCycle).
    INSERT INTO cycle_evaluatees (cycle_id, evaluatee_id, job_title)
    SELECT evaluatees.cycle_id, evaluatees.evaluatee_id, u.job_title
    FROM (
        SELECT DISTINCT cycle_id, evaluatee_id
        FROM cycle_assignments
        WHERE cycle_id = NEW.id
    ) AS evaluatees
    JOIN users u ON u.id = evaluatees.evaluatee_id
    ON CONFLICT (cycle_id, evaluatee_id) DO NOTHING;
    RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_cycles_freeze_evaluatees_on_activate
    AFTER UPDATE OF status ON "cycles"
    FOR EACH ROW
    WHEN (OLD.status = 'draft' AND NEW.status = 'active')
    EXECUTE FUNCTION freeze_cycle_evaluatees_on_activate();
--> statement-breakpoint

-- ===== Comments =====
COMMENT ON COLUMN "users"."job_title" IS
  'Job title (optional, 1-100 chars). Frozen per cycle in cycle_evaluatees.job_title at activation. M0040.';
--> statement-breakpoint
COMMENT ON COLUMN "users"."direct_leader_id" IS
  'Direct leader (optional): never the user themself (CHECK users_direct_leader_not_self), always of the same company (trigger trg_users_direct_leader_same_company). Org chart for the cycle wizard suggestions. M0040.';
--> statement-breakpoint
COMMENT ON TABLE "cycle_evaluatees" IS
  'One row per person evaluated in a cycle, created at draft → active by freeze_cycle_evaluatees_on_activate. Freezes job_title for the evaluation header, report and PDF. sonar_app: SELECT + INSERT only. RLS: super_admin all, admin company, member own row + people they evaluate. M0040.';
--> statement-breakpoint
COMMENT ON FUNCTION freeze_cycle_evaluatees_on_activate() IS
  'AFTER UPDATE OF status on cycles (draft → active): inserts one cycle_evaluatees row per evaluatee of the cycle''s assignments with users.job_title. SECURITY INVOKER (runs as the activating admin under RLS). M0040.';
--> statement-breakpoint
COMMENT ON FUNCTION enforce_direct_leader_same_company() IS
  'BEFORE INSERT/UPDATE OF direct_leader_id, company_id on users: the direct leader must be a visible user of the same company. SECURITY INVOKER. M0040.';
