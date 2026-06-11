"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { withTenant } from "@/db";
import {
  cycleAssignments,
  cycleSnapshotQuestions,
  cycleSnapshotSections,
  cycleSnapshotTemplateSections,
  cycles,
  evaluatorRoleCategories,
  pendingSubmissions,
} from "@/db/schema";
import { getCompanyContext } from "@/lib/auth/context";
import { audit } from "@/lib/logger";

/**
 * Sonar — submit an evaluation (Sprint 3 F5). PRIVACY-CRITICAL.
 *
 * Writes the participant's answers to `pending_submissions` (which stores NO
 * evaluator identity — docs/ANONYMITY.md §3.9) and flips the assignment's
 * `is_completed`, in ONE transaction, race-safe against double-submit
 * (multiple browser tabs):
 *
 *   - `SELECT ... FOR UPDATE` locks the assignment row, serializing
 *     concurrent submits of the same assignment.
 *   - The INSERT runs while `is_completed` is still false (the member/admin
 *     INSERT policy on pending_submissions requires that); we flip
 *     `is_completed` LAST. A second tab, on acquiring the lock after the
 *     first transaction commits, re-reads `is_completed = true` and aborts
 *     before inserting — so a given assignment yields exactly one set of
 *     responses, no duplicates.
 *
 * The shuffle worker (F6) later reads pending_submissions, groups, and
 * writes `responses`; this action never touches `responses`. No logging of
 * evaluator identity or answer content here (CLAUDE.md §7).
 */

const SubmitResponsesSchema = z.object({
  assignmentId: z.uuid(),
  answers: z
    .array(
      z.object({
        questionId: z.uuid(),
        score: z.number().int().min(1).max(5),
        comment: z.string().max(1000).nullable(),
      }),
    )
    .min(1),
});

export type SubmitResponsesResult =
  | { ok: true }
  | { ok: false; error: string; alreadySubmitted?: boolean };

