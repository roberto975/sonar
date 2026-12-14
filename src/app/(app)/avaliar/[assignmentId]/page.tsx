import { notFound, redirect } from "next/navigation";

import { getCompanyContext } from "@/lib/auth/context";

import { loadAssignmentForResponse } from "../queries";
import EvaluationSession from "./EvaluationSession";

/**
 * Sonar — evaluation response screen.
 *
 * Loads the member's OWN assignment (RLS-scoped) + the frozen
 * questionnaire, guards the answerable state, and hands it to the client:
 * first the introduction with the declaration, then the controlled form
 * (EvaluationSession). The form sends the answers to POST /api/avaliacoes
 * (src/lib/evaluations/submit.ts); this page only loads and guards.
 *
 * Guards: an assignment the member doesn't own (or that doesn't exist)
 * 404s; a completed assignment, a non-active cycle, or a closed response
 * window send the member back to the dashboard (nothing to do here).
 */
export default async function AvaliarPage(props: {
  params: Promise<{ assignmentId: string }>;
}) {
  const { assignmentId } = await props.params;
  const ctx = await getCompanyContext();

  const result = await loadAssignmentForResponse(
    ctx,
    ctx.userId,
    assignmentId,
  );

  if (!result.ok) {
    if (result.reason === "not_found") notFound();
    redirect("/dashboard");
  }

  return <EvaluationSession assignment={result.data} />;
}
