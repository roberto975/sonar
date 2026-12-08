import "server-only";

import { asc, eq, inArray } from "drizzle-orm";

import { withTenant } from "@/db";
import { companies, questions, sections } from "@/db/schema";
import type { CompanyContext } from "@/lib/auth/context";

/**
 * Reads + shared types for the Perguntas CRUD. `server-only`. questions
 * has NO company_id — scope is derived via section_id → sections.
 * company_id (RLS cross-table). So every read joins/filters through
 * sections, and listing for a company means "the company's sections,
 * each with its questions".
 */

export interface QuestionRow {
  id: string;
  sectionId: string;
  text: string;
  /** "Como interpretar esta pergunta" (M0039); null when none. */
  description: string | null;
  supportsComment: boolean;
  displayOrder: number;
  isActive: boolean;
}

/** A section header plus its questions (ordered) and counts, for the
 *  collapsible blocks. Includes inactive sections (D9). */
export interface SectionWithQuestions {
  id: string;
  name: string;
  isActive: boolean;
  displayOrder: number;
  questions: QuestionRow[];
  activeCount: number;
  totalCount: number;
}

export type ActiveSection = { id: string; name: string };
export type SectionOption = { id: string; name: string; isActive: boolean };

export type ActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/**
 * Every section in the company, each with its questions ordered by
 * display_order. Sections themselves are ordered by their own
 * display_order. Counts are active/total. The client-side section
 * filter (SectionMultiFilter + QuestionsList useState) narrows in
 * memory — at the expected catalog size this is instant and avoids a
 * server round-trip per toggle.
 */
export async function listQuestionsGroupedBySection(
  ctx: CompanyContext,
  companyId: string,
): Promise<SectionWithQuestions[]> {
  const allSections = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: sections.id,
        name: sections.name,
        isActive: sections.isActive,
        displayOrder: sections.displayOrder,
      })
      .from(sections)
      .where(eq(sections.companyId, companyId))
      .orderBy(asc(sections.displayOrder), asc(sections.name)),
  );

  const visibleIds = allSections.map((s) => s.id);
  const qRows = visibleIds.length
    ? await withTenant(ctx, (tx) =>
        tx
          .select({
            id: questions.id,
            sectionId: questions.sectionId,
            text: questions.text,
            description: questions.description,
            supportsComment: questions.supportsComment,
            displayOrder: questions.displayOrder,
            isActive: questions.isActive,
          })
          .from(questions)
          .where(inArray(questions.sectionId, visibleIds))
          .orderBy(asc(questions.displayOrder), asc(questions.createdAt)),
      )
    : [];

  const bySection = new Map<string, QuestionRow[]>();
  for (const q of qRows) {
    const list = bySection.get(q.sectionId);
    if (list) list.push(q);
    else bySection.set(q.sectionId, [q]);
  }

  return allSections.map((s) => {
    const qs = bySection.get(s.id) ?? [];
    return {
      ...s,
      questions: qs,
      activeCount: qs.filter((q) => q.isActive).length,
      totalCount: qs.length,
    };
  });
}

/** All of the company's sections (id, name, is_active), ordered. Backs
 *  the SectionMultiFilter options + the modal section selects (the
 *  create form keeps only the active ones — D12; the edit form adds the
 *  question's current section even if inactive — D13). */
export async function listSectionOptions(
  ctx: CompanyContext,
  companyId: string,
): Promise<SectionOption[]> {
  return withTenant(ctx, (tx) =>
    tx
      .select({
        id: sections.id,
        name: sections.name,
        isActive: sections.isActive,
      })
      .from(sections)
      .where(eq(sections.companyId, companyId))
      .orderBy(asc(sections.displayOrder), asc(sections.name)),
  );
}

/** Next display_order for a new question in a section: max+100. */
export async function nextQuestionDisplayOrder(
  ctx: CompanyContext,
  sectionId: string,
): Promise<number> {
  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({ displayOrder: questions.displayOrder })
      .from(questions)
      .where(eq(questions.sectionId, sectionId)),
  );
  const max = rows.reduce((m, r) => Math.max(m, r.displayOrder), 0);
  return max + 100;
}

/** Companies for the super_admin EmpresaFilter. Empty for admin. */
export async function listCompanies(
  ctx: CompanyContext,
): Promise<{ id: string; name: string }[]> {
  if (ctx.role !== "super_admin") return [];
  return withTenant(ctx, (tx) =>
    tx
      .select({ id: companies.id, name: companies.name })
      .from(companies)
      .orderBy(asc(companies.name)),
  );
}