export async function submitResponses(
  payload: unknown,
): Promise<SubmitResponsesResult> {
  const ctx = await getCompanyContext();
  // Members AND admins respond to evaluations: PRODUCT eligibility includes
  // both (the cycle wizard offers admins as evaluatees/evaluators). super_admin
  // is the transversal Serraggio operator — never a participant — so it stays
  // out. The per-role write path is enforced below by RLS (pending_submissions
  // member/admin INSERT) + the cycle_assignments triggers (M0030).
  if (ctx.role !== "member" && ctx.role !== "admin") {
    return { ok: false, error: "Apenas participantes respondem avaliações." };
  }

  const parsed = SubmitResponsesSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: "Respostas inválidas." };
  }
  const { assignmentId, answers } = parsed.data;

  // Reject duplicate question ids in the payload before touching the DB.
  const answerByQuestion = new Map(answers.map((a) => [a.questionId, a]));
  if (answerByQuestion.size !== answers.length) {
    return { ok: false, error: "Há respostas duplicadas." };
  }

  // Captured inside the transaction, emitted only after it COMMITS — an
  // audit line for a rolled-back write would be a false trail (§3.11).
  let written: { cycleId: string; rows: number } | null = null;

  try {
    const result = await withTenant(
      ctx,
      async (tx): Promise<SubmitResponsesResult> => {
        // 1. Lock the assignment — the WHERE clause + RLS scope it to the
        //    caller's OWN assignment (member: evaluator-scoped policy; admin:
        //    company policy + the evaluatorId filter). The FOR UPDATE is the
        //    serialization point for concurrent tabs.
        const [assignment] = await tx
          .select({
            isCompleted: cycleAssignments.isCompleted,
            cycleId: cycleAssignments.cycleId,
            evaluateeId: cycleAssignments.evaluateeId,
            evaluatorRoleCategoryId:
              cycleAssignments.evaluatorRoleCategoryId,
            snapshotTemplateId: cycleAssignments.snapshotTemplateId,
          })
          .from(cycleAssignments)
          .where(
            and(
              eq(cycleAssignments.id, assignmentId),
              eq(cycleAssignments.evaluatorId, ctx.userId),
            ),
          )
          .for("update");

        if (!assignment || !assignment.snapshotTemplateId) {
          return { ok: false, error: "Avaliação não encontrada." };
        }
        if (assignment.isCompleted) {
          return {
            ok: false,
            error: "Esta avaliação já foi enviada.",
            alreadySubmitted: true,
          };
        }

        // 2. Cycle must be active and within the response window.
        const [cycle] = await tx
          .select({
            status: cycles.status,
            commentsRequired: cycles.commentsRequired,
            windowStart: cycles.responseWindowStart,
            windowEnd: cycles.responseWindowEnd,
          })
          .from(cycles)
          .where(eq(cycles.id, assignment.cycleId))
          .limit(1);
        if (!cycle || cycle.status !== "active") {
          return { ok: false, error: "Este ciclo não está ativo." };
        }
        const now = new Date();
        if (now < cycle.windowStart || now > cycle.windowEnd) {
          return { ok: false, error: "A janela de resposta está fechada." };
        }

        // 3. The assignment's evaluator role (slug + level) is snapshotted
        //    into each pending row. The evaluator's identity is never stored.
        const [category] = await tx
          .select({
            slug: evaluatorRoleCategories.slug,
            hierarchyLevel: evaluatorRoleCategories.hierarchyLevel,
          })
          .from(evaluatorRoleCategories)
          .where(
            eq(
              evaluatorRoleCategories.id,
              assignment.evaluatorRoleCategoryId,
            ),
          )
          .limit(1);
        if (!category) {
          return { ok: false, error: "Categoria do avaliador inválida." };
        }

        // 4. The authoritative question set is the snapshot — validate the
        //    payload against it (never trust the client's question ids).
        const questionRows = await tx
          .select({
            id: cycleSnapshotQuestions.id,
            supportsComment: cycleSnapshotQuestions.supportsComment,
          })
          .from(cycleSnapshotTemplateSections)
          .innerJoin(
            cycleSnapshotSections,
            eq(
              cycleSnapshotSections.id,
              cycleSnapshotTemplateSections.snapshotSectionId,
            ),
          )
          .innerJoin(
            cycleSnapshotQuestions,
            eq(
              cycleSnapshotQuestions.snapshotSectionId,
              cycleSnapshotSections.id,
            ),
          )
          .where(
            eq(
              cycleSnapshotTemplateSections.snapshotTemplateId,
              assignment.snapshotTemplateId,
            ),
          );

        if (questionRows.length !== answers.length) {
          return {
            ok: false,
            error: "Responda todas as perguntas, sem extras.",
          };
        }
        for (const question of questionRows) {
          const answer = answerByQuestion.get(question.id);
          if (!answer) {
            return { ok: false, error: "Responda todas as perguntas." };
          }
          if (
            cycle.commentsRequired &&
            question.supportsComment &&
            (answer.comment ?? "").trim() === ""
          ) {
            return {
              ok: false,
              error: "Há comentário(s) obrigatório(s) em branco.",
            };
          }
        }

        // 5. Insert one row per answer. `is_completed` is still false here,
        //    so the member/admin INSERT policy admits these rows.
        await tx.insert(pendingSubmissions).values(
          questionRows.map((question) => {
            const answer = answerByQuestion.get(question.id)!;
            const trimmed = (answer.comment ?? "").trim();
            return {
              cycleId: assignment.cycleId,
              evaluateeId: assignment.evaluateeId,
              snapshotQuestionId: question.id,
              evaluatorRoleSlug: category.slug,
              hierarchyLevel: category.hierarchyLevel,
              score: answer.score,
              comment: trimmed === "" ? null : trimmed,
            };
          }),
        );

        // 6. Flip is_completed LAST (the trigger sets completed_at; the
        //    flip is monotonic). Tabs that lost the FOR UPDATE race aborted
        //    at step 1 and never reach here.
        await tx
          .update(cycleAssignments)
          .set({ isCompleted: true })
          .where(eq(cycleAssignments.id, assignmentId));

        written = {
          cycleId: assignment.cycleId,
          rows: questionRows.length,
        };
        return { ok: true };
      },
    );

    // §3.11 app-level trail: the buffer gained rows. Counts only — the
    // line carries NO evaluator, NO evaluatee, NO content (§3.7/§3.9).
    if (result.ok && written !== null) {
      audit.bufferWrite(written);
    }
    return result;
  } catch {
    return {
      ok: false,
      error: "Não foi possível enviar a avaliação. Tente novamente.",
    };
  }
}
