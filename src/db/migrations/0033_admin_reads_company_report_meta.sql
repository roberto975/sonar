-- M0033 — admin reads company report meta (PRODUCT decision 2026-06-10).
--
-- REVERSES the M0028/M0030 stance ("admin sees completion status only,
-- never report content"). Roberto's product decision of 2026-06-10: the
-- admin can download each evaluatee's report PDF and a final-scores
-- spreadsheet from the cycle page. Rationale: the organization is a
-- recipient of the results (docs/LIMITS.md §1 already treats org access
-- as a given — the defense against administrative misuse is transparency
-- + contract, not hiding the report); the content is the POST-grouping
-- aggregate, identical to what the evaluatee sees, so evaluator anonymity
-- is untouched (buckets ≥3, no evaluator_id anywhere in the chain).
--
-- The new policy is company-scoped via EXISTS on cycles: cycles itself is
-- RLS-protected, so the subquery only matches cycles the admin's tenant
-- context can see — the recursive-RLS pattern documented in
-- docs/ANONYMITY.md §3.8.1. The narrower M0030 self-read policy becomes
-- redundant (the admin's own row is inside the company) and is dropped to
-- keep the policy surface minimal and readable.

DROP POLICY "cycle_report_meta_admin_read_own" ON "cycle_report_meta";
--> statement-breakpoint

CREATE POLICY "cycle_report_meta_admin_read_company" ON "cycle_report_meta"
FOR SELECT
USING (
	current_setting('app.current_user_role', true) = 'admin'
	AND EXISTS (
		SELECT 1 FROM "cycles" c
		WHERE c.id = "cycle_report_meta".cycle_id
	)
);
