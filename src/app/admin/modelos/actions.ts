"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { withTenant } from "@/db";
import {
  companies,
  sections,
  templateSections,
  templates,
} from "@/db/schema";
import { getCompanyContext, type CompanyContext } from "@/lib/auth/context";

import { type ActionResult } from "./queries";
import { CreateTemplateSchema, UpdateTemplateSchema } from "./schema";

/**
 * Modelos — mutations. Same discipline as Seções: requireManager
 * re-checks the role, withTenant scopes via RLS, mapDbError translates
 * SQLSTATE+constraint into friendly copy. Composition is rewritten
 * wholesale on update (delete + insert template_sections) instead of
 * diffed — the junction has no per-row history to preserve (M0019
 * confirms snapshots only freeze at cycle activation), so a wholesale
 * rewrite is simpler and leaves no orphan rows.
 */

const LIST_PATH = "/admin/modelos";

async function requireManager(): Promise<CompanyContext> {
  const ctx = await getCompanyContext();
  if (ctx.role === "member") {
    throw new Error("forbidden: member cannot manage modelos");
  }
  return ctx;
}

function mapDbError(err: unknown): string {
  const e = (err ?? {}) as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  const code = e.code ?? e.cause?.code;
  const constraint = e.constraint ?? e.cause?.constraint;

  if (code === "23505" && constraint === "templates_company_id_name_unique") {
    return "Já existe um modelo com esse nome nesta empresa.";
  }
  if (code === "23514" && constraint === "templates_name_not_empty") {
    return "Nome do modelo não pode estar em branco.";
  }
  if (
    code === "23514" &&
    constraint === "template_sections_weight_positive"
  ) {
    return "Pesos devem ser inteiros positivos.";
  }
  console.error("modelos action — unexpected DB error:", err);
  return "Erro ao salvar o modelo. Tente novamente em alguns instantes.";
}

function fieldErrorsFrom(
  issues: { path: PropertyKey[]; message: string }[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "_");
    out[key] ??= issue.message;
  }
  return out;
}

async function resolveTargetCompany(
  ctx: CompanyContext,
  submittedCompanyId: string | undefined,
): Promise<string | null> {
  if (ctx.role === "admin") return ctx.companyId;
  if (!submittedCompanyId) return null;
  const exists = await withTenant(ctx, (tx) =>
    tx
      .select({ id: companies.id })
      .from(companies)
      .where(eq(companies.id, submittedCompanyId))
      .limit(1),
  );
  return exists[0]?.id ?? null;
}

/** Parse the sectionsJson FormData field into an unknown payload for Zod. */
function parseSectionsJson(raw: FormDataEntryValue | null): unknown {
  if (typeof raw !== "string" || raw.length === 0) return [];
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Defense-in-depth check: every picked sectionId must belong to the
 * target company AND be active. RLS already isolates by tenant; this
 * surfaces a clear validation error instead of a 0-rows insert when
 * an admin manages to submit a sectionId from a different scope (e.g.
 * via a stale form after switching the super_admin company cookie).
 */
async function validateSectionsBelongToCompany(
  ctx: CompanyContext,
  companyId: string,
  sectionIds: string[],
): Promise<boolean> {
  if (sectionIds.length === 0) return false;
  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({ id: sections.id })
      .from(sections)
      .where(
        and(
          eq(sections.companyId, companyId),
          inArray(sections.id, sectionIds),
        ),
      ),
  );
  return rows.length === sectionIds.length;
}

