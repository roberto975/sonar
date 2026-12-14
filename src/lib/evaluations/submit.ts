import "server-only";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { withTenant, type Tx } from "@/db";
import {
  cycleAssignments,
  cycleSnapshotQuestions,
  cycleSnapshotSections,
  cycleSnapshotTemplateSections,
  cycles,
  evaluatorRoleCategories,
  pendingSubmissions,
} from "@/db/schema";
import { holdSubmissionLock } from "@/lib/anonymity/closing-lock";
import type { CompanyContext } from "@/lib/auth/context";
import { audit } from "@/lib/logger";

import { checkComments } from "./comment-quality";
import {
  keyedComments,
  sectionCommentsProblem,
  toSectionCommentMode,
} from "./section-comments";

import type {
  SubmitEvaluationResult,
  SubmitFailureReason,
} from "./submit-result";

/**
 * Sonar — record an evaluation. PRIVACY-CRITICAL (docs/ANONYMITY.md §3.7,
 * §3.9). Called by POST /api/avaliacoes (src/app/api/avaliacoes/route.ts).
 *
 * Writes the participant's answers to `pending_submissions` (which stores NO
 * evaluator identity) and flips the assignment's `is_completed`, in ONE
 * transaction, race-safe against double-submit (multiple browser tabs, or a
 * retry after a lost reply):
 *
 *   - `SELECT ... FOR UPDATE` locks the assignment row, serializing
 *     concurrent submits of the same assignment.
 *   - The INSERT runs while `is_completed` is still false (the member/admin
 *     INSERT policy on pending_submissions requires that); `is_completed`
 *     flips LAST. A second request, on acquiring the lock after the first
 *     transaction commits, re-reads `is_completed = true` and answers
 *     already_submitted before inserting — so an assignment yields exactly
 *     one set of responses.
 *   - A shared advisory lock, held for the whole transaction, orders the
 *     write against the closing shuffle (src/lib/anonymity/closing-lock.ts):
 *     a submission that saw the cycle active is in the buffer before the
 *     shuffle reads it, never left behind for a later run.
 *
 * Section comments (M0046): the text written at the end of each section
 * goes into the same buffer, in the same transaction, as rows of their own
 * (a section and a comment, no score), under the same role slug as the
 * scores. Which sections exist and whether the comment is required come
 * from the cycle and its snapshot, never from the client
 * (src/lib/evaluations/section-comments.ts).
 *
 * The closing shuffle later reads pending_submissions, groups, and writes
 * `responses`; this code never touches `responses`. The only log line is the
 * buffer_write audit event, with the cycle and a row count (CLAUDE.md §7).
 */

const SubmitPayloadSchema = z.object({
  assignmentId: z.uuid(),
  answers: z
    .array(
      z.object({
        questionId: z.uuid(),
        score: z.number().int().min(1).max(5),
        // The form locks the field at MAX_COMMENT_LENGTH (999), one below
        // this limit, which is the column's.
        comment: z.string().max(1000).nullable(),
      }),
    )
    .min(1),
  // The comment at the end of each section (M0046). Only the ones the
  // person wrote are sent. Absent in a form that was loaded before the
  // field existed: no section comments.
  sectionComments: z
    .array(
      z.object({
        sectionId: z.uuid(),
        comment: z.string().max(1000),
      }),
    )
    .default([]),
});

type Answer = z.infer<typeof SubmitPayloadSchema>["answers"][number];
type Failure = Extract<SubmitEvaluationResult, { ok: false }>;

function fail(reason: SubmitFailureReason, error: string): Failure {
  return { ok: false, reason, error };
}

/** Throws only on infrastructure failures (database down, network); every
 *  expected outcome is a value. The route turns a throw into "failed". */
