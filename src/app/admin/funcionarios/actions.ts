"use server";

import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";

import { withTenant } from "@/db";
import { companies, users } from "@/db/schema";
import { getCompanyContext, type CompanyContext } from "@/lib/auth/context";
import { generateProvisionalPassword, hash } from "@/lib/auth/hash";

import { CreateMemberSchema, UpdateMemberSchema } from "./schema";
import type { ActionState } from "./queries";

/**
 * Funcionários — mutations only. File-level "use server": every
 * export here is a server action, so client forms importing these
 * get client-safe references, NOT this module's server-only deps.
 * Read helpers + shared types live in queries.ts (see the header
 * there for why the split is mandatory, not stylistic).
 *
 * Authorization is defense-in-depth: the proxy already blocks member
 * from /admin/*, and the admin layout asserts the company is active.
 * Every mutation re-derives the role from the session
 * (`requireManager`) anyway — a server action is a public endpoint,
 * same discipline as loginAction.
 *
 * RLS recap (src/db/index.ts): withTenant(ctx, …) auto-scopes for
 * admin; for super_admin it admits ALL rows, so a write validates
 * the target company against the real list first (a UUID shape
 * check is not authorization), and reads carry explicit company_id.
 */

/** A server action endpoint is public — re-check the role here even
 *  though the proxy/layout already gate the page. */
async function requireManager(): Promise<CompanyContext> {
  const ctx = await getCompanyContext();
  if (ctx.role === "member") {
    throw new Error("forbidden: member cannot manage funcionários");
  }
  return ctx;
}

/**
 * Map a Postgres error to a friendly message. Parsing by SQLSTATE +
 * partial message match is the correct pattern for trigger errors:
 * the friendly text is built in the app (loose coupling), the DB
 * only emits a stable token. The neon driver surfaces pg fields on
 * the error or its `.cause`; we read both defensively.
 *   23505 unique_violation  (constraint users_email_unique)
 *   P0001 raise_exception   (enforce_max_users → 'company_max_users_exceeded')
 */
function mapDbError(err: unknown): string {
  const e = (err ?? {}) as {
    code?: string;
    constraint?: string;
    message?: string;
    cause?: { code?: string; constraint?: string; message?: string };
  };
  const code = e.code ?? e.cause?.code;
  const constraint = e.constraint ?? e.cause?.constraint;
  const message = `${e.message ?? ""} ${e.cause?.message ?? ""}`;

  if (code === "23505" && constraint === "users_email_unique") {
    return "Já existe funcionário com esse e-mail.";
  }
  if (code === "P0001" && message.includes("company_max_users_exceeded")) {
    return "Empresa atingiu o limite de funcionários ativos contratados. Desative funcionários inativos antes de adicionar novos.";
  }
  console.error("funcionários action — unexpected DB error:", err);
  return "Erro ao salvar funcionário. Tente novamente em alguns instantes.";
}

/** True iff `err` is the M0001 max_users trigger raising. Mirrors
 *  mapDbError's max_users branch as a boolean for the toggle's
 *  redirect flag. */
function isMaxUsersError(err: unknown): boolean {
  const e = (err ?? {}) as {
    code?: string;
    message?: string;
    cause?: { code?: string; message?: string };
  };
  const code = e.code ?? e.cause?.code;
  const message = `${e.message ?? ""} ${e.cause?.message ?? ""}`;
  return code === "P0001" && message.includes("company_max_users_exceeded");
}

/**
 * Create a member in "pending onboarding" state: is_active=true
 * (counts toward max_users), onboarding_completed=false,
 * password_hash = hash(throwaway). created_by = the acting manager.
 *
 * companyId resolution: admin → own company (any submitted value is
 * ignored); super_admin → the submitted UUID, re-validated against
 * the real company list (shape check ≠ authorization).
 */
export async function createMember(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const ctx = await requireManager();

  const parsed = CreateMemberSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    companyId: formData.get("companyId"),
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      fieldErrors[key] ??= issue.message;
    }
    return { error: "Verifique os campos.", fieldErrors };
  }

  let companyId: string;
  if (ctx.role === "super_admin") {
    if (!parsed.data.companyId) {
      return { error: "Selecione uma empresa antes de cadastrar." };
    }
    const exists = await withTenant(ctx, (tx) =>
      tx
        .select({ id: companies.id })
        .from(companies)
        .where(eq(companies.id, parsed.data.companyId!))
        .limit(1),
    );
    if (exists.length === 0) {
      return { error: "Empresa selecionada não encontrada." };
    }
    companyId = parsed.data.companyId;
  } else {
    // admin: company comes from the session, never the form.
    companyId = ctx.companyId;
  }

  const passwordHash = await hash(generateProvisionalPassword());

  try {
    const inserted = await withTenant(ctx, (tx) =>
      tx
        .insert(users)
        .values({
          companyId,
          email: parsed.data.email,
          passwordHash,
          name: parsed.data.name,
          role: "member",
          isActive: true,
          onboardingCompleted: false,
          createdBy: ctx.userId,
        })
        .returning({ id: users.id }),
    );
    if (!inserted[0]) {
      // INSERT … RETURNING yields one row on success; none means the
      // write did not land (unreachable — a failed insert throws).
      return { error: mapDbError(new Error("insert returned no row")) };
    }
  } catch (err) {
    return { error: mapDbError(err) };
  }

  // Outside try/catch: redirect() throws NEXT_REDIRECT by design and
  // must propagate, not be swallowed by the DB-error handler. No
  // revalidatePath — redirect re-renders the (dynamic) destination;
  // pairing them would double-fetch. ?created=true drives the flash;
  // &empresa= keeps super_admin on the company they just acted in
  // (admin ignores it — its scope is the session).
  redirect(`/admin/funcionarios?created=true&empresa=${companyId}`);
}

