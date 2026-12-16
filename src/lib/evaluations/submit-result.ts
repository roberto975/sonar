/**
 * Sonar — the outcome of submitting an evaluation, shared by the server
 * (src/lib/evaluations/submit.ts, src/app/api/avaliacoes/route.ts) and the
 * form (src/lib/evaluations/post-evaluation.ts). No server imports here: the
 * client bundle includes this file.
 *
 * Every failure is a value, never a thrown error, so the form can keep the
 * answers on screen whatever happened (docs/PRODUCT.md, "Responder
 * pesquisa": if the local answers were discarded, the evaluation is
 * recorded).
 */

export type SubmitFailureReason =
  /** No session: it ended while the person was answering (12 hours after
   *  the login, or the account check; src/lib/auth/session-policy.ts). */
  | "session_expired"
  /** Cross-origin request, deactivated user, or a role that never answers. */
  | "forbidden"
  /** The answers do not match the cycle's frozen questionnaire. */
  | "invalid"
  | "not_found"
  /** Already recorded (another tab, or a retry whose first answer was lost). */
  | "already_submitted"
  /** Cycle not active, or the response window is over. */
  | "closed"
  /** The server failed. Retrying is safe: if the write did commit, the
   *  retry answers already_submitted. */
  | "failed"
  /** No readable answer from the server (connection, timeout). Same retry
   *  guarantee as "failed". */
  | "network";

export type SubmitEvaluationResult =
  | { ok: true }
  | { ok: false; reason: SubmitFailureReason; error: string };