export async function submitEvaluation(
  ctx: CompanyContext,
  payload: unknown,
): Promise<SubmitEvaluationResult> {
  // Members AND admins answer evaluations (M0030). super_admin is the
  // transversal Serraggio operator and never a participant. RLS on
  // pending_submissions + the cycle_assignments triggers enforce the same.
  if (ctx.role !== "member" && ctx.role !== "admin") {
    return fail("forbidden", "Apenas participantes respondem avaliações.");
  }

  const parsed = SubmitPayloadSchema.safeParse(payload);
  if (!parsed.success) return fail("invalid", "Respostas inválidas.");
  const { assignmentId, answers, sectionComments } = parsed.data;

  const answerByQuestion = new Map(answers.map((a) => [a.questionId, a]));
  if (answerByQuestion.size !== answers.length) {
    return fail("invalid", "Há respostas duplicadas.");
  }
  const commentBySectionId = new Map(
    sectionComments.map((entry) => [entry.sectionId, entry.comment.trim()]),
  );
  if (commentBySectionId.size !== sectionComments.length) {
    return fail("invalid", "Há comentários de seção duplicados.");
  }

  // Comment quality (board item 5): the same check the form runs live, so
  // this only fails for a client that skipped it. Question and section
  // comments go in one list, so one repeating the other is a duplicate.
  // Nothing about the rejected text is logged or stored.
  const commentIssues = checkComments(
    keyedComments({ answers, sectionComments }),
  );
  if (commentIssues.size > 0) {
    return fail(
      "invalid",
      "Há comentários a revisar. Veja as mensagens abaixo de cada campo.",
    );
  }

  // Captured inside the transaction, emitted only after it COMMITS: an
  // audit line for a rolled-back write would be a false trail (§3.11).
  let written: { cycleId: string; rows: number } | null = null;

  const result = await withTenant(
    ctx,
    async (tx): Promise<SubmitEvaluationResult> => {
      // Before anything is read: from here to the commit, no closing
      // shuffle can start, and one already running is waited for.
      await holdSubmissionLock(tx);
      const assignment = await lockOwnAssignment(tx, assignmentId, ctx.userId);
      if (!assignment || !assignment.snapshotTemplateId) {
        return fail("not_found", "Avaliação não encontrada.");
      }
      if (assignment.isCompleted) {
        return fail("already_submitted", "Esta avaliação já foi enviada.");
      }

      const cycle = await loadCycle(tx, assignment.cycleId);
      if (!cycle) return fail("closed", CYCLE_NOT_ACTIVE);
      const closed = checkCycleOpen(cycle, new Date());
      if (closed) return closed;

      // The evaluator's role (slug + level) is copied into each pending
      // row. The evaluator's identity is never stored.
      const category = await loadRoleCategory(
        tx,
        assignment.evaluatorRoleCategoryId,
      );
      if (!category) {
        return fail("invalid", "Categoria do avaliador inválida.");
      }

      // The authoritative question set is the snapshot: never trust the
      // client's question ids.
      const questions = await loadSnapshotQuestions(
        tx,
        assignment.snapshotTemplateId,
      );
      const mismatch = checkAnswers(
        questions,
        answerByQuestion,
        cycle.commentsRequired,
      );
      if (mismatch) return mismatch;

      // The sections of this questionnaire and the cycle's setting decide
      // which section comments are accepted and whether they are required.
      const sectionProblem = sectionCommentsProblem({
        mode: toSectionCommentMode(cycle.sectionComments),
        sectionIds: new Set(questions.map((question) => question.sectionId)),
        commentBySectionId,
      });
      if (sectionProblem) return fail("invalid", sectionProblem);

      const insertedRows = await insertPendingRows(tx, {
        cycleId: assignment.cycleId,
        evaluateeId: assignment.evaluateeId,
        category,
        questions,
        answerByQuestion,
        commentBySectionId,
      });
      // Flip is_completed LAST (the trigger sets completed_at; the flip is
      // monotonic). Requests that lost the FOR UPDATE race stopped above.
      await tx
        .update(cycleAssignments)
        .set({ isCompleted: true })
        .where(eq(cycleAssignments.id, assignmentId));

      written = { cycleId: assignment.cycleId, rows: insertedRows };
      return { ok: true };
    },
  );

  // §3.11 app-level trail: the buffer gained rows. Counts only — the line
  // carries NO evaluator, NO evaluatee, NO content (§3.7/§3.9).
  if (result.ok && written !== null) audit.bufferWrite(written);
  return result;
}

const CYCLE_NOT_ACTIVE = "Este ciclo não está ativo.";

/** The caller's OWN assignment, locked: the WHERE clause + RLS scope it
 *  (member: evaluator-scoped policy; admin: company policy + the evaluatorId
 *  filter). The FOR UPDATE is the serialization point for concurrent tabs. */
async function lockOwnAssignment(
  tx: Tx,
  assignmentId: string,
  userId: string,
) {
  const [assignment] = await tx
    .select({
      isCompleted: cycleAssignments.isCompleted,
      cycleId: cycleAssignments.cycleId,
      evaluateeId: cycleAssignments.evaluateeId,
      evaluatorRoleCategoryId: cycleAssignments.evaluatorRoleCategoryId,
      snapshotTemplateId: cycleAssignments.snapshotTemplateId,
    })
    .from(cycleAssignments)
    .where(
      and(
        eq(cycleAssignments.id, assignmentId),
        eq(cycleAssignments.evaluatorId, userId),
      ),
    )
    .for("update");
  return assignment;
}

