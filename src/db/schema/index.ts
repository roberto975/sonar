/**
 * Sonar — database schema (barrel export).
 *
 * PRIVACY-CRITICAL FILE TREE. The tables in this directory implement
 * the anonymity guarantees documented in docs/ANONYMITY.md. Any change
 * here must be reviewed against, at minimum:
 *
 *   - §3.1 Separação física no banco de dados — assignments,
 *          responses and response_final_comments must not share any
 *          key that reconstructs evaluator → response.
 *   - §3.2 IDs não-sequenciais — responses uses UUID v4
 *          (gen_random_uuid()), never serial integers.
 *   - §3.5 Regra de agrupamento — assignments carries both
 *          evaluator_role_original and effective_role_for_report;
 *          the latter is frozen when the cycle starts.
 *   - §3.8 Isolamento entre empresas — every tenant-scoped table
 *          carries company_id; RLS policies enforce isolation.
 *
 * Tables land in two stages:
 *   - Etapa B (non-sensitive): companies, users, onboarding_tokens,
 *     company_changes, sections, questions, templates,
 *     template_questions, cycles.
 *   - Etapa C (privacy-critical): assignments, responses,
 *     response_final_comments, plus RLS policies and the max_users
 *     trigger from PRODUCT.md §3.9.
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
export * from "./sections";
export * from "./questions";
export * from "./templates";
export * from "./template_sections";
export * from "./template_questions";
export * from "./cycles";
export * from "./cycle_snapshot_sections";
export * from "./cycle_snapshot_questions";
export * from "./cycle_snapshot_templates";
export * from "./cycle_snapshot_template_sections";
export * from "./cycle_snapshot_template_questions";
export * from "./cycle_assignments";
export * from "./pending_submissions";
export * from "./responses";
export * from "./accounts";
export * from "./sessions";
export * from "./verification_tokens";
