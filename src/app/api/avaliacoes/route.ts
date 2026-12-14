import { auth } from "@/auth";
import { getCompanyContext } from "@/lib/auth/context";
import { summarizeError } from "@/lib/error-summary";
import { submitEvaluation } from "@/lib/evaluations/submit";
import type {
  SubmitEvaluationResult,
  SubmitFailureReason,
} from "@/lib/evaluations/submit-result";
import { isSameOriginRequest } from "@/lib/security/same-origin";

/**
 * Sonar — POST /api/avaliacoes: record an evaluation. PRIVACY-CRITICAL
 * (docs/ANONYMITY.md §3.7, §3.9; the write itself is
 * src/lib/evaluations/submit.ts).
 *
 * A route handler, not a server action (decision 08/12/2026, CLAUDE.md §7).
 * The form holds every answer in memory and must never lose them:
 *   - a server action's id changes on every deploy, so a form left open
 *     across a deploy could only retry by reloading the page;
 *   - the proxy answers a page POST without session with a redirect to
 *     /login, which unmounts the form. /api/* is outside the proxy, so this
 *     route answers "session_expired" instead and the form keeps the answers.
 * Every outcome is a typed JSON body (src/lib/evaluations/submit-result.ts);
 * the status code only mirrors it.
 *
 * Gates, in order: same-origin (CSRF, the check Next.js runs for server
 * actions), session, active user (the proxy's check for pages), role and
 * ownership (submitEvaluation + RLS).
 *
 * Logging: only the buffer_write audit event, on success. A failure logs
 * the error's name and code, with no ids and no message (a failed insert
 * message would carry the answers — src/lib/error-summary.ts).
 */

const STATUS: Record<SubmitFailureReason, number> = {
  session_expired: 401,
  forbidden: 403,
  invalid: 422,
  not_found: 404,
  already_submitted: 409,
  closed: 409,
  failed: 500,
  network: 502,
};

function reply(result: SubmitEvaluationResult): Response {
  return Response.json(result, {
    status: result.ok ? 200 : STATUS[result.reason],
  });
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return reply({
      ok: false,
      reason: "forbidden",
      error: "Envio recusado: origem inválida.",
    });
  }

  const session = await auth();
  if (!session?.user) {
    return reply({
      ok: false,
      reason: "session_expired",
      error: "Sua sessão expirou.",
    });
  }
  if (!session.user.isActive) {
    return reply({
      ok: false,
      reason: "forbidden",
      error: "Sua conta está desativada.",
    });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return reply({ ok: false, reason: "invalid", error: "Respostas inválidas." });
  }

  try {
    const ctx = await getCompanyContext();
    return reply(await submitEvaluation(ctx, payload));
  } catch (err) {
    console.error("[avaliacoes] submit failed:", summarizeError(err));
    return reply({
      ok: false,
      reason: "failed",
      error: "Não foi possível gravar a avaliação agora.",
    });
  }
}
