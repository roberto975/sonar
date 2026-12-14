import type {
  SubmitEvaluationResult,
  SubmitFailureReason,
} from "./submit-result";

/**
 * Sonar — the evaluation form's call to POST /api/avaliacoes (browser side).
 *
 * Never throws: a dropped connection, a timeout page or any reply that is not
 * one of the route's typed bodies becomes { reason: "network" }, so the form
 * keeps the answers on screen and the person can click Enviar again. A retry
 * is safe: if the first request did commit, the retry answers
 * already_submitted (src/lib/evaluations/submit.ts).
 */

export interface EvaluationPayload {
  assignmentId: string;
  answers: { questionId: string; score: number; comment: string | null }[];
  /** The comments written at the end of sections (M0046); empty when the
   *  cycle has no such field or the person wrote none. */
  sectionComments: { sectionId: string; comment: string }[];
}

const NO_READABLE_REPLY: SubmitEvaluationResult = {
  ok: false,
  reason: "network",
  error: "Não foi possível falar com o servidor.",
};

const KNOWN_REASONS = new Set<SubmitFailureReason>([
  "session_expired",
  "forbidden",
  "invalid",
  "not_found",
  "already_submitted",
  "closed",
  "failed",
  "network",
]);

export async function postEvaluation(
  payload: EvaluationPayload,
): Promise<SubmitEvaluationResult> {
  let response: Response;
  try {
    response = await fetch("/api/avaliacoes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    return NO_READABLE_REPLY;
  }
  try {
    const body: unknown = await response.json();
    return isSubmitResult(body) ? body : NO_READABLE_REPLY;
  } catch {
    return NO_READABLE_REPLY;
  }
}

function isSubmitResult(body: unknown): body is SubmitEvaluationResult {
  if (typeof body !== "object" || body === null) return false;
  const candidate = body as { ok?: unknown; reason?: unknown; error?: unknown };
  if (candidate.ok === true) return true;
  return (
    candidate.ok === false &&
    KNOWN_REASONS.has(candidate.reason as SubmitFailureReason) &&
    typeof candidate.error === "string"
  );
}
