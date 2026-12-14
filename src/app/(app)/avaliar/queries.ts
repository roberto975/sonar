import { and, asc, eq, inArray } from "drizzle-orm";

import { withTenant } from "@/db";
import {
  cycleAssignments,
  cycleEvaluatees,
  cycleSnapshotQuestions,
  cycleSnapshotSections,
  cycleSnapshotTemplateSections,
  cycles,
  evaluatorRoleCategories,
  users,
} from "@/db/schema";
import { type CompanyContext } from "@/lib/auth/context";
import {
  toSectionCommentMode,
  type SectionCommentMode,
} from "@/lib/evaluations/section-comments";

/**
 * Sonar — evaluation response screen (/avaliar) loader.
 *
 * Reads the assignment the member must answer + the cycle's frozen
 * questionnaire from the immutable snapshot. Runs under `withTenant(ctx)`:
 * member RLS (`cycle_assignments_member_own` → evaluator_id = me) plus the
 * snapshot tables' `*_member_company_read` policies scope every row, so we
 * never WHERE on company_id ourselves.
 *
 * Privacy (docs/ANONYMITY.md): this module reads ONLY the questionnaire +
 * the assignment metadata. It NEVER touches `responses` or
 * `pending_submissions` — the answers the member types live in client
 * state until the submit path (Sprint 3 F5) writes them. Joining `users`
 * on evaluatee_id is the evaluator's own context ("you are evaluating
 * Carla"), not a leak — same rationale as the dashboard's pending list.
 */

export interface ResponseQuestion {
  id: string;
  text: string;
  /** "Como interpretar esta pergunta", frozen at activation (M0039). */
  description: string | null;
  supportsComment: boolean;
}

export interface ResponseSection {
  id: string;
  name: string;
  questions: ResponseQuestion[];
}

export interface AssignmentForResponse {
  assignmentId: string;
  cycleName: string;
  /** The cycle's purpose (wizard "Propósito", cycles.description). */
  cyclePurpose: string | null;
  /** Last instant to answer (BRT end of day). */
  responseWindowEnd: Date;
  /** The period the answers reflect on (PRODUCT.md §3.10), shown in the
   *  form's header next to the cycle name. */
  evaluationPeriodStart: Date;
  evaluationPeriodEnd: Date;
  evaluateeName: string;
  evaluateeEmail: string;
  /** Job title frozen at activation (cycle_evaluatees, M0040); null when
   *  the person had none or the cycle predates M0040. */
  evaluateeJobTitle: string | null;
  roleName: string;
  /** The evaluator's role slug; "feedback_owner" marks the identified
   *  evaluation by the feedback owner (M0043). */
  roleSlug: string;
  isSelf: boolean;
  /** The cycle tells self-assessors their answers are identified (M0038);
   *  false only for cycles created before it. */
  selfAssessmentDisclosed: boolean;
  commentsRequired: boolean;
  /** The comment at the end of each section (M0046): no field, optional or
   *  required. */
  sectionComments: SectionCommentMode;
  // Frozen Likert labels from the cycle's scale (M0026). The loader returns
  // only active cycles, whose CHECK cycles_scale_frozen_when_active guarantees
  // 5 non-null labels — the null arm is purely defensive (the Likert then
  // falls back to its built-in default agreement scale).
  scaleLabels: string[] | null;
  sections: ResponseSection[];
}

export type LoadAssignmentResult =
  | { ok: true; data: AssignmentForResponse }
  | {
      ok: false;
      reason: "not_found" | "completed" | "not_active" | "window_closed";
    };

/**
 * Load one assignment for the response screen, with guards. A member may
 * only load their OWN assignment (RLS). The only answerable state is an
 * active cycle, within its response window, not yet completed — anything
 * else returns a reason the caller maps to notFound()/redirect.
 *
 * Questions are ordered by the snapshot's `display_order` (M0022): sections
 * by their template-junction order, questions by their intra-section order.
 */