export async function createTemplate(
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireManager();

  const sectionsPayload = parseSectionsJson(formData.get("sectionsJson"));
  if (sectionsPayload === null) {
    return {
      ok: false,
      error: "Formato de seções inválido. Recarregue a página.",
    };
  }

  const parsed = CreateTemplateSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description"),
    companyId: formData.get("companyId"),
    sections: sectionsPayload,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const companyId = await resolveTargetCompany(ctx, parsed.data.companyId);
  if (!companyId) {
    return {
      ok: false,
      error:
        ctx.role === "super_admin"
          ? "Selecione uma empresa válida."
          : "Empresa não encontrada.",
      fieldErrors: { companyId: "Selecione uma empresa." },
    };
  }

  const sectionIds = parsed.data.sections.map((s) => s.sectionId);
  const allValid = await validateSectionsBelongToCompany(
    ctx,
    companyId,
    sectionIds,
  );
  if (!allValid) {
    return {
      ok: false,
      error:
        "Uma ou mais seções selecionadas não existem nesta empresa. Recarregue a página.",
      fieldErrors: { sections: "Seleção inválida." },
    };
  }

  try {
    await withTenant(ctx, async (tx) => {
      const inserted = await tx
        .insert(templates)
        .values({
          companyId,
          name: parsed.data.name,
          description: parsed.data.description ?? null,
          isActive: true,
        })
        .returning({ id: templates.id });

      const templateId = inserted[0]?.id;
      if (!templateId) {
        throw new Error("insert templates returned no row");
      }

      // displayOrder is generous-spaced (10, 20, 30…) so a later edit
      // can rearrange without renumbering; matches the precedent in
      // sections.displayOrder and questions.displayOrder.
      await tx.insert(templateSections).values(
        parsed.data.sections.map((s, idx) => ({
          templateId,
          sectionId: s.sectionId,
          weight: s.weight,
          displayOrder: (idx + 1) * 10,
        })),
      );
    });
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  revalidatePath(LIST_PATH);
  return { ok: true };
}

export async function updateTemplate(
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireManager();

  const sectionsPayload = parseSectionsJson(formData.get("sectionsJson"));
  if (sectionsPayload === null) {
    return {
      ok: false,
      error: "Formato de seções inválido. Recarregue a página.",
    };
  }

  const parsed = UpdateTemplateSchema.safeParse({
    id: formData.get("id"),
    name: formData.get("name"),
    description: formData.get("description"),
    sections: sectionsPayload,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  // Resolve the template's owning company from the row itself — admin
  // is auto-scoped by RLS; super_admin operates on whatever company
  // the template lives in (no need to re-check the cookie here).
  const existing = await withTenant(ctx, (tx) =>
    tx
      .select({ companyId: templates.companyId })
      .from(templates)
      .where(eq(templates.id, parsed.data.id))
      .limit(1),
  );
  const companyId = existing[0]?.companyId;
  if (!companyId) {
    return { ok: false, error: "Modelo não encontrado." };
  }

  const sectionIds = parsed.data.sections.map((s) => s.sectionId);
  const allValid = await validateSectionsBelongToCompany(
    ctx,
    companyId,
    sectionIds,
  );
  if (!allValid) {
    return {
      ok: false,
      error:
        "Uma ou mais seções selecionadas não existem nesta empresa. Recarregue a página.",
      fieldErrors: { sections: "Seleção inválida." },
    };
  }

  try {
    await withTenant(ctx, async (tx) => {
      const updated = await tx
        .update(templates)
        .set({
          name: parsed.data.name,
          description: parsed.data.description ?? null,
          updatedAt: new Date(),
        })
        .where(eq(templates.id, parsed.data.id))
        .returning({ id: templates.id });

      if (!updated[0]) {
        throw new Error("update templates returned no row");
      }

      await tx
        .delete(templateSections)
        .where(eq(templateSections.templateId, parsed.data.id));

      await tx.insert(templateSections).values(
        parsed.data.sections.map((s, idx) => ({
          templateId: parsed.data.id,
          sectionId: s.sectionId,
          weight: s.weight,
          displayOrder: (idx + 1) * 10,
        })),
      );
    });
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  revalidatePath(LIST_PATH);
  return { ok: true };
}

/**
 * Desativar / Reativar — inline form, redirects with a flash. Soft
 * delete only: deactivating a model that's referenced by an active
 * cycle still works because the cycle uses the snapshot
 * (cycle_snapshot_templates), not the live row.
 */
export async function toggleTemplateActive(formData: FormData): Promise<void> {
  const ctx = await requireManager();
  const id = formData.get("id");

  if (typeof id !== "string" || id.length === 0) {
    redirect(`${LIST_PATH}?error=not_found`);
  }

  const existing = await withTenant(ctx, (tx) =>
    tx
      .select({ isActive: templates.isActive })
      .from(templates)
      .where(eq(templates.id, id))
      .limit(1),
  );
  if (!existing[0]) {
    redirect(`${LIST_PATH}?error=not_found`);
  }

  const { isActive } = existing[0];
  try {
    await withTenant(ctx, (tx) =>
      tx
        .update(templates)
        .set({ isActive: !isActive, updatedAt: new Date() })
        .where(eq(templates.id, id)),
    );
  } catch (err) {
    console.error("toggleTemplateActive failed:", err);
    redirect(`${LIST_PATH}?error=unknown`);
  }

  // Invalidate the list's cached render BEFORE redirecting. The toggle only
  // changes the query string (?deactivated ↔ ?reactivated), not the
  // pathname, so without this the client Router Cache serves the stale
  // pre-toggle table while the flash banner is up (smoke-test finding
  // 2026-06-12 — same bug escalas fixed; now propagated).
  revalidatePath(LIST_PATH);

  const flag = isActive ? "deactivated" : "reactivated";
  redirect(`${LIST_PATH}?${flag}=true`);
}