/** Update name/email only. Never role, company, is_active or
 *  onboarding state. RLS scopes the UPDATE for admin; for
 *  super_admin it is transversal by design. A zero-row result means
 *  the target is outside the caller's scope (or gone). */
export async function updateMember(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const ctx = await requireManager();

  const id = formData.get("id");
  if (typeof id !== "string" || id.length === 0) {
    return { error: "Funcionário inválido." };
  }

  const parsed = UpdateMemberSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      fieldErrors[key] ??= issue.message;
    }
    return { error: "Verifique os campos.", fieldErrors };
  }

  let companyId: string | null = null;
  try {
    const updated = await withTenant(ctx, (tx) =>
      tx
        .update(users)
        .set({
          name: parsed.data.name,
          email: parsed.data.email,
          updatedAt: new Date(),
        })
        .where(and(eq(users.id, id), eq(users.role, "member")))
        // companyId comes from the DB row, never the form — the
        // redirect's &empresa= must reflect the real tenant, not a
        // spoofable hidden field.
        .returning({ id: users.id, companyId: users.companyId }),
    );
    const row = updated[0];
    if (!row) {
      // Zero rows = target outside the caller's RLS scope (or gone).
      // For admin, RLS made the UPDATE a no-op on a foreign company.
      return { error: "Funcionário não encontrado." };
    }
    companyId = row.companyId;
  } catch (err) {
    return { error: mapDbError(err) };
  }

  // No revalidatePath — see createMember. members always have a
  // companyId (role-coherence CHECK); ?? "" is a type guard only.
  redirect(`/admin/funcionarios?updated=true&empresa=${companyId ?? ""}`);
}

/**
 * Toggle is_active. Used as a plain `<form action={…}>` (no
 * useActionState) — its return value would be discarded — so it
 * ALWAYS redirects and surfaces the outcome via the flash
 * querystring, preserving &empresa= for super_admin scope. companyId
 * comes from the DB row, never the form.
 *
 * Deactivation never trips the cap. Reactivation (false→true) does —
 * the M0001 trigger raises, mapped to ?error=max_users. A pending
 * (never-onboarded) member cannot be reactivated: no real password,
 * so "active" would be a dead state — defense in depth (the UI also
 * hides the button), correct action is "Reenviar onboarding"
 * (M0012). redirect() returns `never`, so each guard narrows below.
 */
export async function toggleMemberActive(
  formData: FormData,
): Promise<void> {
  const ctx = await requireManager();
  const scopeFallback = ctx.companyId ?? "";

  const id = formData.get("id");
  if (typeof id !== "string" || id.length === 0) {
    redirect(`/admin/funcionarios?error=not_found&empresa=${scopeFallback}`);
  }

  const found = await withTenant(ctx, (tx) =>
    tx
      .select({
        isActive: users.isActive,
        onboardingCompleted: users.onboardingCompleted,
        companyId: users.companyId,
      })
      .from(users)
      .where(and(eq(users.id, id), eq(users.role, "member")))
      .limit(1),
  );
  const member = found[0];
  if (!member) {
    redirect(`/admin/funcionarios?error=not_found&empresa=${scopeFallback}`);
  }

  const companyId = member.companyId ?? "";
  if (!member.onboardingCompleted) {
    redirect(
      `/admin/funcionarios?error=pending_onboarding&empresa=${companyId}`,
    );
  }

  let outcome: "ok" | "max_users" | "unknown" = "ok";
  try {
    await withTenant(ctx, (tx) =>
      tx
        .update(users)
        .set({ isActive: !member.isActive })
        .where(eq(users.id, id)),
    );
  } catch (err) {
    outcome = isMaxUsersError(err) ? "max_users" : "unknown";
    if (outcome === "unknown") {
      console.error("toggleMemberActive unexpected error:", err);
    }
  }

  // Outside the try: redirect throws NEXT_REDIRECT and must not be
  // caught. No revalidatePath — see createMember.
  if (outcome === "max_users") {
    redirect(`/admin/funcionarios?error=max_users&empresa=${companyId}`);
  }
  if (outcome === "unknown") {
    redirect(`/admin/funcionarios?error=unknown&empresa=${companyId}`);
  }
  redirect(`/admin/funcionarios?toggled=true&empresa=${companyId}`);
}
