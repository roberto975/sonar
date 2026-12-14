/**
 * Sonar — the cycle's purpose (`cycles.description`).
 *
 * Required for new cycles since the board's decision of 14/12/2026: the
 * invitation carries it, every evaluation opens with it (the respondent
 * declares having read it before answering) and the report's PDF shows it.
 * Cycles started before that may have none.
 *
 * The limit lives here, apart from the wizard's Zod schema, so the client
 * form can read it without bundling the schema.
 */

export const CYCLE_PURPOSE_MAX_LENGTH = 500;