export async function loadAssignmentForResponse(
  ctx: CompanyContext,
  userId: string,
  assignmentId: string,
): Promise<LoadAssignmentResult> {
  return withTenant(ctx, async (tx) => {
    const rows = await tx
      .select({
        assignmentId: cycleAssignments.id,
        evaluatorId: cycleAssignments.evaluatorId,
        evaluateeId: cycleAssignments.evaluateeId,
        isCompleted: cycleAssignments.isCompleted,
        snapshotTemplateId: cycleAssignments.snapshotTemplateId,
        cycleName: cycles.name,
        cyclePurpose: cycles.description,
        evaluationPeriodStart: cycles.evaluationPeriodStart,
        evaluationPeriodEnd: cycles.evaluationPeriodEnd,
        cycleStatus: cycles.status,
        commentsRequired: cycles.commentsRequired,
        sectionComments: cycles.sectionComments,
        selfAssessmentDisclosed: cycles.selfAssessmentDisclosed,
        scaleLabels: cycles.scaleLabels,
        responseWindowStart: cycles.responseWindowStart,
        responseWindowEnd: cycles.responseWindowEnd,
        evaluateeName: users.name,
        evaluateeEmail: users.email,
        evaluateeJobTitle: cycleEvaluatees.jobTitle,
        roleName: evaluatorRoleCategories.displayName,
        roleSlug: evaluatorRoleCategories.slug,
      })
      .from(cycleAssignments)
      .innerJoin(cycles, eq(cycles.id, cycleAssignments.cycleId))
      .innerJoin(users, eq(users.id, cycleAssignments.evaluateeId))
      .leftJoin(
        cycleEvaluatees,
        and(
          eq(cycleEvaluatees.cycleId, cycleAssignments.cycleId),
          eq(cycleEvaluatees.evaluateeId, cycleAssignments.evaluateeId),
        ),
      )
      .innerJoin(
        evaluatorRoleCategories,
        eq(
          evaluatorRoleCategories.id,
          cycleAssignments.evaluatorRoleCategoryId,
        ),
      )
      .where(
        and(
          eq(cycleAssignments.id, assignmentId),
          eq(cycleAssignments.evaluatorId, userId),
        ),
      )
      .limit(1);

    const row = rows[0];
    if (!row || !row.snapshotTemplateId) {
      return { ok: false, reason: "not_found" };
    }
    if (row.isCompleted) return { ok: false, reason: "completed" };
    if (row.cycleStatus !== "active") return { ok: false, reason: "not_active" };

    const now = new Date();
    if (now < row.responseWindowStart || now > row.responseWindowEnd) {
      return { ok: false, reason: "window_closed" };
    }

    const sectionRows = await tx
      .select({
        id: cycleSnapshotSections.id,
        name: cycleSnapshotSections.name,
      })
      .from(cycleSnapshotTemplateSections)
      .innerJoin(
        cycleSnapshotSections,
        eq(
          cycleSnapshotSections.id,
          cycleSnapshotTemplateSections.snapshotSectionId,
        ),
      )
      .where(
        eq(
          cycleSnapshotTemplateSections.snapshotTemplateId,
          row.snapshotTemplateId,
        ),
      )
      .orderBy(asc(cycleSnapshotTemplateSections.displayOrder));

    const sectionIds = sectionRows.map((section) => section.id);
    const questionRows = sectionIds.length
      ? await tx
          .select({
            id: cycleSnapshotQuestions.id,
            text: cycleSnapshotQuestions.text,
            description: cycleSnapshotQuestions.description,
            supportsComment: cycleSnapshotQuestions.supportsComment,
            snapshotSectionId: cycleSnapshotQuestions.snapshotSectionId,
          })
          .from(cycleSnapshotQuestions)
          .where(inArray(cycleSnapshotQuestions.snapshotSectionId, sectionIds))
          .orderBy(asc(cycleSnapshotQuestions.displayOrder))
      : [];

    const sections: ResponseSection[] = sectionRows
      .map((section) => ({
        id: section.id,
        name: section.name,
        questions: questionRows
          .filter((question) => question.snapshotSectionId === section.id)
          .map((question) => ({
            id: question.id,
            text: question.text,
            description: question.description,
            supportsComment: question.supportsComment,
          })),
      }))
      .filter((section) => section.questions.length > 0);

    return {
      ok: true,
      data: {
        assignmentId: row.assignmentId,
        cycleName: row.cycleName,
        cyclePurpose: row.cyclePurpose,
        responseWindowEnd: row.responseWindowEnd,
        evaluationPeriodStart: row.evaluationPeriodStart,
        evaluationPeriodEnd: row.evaluationPeriodEnd,
        evaluateeName: row.evaluateeName,
        evaluateeEmail: row.evaluateeEmail,
        evaluateeJobTitle: row.evaluateeJobTitle,
        roleName: row.roleName,
        roleSlug: row.roleSlug,
        isSelf: row.evaluatorId === row.evaluateeId,
        selfAssessmentDisclosed: row.selfAssessmentDisclosed,
        commentsRequired: row.commentsRequired,
        sectionComments: toSectionCommentMode(row.sectionComments),
        scaleLabels: row.scaleLabels,
        sections,
      },
    };
  });
}
