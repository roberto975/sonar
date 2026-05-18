import { and, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { withTenant } from "@/db";
import { companies, users } from "@/db/schema";
import { getCompanyContext, type CompanyContext } from "@/lib/auth/context";
import { generateProvisionalPassword, hash } from "@/lib/auth/hash";

import { CreateMemberSchema, UpdateMemberSchema } from "./schema";

/**
 * Funcionários CRUD — reads + mutations.
 *
 * NO file-level "use server": `listMembers` is a plain server-side
 * helper called directly by the Server Component page (returns a
 * rich array, not an action result). The three mutations carry an
 * inline "use server" so they are individually server actions —
 * usable from the Gate 3B client forms — without forcing every
 * export in this module to become one.
 *
 * Authorization is defense-in-depth: the proxy already blocks member
 * from /admin/*, and the admin layout asserts the company is active.
 * Every mutation nonetheless re-derives the role from the session
 * (`requireManager`) because a server action is a public endpoint —
 * same discipline as loginAction.
 *
 * RLS recap (see src/db/index.ts): `withTenant(ctx, …)` scopes
 * automatically for admin (own company). For super_admin it scopes
 * to NOTHING (all rows) — so any super_admin query that must be
 * company-bounded carries an explicit WHERE company_id, and any
 * write validates the target company against the real list first (a
 * UUID shape check is not authorization).
 */

export type MemberStatus = "active" | "pending" | "inactive";

export interface MemberRow {
  id: string;
  name: string;
  email: string;
  status: MemberStatus;
  createdAt: Date;
  createdByEmail: string | null;
}

function deriveStatus(isActive: boolean, onboarded: boolean): MemberStatus {
  if (!isActive) return "inactive";
  return onboarded ? "active" : "pending";
}

/**
 * List ALL members of one company (active and inactive). Plain
 * helper (NOT a server action) — the Server Component page awaits it
 * directly and hands the full array to the client List, which does
 * search + active/inactive filtering in memory. At the product's
 * volume (10–100 employees per company) client-side filtering is the
 * right call; server round-trips per keystroke would be overkill.
 *
 * Always filtered to role = 'member': admins/super_admin are not
 * "funcionários". For admin, RLS also enforces the company; the
 * explicit company_id predicate is what actually scopes super_admin
 * (RLS admits all rows for that role). Changing company (super_admin)
 * IS a server round-trip — different DB scope — driven by ?empresa=.
 */
export async function listMembers(
  ctx: CompanyContext,
  companyId: string,
): Promise<MemberRow[]> {
  const creator = alias(users, "creator");

  const rows = await withTenant(ctx, (tx) =>
    tx
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        isActive: users.isActive,
        onboardingCompleted: users.onboardingCompleted,
        createdAt: users.createdAt,
        createdByEmail: creator.email,
      })
      .from(users)
      .leftJoin(creator, eq(users.createdBy, creator.id))
      .where(and(eq(users.role, "member"), eq(users.companyId, companyId)))
      .orderBy(users.name),
  );

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    status: deriveStatus(r.isActive, r.onboardingCompleted),
    createdAt: r.createdAt,
    createdByEmail: r.createdByEmail,
  }));
}

/**
 * List companies for the super_admin empresa filter. Returns [] for
 * non-super_admin (the filter is not rendered for them). RLS admits
 * all companies under the super_admin role policy — no SECURITY
 * DEFINER needed (the §7 "4th door" discussion concluded: not
 * required).
 */
export async function listCompanies(
  ctx: CompanyContext,
): Promise<{ id: string; name: string }[]> {
  if (ctx.role !== "super_admin") return [];
  return withTenant(ctx, (tx) =>
    tx
      .select({ id: companies.id, name: companies.name })
      .from(companies)
      .orderBy(companies.name),
  );
}

export interface ActionState {
  error?: string;
  fieldErrors?: Record<string, string>;
}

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
 *
 * NOTE: the exact thrown shape is exercised for real in Gate 3B
 * (when the mutations run); 3A only lists. Codes used:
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
  "use server";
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

  let createdId: string;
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
    const row = inserted[0];
    if (!row) {
      // INSERT … RETURNING yields exactly one row on success; no row
      // means the write did not land (should be unreachable — a
      // failed insert throws). Treat as an unexpected error.
      return { error: mapDbError(new Error("insert returned no row")) };
    }
    createdId = row.id;
  } catch (err) {
    return { error: mapDbError(err) };
  }

  // Outside try/catch: redirect() throws NEXT_REDIRECT by design and
  // must propagate, not be swallowed by the DB-error handler.
  revalidatePath("/admin/funcionarios");
  redirect(`/admin/funcionarios?created=${createdId}`);
}

/** Update name/email only. Never role, company, is_active or
 *  onboarding state. RLS scopes the UPDATE for admin; for
 *  super_admin it is transversal by design. A zero-row result means
 *  the target is outside the caller's scope (or gone). */
export async function updateMember(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  "use server";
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

  let affected: number;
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
        .returning({ id: users.id }),
    );
    affected = updated.length;
  } catch (err) {
    return { error: mapDbError(err) };
  }

  if (affected === 0) {
    return { error: "Funcionário não encontrado." };
  }

  revalidatePath("/admin/funcionarios");
  redirect(`/admin/funcionarios?updated=${id}`);
}

/**
 * Toggle is_active. Deactivation never trips the cap. Reactivation
 * (false→true) does — the M0001 trigger raises, mapped to a friendly
 * message. A pending (never-onboarded) member cannot be reactivated:
 * it has no real password, so "active" would be a dead state — the
 * correct action there is "Reenviar onboarding" (Gate 3B / M0012).
 */
export async function toggleMemberActive(
  formData: FormData,
): Promise<ActionState> {
  "use server";
  const ctx = await requireManager();

  const id = formData.get("id");
  if (typeof id !== "string" || id.length === 0) {
    return { error: "Funcionário inválido." };
  }

  const found = await withTenant(ctx, (tx) =>
    tx
      .select({
        isActive: users.isActive,
        onboardingCompleted: users.onboardingCompleted,
      })
      .from(users)
      .where(and(eq(users.id, id), eq(users.role, "member")))
      .limit(1),
  );
  const member = found[0];
  if (!member) {
    return { error: "Funcionário não encontrado." };
  }

  if (member.isActive) {
    await withTenant(ctx, (tx) =>
      tx.update(users).set({ isActive: false }).where(eq(users.id, id)),
    );
  } else {
    if (!member.onboardingCompleted) {
      return {
        error:
          "Não é possível reativar antes do onboarding completo. Reenvie o onboarding.",
      };
    }
    try {
      await withTenant(ctx, (tx) =>
        tx.update(users).set({ isActive: true }).where(eq(users.id, id)),
      );
    } catch (err) {
      return { error: mapDbError(err) };
    }
  }

  revalidatePath("/admin/funcionarios");
  return {};
}
