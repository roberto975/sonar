import "server-only";

import { and, asc, eq, inArray } from "drizzle-orm";

import { withTenant } from "@/db";
import {
  companies,
  questions,
  sections,
  templateSections,
  templates,
} from "@/db/schema";
import type { CompanyContext } from "@/lib/auth/context";

/**
 * Reads + shared types for the Modelos CRUD. Same `server-only`
 * discipline as Seções: this module touches the DB; only the TYPES
 * (erased at compile time) cross into the client list/forms.
 *
 * A Modelo (template, M0014) is a named bundle of Seções with a
 * weight per Seção. After M0019 there's no per-template question
 * curation — every active question of every picked Seção belongs to
 * the model. The expand-card therefore needs three nested reads
 * (templates → template_sections → questions), stitched in JS to keep
 * a single round-trip per layer instead of a 3-way join.
 */

export type TemplateStatus = "active" | "inactive";

export type TemplateQuestionRow = {
  id: string;
  text: string;
  isActive: boolean;
  supportsComment: boolean;
};

export type TemplateSectionRow = {
  sectionId: string;
  name: string;
  description: string | null;
  sectionIsActive: boolean;
  weight: number;
  displayOrder: number;
  questions: TemplateQuestionRow[];
};

export interface TemplateRow {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  status: TemplateStatus;
  createdAt: Date;
  sections: TemplateSectionRow[];
}

/** Section as offered by the picker (active sections only). */
export interface AvailableSection {
  id: string;
  name: string;
  description: string | null;
  displayOrder: number;
  questions: TemplateQuestionRow[];
}

/** Discriminated result for the modal mutations (create/update). */
export type ActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/**
 * List a company's templates with their picked sections and the
 * questions inside each section. Ordered by createdAt ASC (oldest
 * first — the order the admin built them) with name as a stable
 * tiebreaker. Returns BOTH active and inactive; the client filters
 * via the "Mostrar desativados" checkbox.
 */
export async function listTemplates(
  ctx: CompanyContext,
  companyId: string,
): Promise<TemplateRow[]> {
  return withTenant(ctx, async (tx) => {
    const templateRows = await tx
      .select({
        id: templates.id,
        name: templates.name,
        description: templates.description,
        isActive: templates.isActive,
        createdAt: templates.createdAt,
      })
      .from(templates)
      .where(eq(templates.companyId, companyId))
      .orderBy(asc(templates.createdAt), asc(templates.name));

    if (templateRows.length === 0) return [];

    const templateIds = templateRows.map((t) => t.id);

    const junctionRows = await tx
      .select({
        templateId: templateSections.templateId,
        sectionId: templateSections.sectionId,
        weight: templateSections.weight,
        displayOrder: templateSections.displayOrder,
        sectionName: sections.name,
        sectionDescription: sections.description,
        sectionIsActive: sections.isActive,
      })
      .from(templateSections)
      .innerJoin(sections, eq(sections.id, templateSections.sectionId))
      .where(inArray(templateSections.templateId, templateIds))
      .orderBy(
        asc(templateSections.templateId),
        asc(templateSections.displayOrder),
        asc(sections.name),
      );

    const sectionIds = Array.from(
      new Set(junctionRows.map((r) => r.sectionId)),
    );

    const questionRows =
      sectionIds.length === 0
        ? []
        : await tx
            .select({
              id: questions.id,
              sectionId: questions.sectionId,
              text: questions.text,
              isActive: questions.isActive,
              supportsComment: questions.supportsComment,
              displayOrder: questions.displayOrder,
            })
            .from(questions)
            .where(inArray(questions.sectionId, sectionIds))
            .orderBy(asc(questions.displayOrder), asc(questions.id));

    const questionsBySection = new Map<string, TemplateQuestionRow[]>();
    for (const q of questionRows) {
      const bucket = questionsBySection.get(q.sectionId) ?? [];
      bucket.push({
        id: q.id,
        text: q.text,
        isActive: q.isActive,
        supportsComment: q.supportsComment,
      });
      questionsBySection.set(q.sectionId, bucket);
    }

    const sectionsByTemplate = new Map<string, TemplateSectionRow[]>();
    for (const row of junctionRows) {
      const bucket = sectionsByTemplate.get(row.templateId) ?? [];
      bucket.push({
        sectionId: row.sectionId,
        name: row.sectionName,
        description: row.sectionDescription,
        sectionIsActive: row.sectionIsActive,
        weight: row.weight,
        displayOrder: row.displayOrder,
        questions: questionsBySection.get(row.sectionId) ?? [],
      });
      sectionsByTemplate.set(row.templateId, bucket);
    }

    return templateRows.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      isActive: t.isActive,
      status: t.isActive ? "active" : "inactive",
      createdAt: t.createdAt,
      sections: sectionsByTemplate.get(t.id) ?? [],
    }));
  });
}

/**
 * Sections offered by the SectionPicker — active sections of the
 * given company, with their active questions for the inline
 * "Ver perguntas" preview. Inactive sections are excluded: offering
 * them would mislead the admin into building a template whose section
 * is hidden. (Editing an existing template can still surface an
 * already-picked inactive section; that path goes through listTemplates.)
 */
export async function listAvailableSections(
  ctx: CompanyContext,
  companyId: string,
): Promise<AvailableSection[]> {
  return withTenant(ctx, async (tx) => {
    const sectionRows = await tx
      .select({
        id: sections.id,
        name: sections.name,
        description: sections.description,
        displayOrder: sections.displayOrder,
      })
      .from(sections)
      .where(
        and(eq(sections.companyId, companyId), eq(sections.isActive, true)),
      )
      .orderBy(asc(sections.displayOrder), asc(sections.name));

    if (sectionRows.length === 0) return [];

    const sectionIds = sectionRows.map((s) => s.id);

    const questionRows = await tx
      .select({
        id: questions.id,
        sectionId: questions.sectionId,
        text: questions.text,
        isActive: questions.isActive,
        supportsComment: questions.supportsComment,
      })
      .from(questions)
      .where(
        and(
          inArray(questions.sectionId, sectionIds),
          eq(questions.isActive, true),
        ),
      )
      .orderBy(asc(questions.displayOrder), asc(questions.id));

    const questionsBySection = new Map<string, TemplateQuestionRow[]>();
    for (const q of questionRows) {
      const bucket = questionsBySection.get(q.sectionId) ?? [];
      bucket.push({
        id: q.id,
        text: q.text,
        isActive: q.isActive,
        supportsComment: q.supportsComment,
      });
      questionsBySection.set(q.sectionId, bucket);
    }

    return sectionRows.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      displayOrder: s.displayOrder,
      questions: questionsBySection.get(s.id) ?? [],
    }));
  });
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
