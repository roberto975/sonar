-- Sonar — M0020: cycles.draft_state for the create-cycle wizard.
--
-- The admin cycle wizard (`/admin/ciclos/[id]/edit`) builds a cycle
-- across six screens: dados básicos, avaliados, categorias
-- participantes, modelo por avaliado, respondentes por avaliado,
-- revisão. None of the middle screens can persist into
-- `cycle_assignments` directly — that table requires every row to be
-- internally consistent (NOT NULL on evaluator/evaluatee/role/
-- template + validate_cycle_assignment invariants). The wizard needs
-- somewhere to write partial state and resume from on refresh.
--
-- This column is that scratch space. Shape is documented in
-- `src/app/admin/ciclos/schema.ts` (DraftStateSchema); the Zod parse
-- happens in every server action that touches the field, so a
-- malformed JSON blob never reaches downstream readers.
--
-- The CHECK `cycles_draft_state_empty_when_active` is the backstop:
-- once a cycle activates (`activateCycle`), the source of truth
-- moves to cycle_assignments / cycle_snapshot_*, and draft_state is
-- cleared in the same statement. If a future bug forgets to clear
-- it, the CHECK rejects the UPDATE rather than letting a stale JSON
-- blob drift silently against the real assignments.
--
-- No GRANT/REVOKE: cycles already carries the four DML grants for
-- `sonar_app` (M0014). RLS policies unchanged — RLS still filters by
-- company_id.

ALTER TABLE "cycles" ADD COLUMN "draft_state" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "cycles" ADD CONSTRAINT "cycles_draft_state_empty_when_active" CHECK (("cycles"."status" = 'draft') OR ("cycles"."draft_state" = '{}'::jsonb));
