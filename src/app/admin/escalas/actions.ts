"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { withTenant } from "@/db";
import { companies, scales } from "@/db/schema";
import { getCompanyContext, type CompanyContext } from "@/lib/auth/context";

import { CreateScaleSchema, UpdateScaleSchema } from "./schema";
import type { ActionResult } from "./queries";

/**
 * Escalas — mutations. Mirrors the categorias actions discipline:
 * requireManager re-checks the role (a server action is a public
 * endpoint), withTenant scopes via RLS, mapDbError turns Postgres
 * SQLSTATE+constraint into friendly copy.
 *
 * System scales are VIEW-ONLY (decision 2026-06-08): update + toggle
 * reject is_system rows at the app layer (the DB has no Update guard for
 * system rows — only the is_active CHECK + the BEFORE DELETE trigger — so
 * this rejection is the real enforcement, the friendly first line).
 *
 * Two feedback shapes, like categorias:
 *   - create/update run inside the Modal → return ActionResult (keep the
 *     modal open on error / close + flash on success), revalidate the list.
 *   - toggle (Desativar/Reativar) is a plain inline <form> → redirect with
 *     a flash querystring.
 */

const LIST_PATH = "/admin/escalas";

async function requireManager(): Promise<CompanyContext> {
  const ctx = await getCompanyContext();
  if (ctx.role === "member") {
    throw new Error("forbidden: member cannot manage escalas");
  }
  return ctx;
}

/** Map a Postgres error to friendly copy via stable SQLSTATE + constraint
 *  name (the neon driver surfaces pg fields on the error or its `.cause`). */
function mapDbError(err: unknown): string {
  const e = (err ?? {}) as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  const code = e.code ?? e.cause?.code;
  const constraint = e.constraint ?? e.cause?.constraint;

  if (code === "23505" && constraint === "scales_company_id_name_unique") {
    return "Já existe uma escala com esse nome nesta empresa.";
  }
  if (code === "23514" && constraint === "scales_labels_valid") {
    return "A escala precisa de exatamente 5 rótulos preenchidos.";
  }
  console.error("escalas action — unexpected DB error:", err);
  return "Erro ao salvar a escala. Tente novamente em alguns instantes.";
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

/** admin → session company (any submitted value ignored). super_admin →
 *  the submitted company, re-validated against the real list. */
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

export async function createScale(formData: FormData): Promise<ActionResult> {
  const ctx = await requireManager();

  const parsed = CreateScaleSchema.safeParse({
    name: formData.get("name"),
    labels: formData.getAll("labels"),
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
      tx.insert(scales).values({
        companyId,
        name: parsed.data.name,
        labels: parsed.data.labels,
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
 * Update a custom scale (name + 5 labels). System scales are view-only,
 * so an is_system target is rejected here regardless of what was posted.
 * RLS scopes the read/write; a zero-row result means out of scope or gone.
 */
export async function updateScale(formData: FormData): Promise<ActionResult> {
  const ctx = await requireManager();

  const parsed = UpdateScaleSchema.safeParse({
    id: formData.get("id"),
    name: formData.get("name"),
    labels: formData.getAll("labels"),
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
      .select({ isSystem: scales.isSystem })
      .from(scales)
      .where(eq(scales.id, parsed.data.id))
      .limit(1),
  );
  if (!existing[0]) {
    return { ok: false, error: "Escala não encontrada." };
  }
  if (existing[0].isSystem) {
    return { ok: false, error: "Escalas padrão não podem ser editadas." };
  }

  try {
    const updated = await withTenant(ctx, (tx) =>
      tx
        .update(scales)
        .set({
          name: parsed.data.name,
          labels: parsed.data.labels,
          updatedAt: new Date(),
        })
        .where(and(eq(scales.id, parsed.data.id), eq(scales.isSystem, false)))
        .returning({ id: scales.id }),
    );
    if (!updated[0]) {
      return { ok: false, error: "Escala não encontrada." };
    }
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  revalidatePath(LIST_PATH);
  return { ok: true };
}

/**
 * Desativar / Reativar — inline form, always redirects with a flash.
 * System rows are rejected (also blocked by the system_always_active
 * CHECK — this is the friendly first line). RLS scopes the read/write;
 * company scope lives in the sonar_admin_company cookie, not the URL.
 */
export async function toggleScaleActive(formData: FormData): Promise<void> {
  const ctx = await requireManager();
  const id = formData.get("id");

  if (typeof id !== "string" || id.length === 0) {
    redirect(`${LIST_PATH}?error=not_found`);
  }

  const existing = await withTenant(ctx, (tx) =>
    tx
      .select({ isSystem: scales.isSystem, isActive: scales.isActive })
      .from(scales)
      .where(eq(scales.id, id))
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
        .update(scales)
        .set({ isActive: !isActive, updatedAt: new Date() })
        .where(and(eq(scales.id, id), eq(scales.isSystem, false))),
    );
  } catch (err) {
    console.error("toggleScaleActive failed:", err);
    redirect(`${LIST_PATH}?error=unknown`);
  }

  // Invalidate the list's cached render BEFORE redirecting. The toggle only
  // changes the query string (?deactivated ↔ ?reactivated), not the
  // pathname, so without this the client Router Cache serves the stale
  // pre-toggle table — the flash says "reativada" while the row still reads
  // Arquivada until the cache happens to expire. create/update already
  // revalidate; the toggle must too.
  revalidatePath(LIST_PATH);

  const flag = isActive ? "deactivated" : "reactivated";
  redirect(`${LIST_PATH}?${flag}=true`);
}
