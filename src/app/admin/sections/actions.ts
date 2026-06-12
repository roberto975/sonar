"use server";

import { and, asc, desc, eq, gt, lt } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { withTenant } from "@/db";
import { companies, sections } from "@/db/schema";
import { getCompanyContext, type CompanyContext } from "@/lib/auth/context";

import { CreateSectionSchema, UpdateSectionSchema } from "./schema";
import { nextDisplayOrder, type ActionResult } from "./queries";

/**
 * Seções — mutations. Same discipline as categorias: requireManager
 * re-checks the role, withTenant scopes via RLS, mapDbError turns
 * SQLSTATE+constraint into friendly copy.
 *
 *   - create/update run in the Modal → return an ActionResult (no
 *     redirect — a redirect can't close a client-state modal); the
 *     client closes + flashes; the list is revalidated.
 *   - toggle (Desativar/Reativar) and reorder (↑/↓) are plain inline
 *     <form>s → they redirect with a flash. Cards always render in
 *     display_order ASC (no sortable headers), so the move is visible
 *     without any extra query state.
 *
 * Soft-delete is unconditional (D1): a section can be deactivated even
 * while used by templates — snapshots already froze it for active
 * cycles, and existing surveys keep working.
 */

const LIST_PATH = "/admin/sections";

async function requireManager(): Promise<CompanyContext> {
  const ctx = await getCompanyContext();
  if (ctx.role === "member") {
    throw new Error("forbidden: member cannot manage seções");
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

  if (code === "23505" && constraint === "sections_company_id_name_unique") {
    return "Já existe uma seção com esse nome nesta empresa.";
  }
  console.error("seções action — unexpected DB error:", err);
  return "Erro ao salvar a seção. Tente novamente em alguns instantes.";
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

export async function createSection(
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireManager();

  const parsed = CreateSectionSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description"),
    displayOrder: formData.get("displayOrder"),
    companyId: formData.get("companyId"),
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

  // Auto-assign display_order when the admin leaves it blank.
  const displayOrder =
    parsed.data.displayOrder ?? (await nextDisplayOrder(ctx, companyId));

  try {
    await withTenant(ctx, (tx) =>
      tx.insert(sections).values({
        companyId,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        displayOrder,
        isActive: true,
      }),
    );
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  revalidatePath(LIST_PATH);
  return { ok: true };
}

export async function updateSection(
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireManager();

  const parsed = UpdateSectionSchema.safeParse({
    id: formData.get("id"),
    name: formData.get("name"),
    description: formData.get("description"),
    displayOrder: formData.get("displayOrder"),
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  // description: undefined (blank) clears it to null. displayOrder:
  // the edit form always sends it, but if blank we leave it unchanged.
  const patch: {
    name: string;
    description: string | null;
    updatedAt: Date;
    displayOrder?: number;
  } = {
    name: parsed.data.name,
    description: parsed.data.description ?? null,
    updatedAt: new Date(),
  };
  if (parsed.data.displayOrder !== undefined) {
    patch.displayOrder = parsed.data.displayOrder;
  }

  try {
    const updated = await withTenant(ctx, (tx) =>
      tx
        .update(sections)
        .set(patch)
        .where(eq(sections.id, parsed.data.id))
        .returning({ id: sections.id }),
    );
    if (!updated[0]) {
      return { ok: false, error: "Seção não encontrada." };
    }
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  revalidatePath(LIST_PATH);
  return { ok: true };
}

/**
 * Desativar / Reativar — inline form, redirects with a flash. One
 * action that flips is_active (no system protection — every section
 * can be toggled). Company scope rides in the sonar_admin_company
 * cookie, not the URL.
 */
export async function toggleSectionActive(formData: FormData): Promise<void> {
  const ctx = await requireManager();
  const id = formData.get("id");

  if (typeof id !== "string" || id.length === 0) {
    redirect(`${LIST_PATH}?error=not_found`);
  }

  const existing = await withTenant(ctx, (tx) =>
    tx
      .select({
        isActive: sections.isActive,
      })
      .from(sections)
      .where(eq(sections.id, id))
      .limit(1),
  );
  if (!existing[0]) {
    redirect(`${LIST_PATH}?error=not_found`);
  }

  const { isActive } = existing[0];
  try {
    await withTenant(ctx, (tx) =>
      tx
        .update(sections)
        .set({ isActive: !isActive, updatedAt: new Date() })
        .where(eq(sections.id, id)),
    );
  } catch (err) {
    console.error("toggleSectionActive failed:", err);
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

/**
 * Reorder ↑/↓ — swap display_order with the adjacent section (by
 * display_order, across all of the company's sections). No-op at the
 * extreme. display_order has no unique constraint, so the two updates
 * inside one withTenant transaction swap freely. After the swap the
 * list snaps to display_order ASC so the move is always visible.
 */
async function moveSection(
  formData: FormData,
  direction: "up" | "down",
): Promise<void> {
  const ctx = await requireManager();
  const id = formData.get("id");

  if (typeof id !== "string" || id.length === 0) {
    redirect(`${LIST_PATH}?error=not_found`);
  }

  const selfRows = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: sections.id,
        companyId: sections.companyId,
        displayOrder: sections.displayOrder,
      })
      .from(sections)
      .where(eq(sections.id, id))
      .limit(1),
  );
  const self = selfRows[0];
  if (!self) {
    redirect(`${LIST_PATH}?error=not_found`);
  }

  const neighbor = await withTenant(ctx, (tx) => {
    const base = tx
      .select({ id: sections.id, displayOrder: sections.displayOrder })
      .from(sections);
    return direction === "up"
      ? base
          .where(
            and(
              eq(sections.companyId, self.companyId),
              lt(sections.displayOrder, self.displayOrder),
            ),
          )
          .orderBy(desc(sections.displayOrder))
          .limit(1)
      : base
          .where(
            and(
              eq(sections.companyId, self.companyId),
              gt(sections.displayOrder, self.displayOrder),
            ),
          )
          .orderBy(asc(sections.displayOrder))
          .limit(1);
  });

  // Already at the top/bottom — nothing to swap with.
  const neighborRow = neighbor[0];
  if (!neighborRow) {
    redirect(LIST_PATH);
  }

  try {
    await withTenant(ctx, async (tx) => {
      await tx
        .update(sections)
        .set({ displayOrder: neighborRow.displayOrder, updatedAt: new Date() })
        .where(eq(sections.id, self.id));
      await tx
        .update(sections)
        .set({ displayOrder: self.displayOrder, updatedAt: new Date() })
        .where(eq(sections.id, neighborRow.id));
    });
  } catch (err) {
    console.error("moveSection failed:", err);
    redirect(`${LIST_PATH}?error=unknown`);
  }

  // Same Router Cache pitfall as the toggle: consecutive reorders keep the
  // ?reordered=true query string, so the redirect alone would serve the
  // stale order while the flash is up.
  revalidatePath(LIST_PATH);

  redirect(`${LIST_PATH}?reordered=true`);
}

export async function moveSectionUp(formData: FormData): Promise<void> {
  return moveSection(formData, "up");
}

export async function moveSectionDown(formData: FormData): Promise<void> {
  return moveSection(formData, "down");
}
