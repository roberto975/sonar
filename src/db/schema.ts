/**
 * Sonar — database schema.
 *
 * PRIVACY-CRITICAL FILE. This schema implements the anonymity
 * guarantees documented in docs/ANONYMITY.md. Any change here must
 * be reviewed against, at minimum:
 *
 *   - §3.1 Separação física no banco de dados — assignments,
 *          responses and response_final_comments must not share any
 *          key that reconstructs evaluator → response.
 *   - §3.2 IDs não-sequenciais — responses uses UUID v4
 *          (gen_random_uuid()), never serial integers.
 *   - §3.5 Regra de agrupamento — assignments carries both
 *          evaluator_role_original and effective_role_for_report;
 *          the latter is frozen when the cycle starts and is what
 *          the worker writes to responses.evaluator_role.
 *   - §3.8 Isolamento entre empresas — every tenant-scoped table
 *          carries company_id; RLS policies enforce isolation.
 *
 * Schema is currently empty. Tables land in two stages:
 *   - Etapa B (non-sensitive): companies, users, cycles, sections,
 *     questions, templates, template_questions.
 *   - Etapa C (privacy-critical): assignments, responses,
 *     response_final_comments, plus RLS policies and the max_users
 *     trigger from PRODUCT.md §3.9.
 */

export {};
