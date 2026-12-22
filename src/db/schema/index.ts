/**
 * Sonar — database schema (barrel export).
 *
 * PRIVACY-CRITICAL FILE TREE. The tables in this directory implement
 * the anonymity guarantees documented in docs/ANONYMITY.md. Any change
 * here must be reviewed against, at minimum:
 *
 *   - §3.1 Separação física no banco de dados — cycle_assignments
 *          (identity, completion bit) and responses/pending_submissions
 *          (content) must not share any key that reconstructs
 *          evaluator → response.
 *   - §3.2 IDs não-sequenciais — responses uses UUID v4
 *          (gen_random_uuid()), never serial integers.
 *   - §3.5 Regra de agrupamento — applied ONCE by the closing-shuffle
 *          worker over the final respondent set; the post-grouping slug
 *          lands in responses.evaluator_role and the displayed bucket
 *          composition in cycle_report_meta.buckets (M0031). Nothing is
 *          frozen on cycle_assignments (the old
 *          evaluator_role_original/effective_role_for_report design was
 *          dropped; the C1 comment model also dropped
 *          response_final_comments — neither exists).
 *   - §3.8 Isolamento entre empresas — every tenant-scoped table
 *          carries company_id (directly or via parent); RLS policies
 *          (ENABLE + FORCE) enforce isolation.
 *
 * Shared SQL helpers (created in migrations, invisible to Drizzle):
 *   - set_updated_at() — generic BEFORE UPDATE trigger function that
 *     refreshes updated_at = now(). Created in migration 0000.
 *     Every table with updated_at attaches a per-table trigger that
 *     calls it. Never set updated_at from application code.
 */

export * from "./companies";
export * from "./users";
export * from "./onboarding_tokens";
export * from "./company_changes";
export * from "./evaluator_role_categories";
export * from "./scales";
export * from "./sections";
export * from "./questions";
export * from "./templates";
export * from "./template_sections";
export * from "./cycles";
export * from "./cycle_snapshot_sections";
export * from "./cycle_snapshot_questions";
export * from "./cycle_snapshot_templates";
export * from "./cycle_snapshot_template_sections";
export * from "./cycle_assignments";
export * from "./cycle_evaluatees";
export * from "./pending_submissions";
export * from "./responses";
export * from "./cycle_report_meta";
export * from "./report_releases";
export * from "./accounts";
export * from "./sessions";
export * from "./verification_tokens";
