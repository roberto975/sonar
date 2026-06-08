"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { withTenant } from "@/db";
import { companies, evaluatorRoleCategories } from "@/db/schema";
import { getCompanyContext, type CompanyContext } from "@/lib/auth/context";

import { CreateCategorySchema, UpdateCategorySchema } from "./schema";
import type { ActionResult } from "./queries";

/**
 * Categorias de Avaliadores — mutations. Mirrors the colaboradores
 * actions discipline: requireManager re-checks the role (a server
 * action is a public endpoint), withTenant scopes via RLS, mapDbError
 * turns Postgres SQLSTATE+constraint into friendly copy.
 *
 * Two feedback shapes, matching how each is invoked:
 *   - create/update run inside the Modal → return an ActionResult so
 *     the client can keep the modal open on error (inline field
 *     messages) or close + flash on success. They revalidate the list
 *     path instead of redirecting.
 *   - toggle (Desativar/Reativar) is a plain inline <form> → it
 *     redirects with a flash querystring, exactly like colaboradores'
 *     toggleMemberActive.
 */

const LIST_PATH = "/admin/evaluator-role-categories";

/** A server action endpoint is public — re-check the role here even
 *  though the proxy/layout already gate the page. */
async function requireManager(): Promise<CompanyContext> {
  const ctx = await getCompanyContext();
  if (ctx.role === "member") {
    throw new Error("forbidden: member cannot manage categorias");
  }
  return ctx;
}

/** Map a Postgres error to friendly copy via stable SQLSTATE +
 *  constraint name (the neon driver surfaces pg fields on the error
 *  or its `.cause`). */
function mapDbError(err: unknown): string {
  const e = (err ?? {}) as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  const code = e.code ?? e.cause?.code;
  const constraint = e.constraint ?? e.cause?.constraint;

  if (
    code === "23505" &&
    constraint === "evaluator_role_categories_company_id_slug_unique"
  ) {
    return "Já existe uma categoria com esse identificador nesta empresa.";
  }
  console.error("categorias action — unexpected DB error:", err);
  return "Erro ao salvar a categoria. Tente novamente em alguns instantes.";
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

/** admin → session company (any submitted value ignored). super_admin
 *  → the submitted company, re-validated against the real list. */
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

export async function createCategory(
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireManager();

  const parsed = CreateCategorySchema.safeParse({
    displayName: formData.get("displayName"),
    slug: formData.get("slug"),
    hierarchyLevel: formData.get("hierarchyLevel"),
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

  try {
    await withTenant(ctx, (tx) =>
      tx.insert(evaluatorRoleCategories).values({
        companyId,
        slug: parsed.data.slug,
        displayName: parsed.data.displayName,
        hierarchyLevel: parsed.data.hierarchyLevel,
        isSystem: false,
        isActive: true,
      }),
    );
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  revalidatePath(LIST_PATH);
  return { ok: true };
}

/**
 * Update a category. display_name is editable for ALL rows (rename
 * "Pares" → "Colegas"); slug + hierarchy_level are product-locked for
 * system rows, so for them we update only the name and ignore any
 * submitted slug/level. RLS scopes the UPDATE; a zero-row result means
 * the target is out of scope or gone.
 */
export async function updateCategory(
  formData: FormData,
): Promise<ActionResult> {
  const ctx = await requireManager();

  const parsed = UpdateCategorySchema.safeParse({
    id: formData.get("id"),
    displayName: formData.get("displayName"),
    slug: formData.get("slug") ?? undefined,
    hierarchyLevel: formData.get("hierarchyLevel") ?? undefined,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const existing = await withTenant(ctx, (tx) =>
    tx
      .select({ isSystem: evaluatorRoleCategories.isSystem })
      .from(evaluatorRoleCategories)
      .where(eq(evaluatorRoleCategories.id, parsed.data.id))
      .limit(1),
  );
  if (!existing[0]) {
    return { ok: false, error: "Categoria não encontrada." };
  }
  const isSystem = existing[0].isSystem;

  if (!isSystem) {
    if (
      parsed.data.slug === undefined ||
      parsed.data.hierarchyLevel === undefined
    ) {
      return {
        ok: false,
        error: "Verifique os campos.",
        fieldErrors: {
          slug:
            parsed.data.slug === undefined ? "Identificador é obrigatório." : "",
          hierarchyLevel:
            parsed.data.hierarchyLevel === undefined
              ? "Informe um número."
              : "",
        },
      };
    }
  }

  const patch = isSystem
    ? { displayName: parsed.data.displayName, updatedAt: new Date() }
    : {
        displayName: parsed.data.displayName,
        slug: parsed.data.slug,
        hierarchyLevel: parsed.data.hierarchyLevel,
        updatedAt: new Date(),
      };

  try {
    const updated = await withTenant(ctx, (tx) =>
      tx
        .update(evaluatorRoleCategories)
        .set(patch)
        .where(eq(evaluatorRoleCategories.id, parsed.data.id))
        .returning({ id: evaluatorRoleCategories.id }),
    );
    if (!updated[0]) {
      return { ok: false, error: "Categoria não encontrada." };
    }
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  revalidatePath(LIST_PATH);
  return { ok: true };
}

/**
 * Desativar / Reativar — inline form, always redirects with a flash
 * (no state to render), mirroring toggleMemberActive. System rows are
 * rejected (also blocked by the system_always_active CHECK + the
 * BEFORE DELETE trigger — this is the friendly first line). RLS scopes
 * the read/write; company scope lives in the sonar_admin_company
 * cookie, not the URL.
 */
export async function toggleCategoryActive(formData: FormData): Promise<void> {
  const ctx = await requireManager();
  const id = formData.get("id");

  if (typeof id !== "string" || id.length === 0) {
    redirect(`${LIST_PATH}?error=not_found`);
  }

  const existing = await withTenant(ctx, (tx) =>
    tx
      .select({
        isSystem: evaluatorRoleCategories.isSystem,
        isActive: evaluatorRoleCategories.isActive,
      })
      .from(evaluatorRoleCategories)
      .where(eq(evaluatorRoleCategories.id, id))
      .limit(1),
  );
  if (!existing[0]) {
    redirect(`${LIST_PATH}?error=not_found`);
  }

  const { isSystem, isActive } = existing[0];
  if (isSystem) {
    redirect(`${LIST_PATH}?error=system`);
  }

  try {
    await withTenant(ctx, (tx) =>
      tx
        .update(evaluatorRoleCategories)
        .set({ isActive: !isActive, updatedAt: new Date() })
        .where(
          and(
            eq(evaluatorRoleCategories.id, id),
            eq(evaluatorRoleCategories.isSystem, false),
          ),
        ),
    );
  } catch (err) {
    console.error("toggleCategoryActive failed:", err);
    redirect(`${LIST_PATH}?error=unknown`);
  }

  // Invalidate the list's cached render before redirecting: the toggle only
  // changes the query string (?deactivated ↔ ?reactivated), not the pathname,
  // so without this the client Router Cache serves the stale pre-toggle table
  // (flash says "reativada" while the row still reads Desativada). create/
  // update already revalidate; the toggle must too.
  revalidatePath(LIST_PATH);

  const flag = isActive ? "deactivated" : "reactivated";
  redirect(`${LIST_PATH}?${flag}=true`);
}
