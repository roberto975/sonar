ALTER TABLE "cycle_report_meta" ADD COLUMN "buckets" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
-- M0031 — non-self bucket composition for the evaluatee's report
-- (docs/ANONYMITY.md §3.5 "transparência de composição"; decision 2026-06-10).
--
-- [{ "slug": "...", "label": "Pares + Líderes + Gestores", "count": 5 }, ...]
-- written by the closing-shuffle worker from the SAME simulateGrouping run
-- that stamps responses.evaluator_role (single source of truth). slug matches
-- the stored rows (receiver category or 'general'); count is pooled
-- RESPONDENTS; array order is display order (hierarchy ascending).
--
-- Privacy line: composition is METADATA the §3.5 rule already deems shareable
-- (which categories fed a pool, with what cardinality) — never attribution.
-- No per-evaluator data enters this column, same contract as the rest of the
-- table (M0028). Member/admin read it via the existing SELECT-own-row
-- policies; only the super_admin worker writes. DDL only — no DML, no
-- set_config needed. Existing rows get '[]' (cycles finalized before M0031
-- have no stored composition; the UI hides the banner when empty).
COMMENT ON COLUMN "cycle_report_meta"."buckets" IS
  'Non-self bucket composition as displayed ([{slug,label,count}], display order). Written at close by the shuffle worker from the same grouping run that stamps responses.evaluator_role. Composition metadata only - never attribution (ANONYMITY.md 3.5).';