async function loadCycle(tx: Tx, cycleId: string) {
  const [cycle] = await tx
    .select({
      status: cycles.status,
      commentsRequired: cycles.commentsRequired,
      sectionComments: cycles.sectionComments,
      windowStart: cycles.responseWindowStart,
      windowEnd: cycles.responseWindowEnd,
    })
    .from(cycles)
    .where(eq(cycles.id, cycleId))
    .limit(1);
  return cycle;
}

function checkCycleOpen(
  cycle: NonNullable<Awaited<ReturnType<typeof loadCycle>>>,
  now: Date,
): Failure | null {
  if (cycle.status !== "active") {
    return fail("closed", CYCLE_NOT_ACTIVE);
  }
  if (now < cycle.windowStart || now > cycle.windowEnd) {
    return fail("closed", "A janela de resposta está fechada.");
  }
  return null;
}

async function loadRoleCategory(tx: Tx, categoryId: string) {
  const [category] = await tx
    .select({
      slug: evaluatorRoleCategories.slug,
      hierarchyLevel: evaluatorRoleCategories.hierarchyLevel,
    })
    .from(evaluatorRoleCategories)
    .where(eq(evaluatorRoleCategories.id, categoryId))
    .limit(1);
  return category;
}

type SnapshotQuestion = {
  id: string;
  /** The snapshot section the question belongs to. */
  sectionId: string;
  supportsComment: boolean;
};

async function loadSnapshotQuestions(
  tx: Tx,
  snapshotTemplateId: string,
): Promise<SnapshotQuestion[]> {
  return tx
    .select({
      id: cycleSnapshotQuestions.id,
      sectionId: cycleSnapshotSections.id,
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
      eq(cycleSnapshotQuestions.snapshotSectionId, cycleSnapshotSections.id),
    )
    .where(
      eq(cycleSnapshotTemplateSections.snapshotTemplateId, snapshotTemplateId),
    );
}

/** Exactly one answer per snapshot question, and a comment wherever the
 *  cycle requires one. */
function checkAnswers(
  questions: SnapshotQuestion[],
  answerByQuestion: Map<string, Answer>,
  commentsRequired: boolean,
): Failure | null {
  if (questions.length !== answerByQuestion.size) {
    return fail("invalid", "Responda todas as perguntas, sem extras.");
  }
  for (const question of questions) {
    const answer = answerByQuestion.get(question.id);
    if (!answer) return fail("invalid", "Responda todas as perguntas.");
    if (
      commentsRequired &&
      question.supportsComment &&
      (answer.comment ?? "").trim() === ""
    ) {
      return fail("invalid", "Há comentário(s) obrigatório(s) em branco.");
    }
  }
  return null;
}

/**
 * One row per answer, plus one per section comment the person wrote
 * (M0046): the two shapes pending_submissions admits. Both carry the same
 * role slug and nothing about who wrote them. `is_completed` is still false
 * here, so the member/admin INSERT policy admits these rows. Returns how
 * many rows were written (the only thing the audit trail learns).
 */
async function insertPendingRows(
  tx: Tx,
  input: {
    cycleId: string;
    evaluateeId: string;
    category: { slug: string; hierarchyLevel: number };
    questions: SnapshotQuestion[];
    answerByQuestion: Map<string, Answer>;
    /** Trimmed text by snapshot section id; already checked against the
     *  questionnaire's sections. */
    commentBySectionId: Map<string, string>;
  },
): Promise<number> {
  const shared = {
    cycleId: input.cycleId,
    evaluateeId: input.evaluateeId,
    evaluatorRoleSlug: input.category.slug,
    hierarchyLevel: input.category.hierarchyLevel,
  };
  const questionRows = input.questions.map((question) => {
    const answer = input.answerByQuestion.get(question.id)!;
    const comment = (answer.comment ?? "").trim();
    return {
      ...shared,
      snapshotQuestionId: question.id,
      snapshotSectionId: null,
      score: answer.score,
      comment: comment === "" ? null : comment,
    };
  });
  const sectionRows = [...input.commentBySectionId]
    .filter(([, comment]) => comment !== "")
    .map(([sectionId, comment]) => ({
      ...shared,
      snapshotQuestionId: null,
      snapshotSectionId: sectionId,
      score: null,
      comment,
    }));
  const rows = [...questionRows, ...sectionRows];
  await tx.insert(pendingSubmissions).values(rows);
  return rows.length;
}
