"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { withTenant } from "@/db";
import { companies, users } from "@/db/schema";
import { getCompanyContext, type CompanyContext } from "@/lib/auth/context";
import { buildOnboardingInvitation, sendEmail } from "@/lib/email";
import {
  generateOnboardingToken,
  generateProvisionalPassword,
  hash,
} from "@/lib/auth/hash";
import {
  parseMembersWorkbook,
  type ParseResult,
} from "@/lib/colaboradores/excel";

import { CreateMemberSchema, UpdateMemberSchema } from "./schema";
import {
  getCompanyCapacity,
  getCompanyName,
  type ImportMembersResult,
  type ImportRowError,
  type MemberActionResult,
} from "./queries";

const LIST_PATH = "/admin/colaboradores";

/**
 * Colaboradores — mutations only. File-level "use server": every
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
    throw new Error("forbidden: member cannot manage colaboradores");
  }
  return ctx;
}

/** Which roles the acting user may edit/toggle/resend. super_admin
 *  manages admins + members (D: "só super_admin gerencia admins");
 *  admin manages members only. Never super_admin (it has no company_id
 *  and isn't reachable through the company-scoped list anyway). Used as
 *  a WHERE guard so the server enforces it, not just the UI. */
function manageableRoleCondition(ctx: CompanyContext) {
  return ctx.role === "super_admin"
    ? inArray(users.role, ["admin", "member"])
    : eq(users.role, "member");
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
    return "Já existe colaborador com esse e-mail.";
  }
  if (code === "P0001" && message.includes("company_max_users_exceeded")) {
    return "Empresa atingiu o limite de colaboradores ativos contratados. Desative colaboradores inativos antes de adicionar novos.";
  }
  console.error("colaboradores action — unexpected DB error:", err);
  return "Erro ao salvar colaborador. Tente novamente em alguns instantes.";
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

type OnboardingDispatch =
  | { ok: true }
  | { ok: false; reason: "token_failed" | "email_failed"; detail: string };

/**
 * Mint an onboarding token for `userId` and e-mail the link. Shared
 * by createMember (which ignores the result — admin always sees
 * success, decision: "user created" is separate from "email sent")
 * and resendOnboardingAction (which surfaces the result as a flash).
 *
 * The raw token exists only here and in the e-mail body: generated
 * in Node, passed to create_onboarding_token which stores only its
 * SHA-256. create_onboarding_token also invalidates any prior live
 * token for the user (resend supersedes). Called via withTenant so
 * sonar_app's EXECUTE grant applies; the function is SECURITY
 * DEFINER and does its own RLS bypass internally.
 */
async function dispatchOnboarding(
  ctx: CompanyContext,
  member: { userId: string; name: string; email: string; companyName: string },
): Promise<OnboardingDispatch> {
  const tokenRaw = generateOnboardingToken();

  const res = await withTenant(ctx, (tx) =>
    tx.execute(
      sql`SELECT success, error_reason
            FROM create_onboarding_token(${member.userId}::uuid, ${tokenRaw}::text, 72::int)`,
    ),
  );
  const row = res.rows[0] as
    | { success: boolean; error_reason: string | null }
    | undefined;
  if (row?.success !== true) {
    return {
      ok: false,
      reason: "token_failed",
      detail: row?.error_reason ?? "no row",
    };
  }

  const mail = buildOnboardingInvitation({
    memberName: member.name,
    companyName: member.companyName,
    tokenRaw,
  });
  const sent = await sendEmail({
    to: member.email,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
  });
  if (!sent.success) {
    return { ok: false, reason: "email_failed", detail: sent.error };
  }
  return { ok: true };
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
  formData: FormData,
): Promise<MemberActionResult> {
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
    return { ok: false, error: "Verifique os campos.", fieldErrors };
  }

  // companyId AND companyName resolved together: super_admin from
  // the validated target company (one SELECT, extended to name so
  // there is no second query); admin from the session + a scoped
  // name lookup.
  let companyId: string;
  let companyName: string;
  if (ctx.role === "super_admin") {
    if (!parsed.data.companyId) {
      return { ok: false, error: "Selecione uma empresa antes de cadastrar." };
    }
    const exists = await withTenant(ctx, (tx) =>
      tx
        .select({ id: companies.id, name: companies.name })
        .from(companies)
        .where(eq(companies.id, parsed.data.companyId!))
        .limit(1),
    );
    if (!exists[0]) {
      return { ok: false, error: "Empresa selecionada não encontrada." };
    }
    companyId = parsed.data.companyId;
    companyName = exists[0].name;
  } else {
    // admin: company comes from the session, never the form.
    companyId = ctx.companyId;
    companyName = (await getCompanyName(ctx, companyId)) ?? "";
  }

  const passwordHash = await hash(generateProvisionalPassword());

  let createdId: string | undefined;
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
      return { ok: false, error: mapDbError(new Error("insert returned no row")) };
    }
    createdId = inserted[0].id;
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  // Onboarding pipeline. NON-FATAL by decision: the admin's job
  // ("create the member") succeeded; sending the e-mail is a
  // separate operational concern. A token/e-mail failure only logs —
  // the member stays pending and the admin can "Reenviar onboarding"
  // in one click. The admin always sees the success flash (no
  // email-status UI). This try/catch only logs.
  try {
    const result = await dispatchOnboarding(ctx, {
      userId: createdId,
      name: parsed.data.name,
      email: parsed.data.email,
      companyName,
    });
    if (!result.ok) {
      console.error(
        `[createMember] onboarding ${result.reason} for ${createdId}: ${result.detail}`,
      );
    }
  } catch (err) {
    console.error("[createMember] onboarding pipeline error:", err);
  }

  // Modal flow: revalidate the list so the new row is there when the
  // client closes the modal, and return ok — the client drives the
  // flash (?created=true) + keeps super_admin on the same company.
  revalidatePath(LIST_PATH);
  return { ok: true };
}

/** Update name/email only. Never role, company, is_active or
 *  onboarding state. RLS scopes the UPDATE for admin; for
 *  super_admin it is transversal by design. A zero-row result means
 *  the target is outside the caller's scope (or gone). */
export async function updateMember(
  formData: FormData,
): Promise<MemberActionResult> {
  const ctx = await requireManager();

  const id = formData.get("id");
  if (typeof id !== "string" || id.length === 0) {
    return { ok: false, error: "Colaborador inválido." };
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
    return { ok: false, error: "Verifique os campos.", fieldErrors };
  }

  try {
    const updated = await withTenant(ctx, (tx) =>
      tx
        .update(users)
        .set({
          name: parsed.data.name,
          email: parsed.data.email,
          updatedAt: new Date(),
        })
        .where(and(eq(users.id, id), manageableRoleCondition(ctx)))
        .returning({ id: users.id }),
    );
    if (!updated[0]) {
      // Zero rows = target outside the caller's RLS scope (or gone).
      // For admin, RLS made the UPDATE a no-op on a foreign company.
      return { ok: false, error: "Colaborador não encontrado." };
    }
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  // Modal flow (see createMember): revalidate the list, return ok, and
  // let the client drive the flash (?updated=true) + company scope.
  revalidatePath(LIST_PATH);
  return { ok: true };
}

/**
 * Toggle is_active. Used as a plain `<form action={…}>` (no
 * useActionState) — its return value would be discarded — so it
 * ALWAYS redirects and surfaces the outcome via the flash
 * querystring. Company scope lives in the sonar_admin_company cookie
 * (HttpOnly), so the redirect URL no longer carries it.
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

  const id = formData.get("id");
  if (typeof id !== "string" || id.length === 0) {
    redirect(`/admin/colaboradores?error=not_found`);
  }

  const found = await withTenant(ctx, (tx) =>
    tx
      .select({
        isActive: users.isActive,
        onboardingCompleted: users.onboardingCompleted,
      })
      .from(users)
      .where(and(eq(users.id, id), manageableRoleCondition(ctx)))
      .limit(1),
  );
  const member = found[0];
  if (!member) {
    redirect(`/admin/colaboradores?error=not_found`);
  }

  if (!member.onboardingCompleted) {
    redirect(`/admin/colaboradores?error=pending_onboarding`);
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

  // Outside the try: redirect throws NEXT_REDIRECT and must not be caught.
  if (outcome === "max_users") {
    redirect(`/admin/colaboradores?error=max_users`);
  }
  if (outcome === "unknown") {
    redirect(`/admin/colaboradores?error=unknown`);
  }
  // Invalidate the list's cached render before the success redirect: the
  // toggle only changes the query string (?toggled=true), not the pathname,
  // so without this the client Router Cache serves the stale pre-toggle row
  // (the active/inactive state lags until the cache expires).
  revalidatePath(LIST_PATH);
  redirect(`/admin/colaboradores?toggled=true`);
}

/**
 * "Reenviar onboarding". Plain `<form action={…}>` (no
 * useActionState) — always redirects, surfacing the outcome via the
 * flash querystring (unlike createMember, where e-mail failure is
 * hidden: a manual resend is an explicit operator action, so its
 * result must be visible). Field name `id` (consistent with the
 * toggle/edit forms). companyId still comes from the DB row (the
 * e-mail pipeline needs the company name); it just isn't echoed back
 * to the URL — the sonar_admin_company cookie carries scope.
 *
 * Server-side defense in depth even though the button only renders
 * for pending members: the row could be stale (member onboarded
 * between render and click) or deactivated — those are real, mapped
 * to already_onboarded / user_inactive. redirect() returns `never`,
 * so each guard narrows below it.
 */
export async function resendOnboardingAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireManager();

  const id = formData.get("id");
  if (typeof id !== "string" || id.length === 0) {
    redirect(`/admin/colaboradores?error=not_found`);
  }

  const found = await withTenant(ctx, (tx) =>
    tx
      .select({
        name: users.name,
        email: users.email,
        companyId: users.companyId,
        isActive: users.isActive,
        onboardingCompleted: users.onboardingCompleted,
      })
      .from(users)
      .where(and(eq(users.id, id), manageableRoleCondition(ctx)))
      .limit(1),
  );
  const member = found[0];
  if (!member) {
    redirect(`/admin/colaboradores?error=not_found`);
  }

  const companyId = member.companyId ?? "";
  if (member.onboardingCompleted) {
    redirect(`/admin/colaboradores?error=already_onboarded`);
  }
  if (!member.isActive) {
    redirect(`/admin/colaboradores?error=user_inactive`);
  }

  const companyName = (await getCompanyName(ctx, companyId)) ?? "";

  let result: OnboardingDispatch;
  try {
    result = await dispatchOnboarding(ctx, {
      userId: id,
      name: member.name,
      email: member.email,
      companyName,
    });
  } catch (err) {
    console.error("[resendOnboarding] pipeline error:", err);
    redirect(`/admin/colaboradores?error=unknown`);
  }

  if (!result.ok) {
    console.error(
      `[resendOnboarding] ${result.reason} for ${id}: ${result.detail}`,
    );
    const flag =
      result.reason === "email_failed" ? "email_failed" : "unknown";
    redirect(`/admin/colaboradores?error=${flag}`);
  }

  redirect(`/admin/colaboradores?resent=true`);
}

/**
 * Bulk-import members from an uploaded .xlsx (the "Importar modelo
 * preenchido" flow). ALL-OR-NOTHING: if any row fails validation, is a
 * duplicate (in-file or already registered), or the batch would exceed
 * the company's contracted max_users, nothing is written and the
 * specific problems come back for the admin to fix. On success every
 * row is inserted as a pending member (same shape as createMember);
 * when `sendOnboarding` is checked each also gets an onboarding e-mail
 * (non-fatal per row, tallied in the result).
 *
 * companyId resolution mirrors createMember: admin → own company;
 * super_admin → the submitted UUID re-validated against the real list.
 */
export async function importMembersFromExcel(
  formData: FormData,
): Promise<ImportMembersResult> {
  const ctx = await requireManager();

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Selecione um arquivo .xlsx preenchido." };
  }
  const isXlsx =
    file.name.toLowerCase().endsWith(".xlsx") ||
    file.type ===
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (!isXlsx) {
    return {
      ok: false,
      error:
        "Formato inválido. Use o modelo .xlsx (baixe pelo botão “Baixar modelo”).",
    };
  }

  const sendOnboarding = formData.get("sendOnboarding") === "on";

  // Resolve target company + name (same rule as createMember).
  let companyId: string;
  let companyName: string;
  if (ctx.role === "super_admin") {
    const target = formData.get("companyId");
    if (typeof target !== "string" || target.length === 0) {
      return { ok: false, error: "Selecione uma empresa antes de importar." };
    }
    const exists = await withTenant(ctx, (tx) =>
      tx
        .select({ id: companies.id, name: companies.name })
        .from(companies)
        .where(eq(companies.id, target))
        .limit(1),
    );
    if (!exists[0]) {
      return { ok: false, error: "Empresa selecionada não encontrada." };
    }
    companyId = exists[0].id;
    companyName = exists[0].name;
  } else {
    companyId = ctx.companyId;
    companyName = (await getCompanyName(ctx, companyId)) ?? "";
  }

  // Parse the workbook (header validated inside; fields validated below).
  let parsed: ParseResult;
  try {
    parsed = await parseMembersWorkbook(await file.arrayBuffer());
  } catch (err) {
    console.error("[importMembers] parse error:", err);
    return {
      ok: false,
      error:
        "Não foi possível ler o arquivo. Confirme que é um .xlsx válido (use o modelo).",
    };
  }
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  if (parsed.rows.length === 0) {
    return { ok: false, error: "A planilha não tem nenhuma linha preenchida." };
  }

  // Per-row field validation — reuse CreateMemberSchema so the rules
  // match individual cadastro exactly (email lowercased/trimmed, etc.).
  const rowErrors: ImportRowError[] = [];
  const validated: { row: number; name: string; email: string }[] = [];
  for (const r of parsed.rows) {
    const v = CreateMemberSchema.safeParse({ name: r.name, email: r.email });
    if (!v.success) {
      rowErrors.push({
        row: r.row,
        message: v.error.issues[0]?.message ?? "Linha inválida.",
      });
      continue;
    }
    validated.push({ row: r.row, name: v.data.name, email: v.data.email });
  }

  // Duplicate e-mails WITHIN the file (already lowercased by the schema).
  const firstSeenAt = new Map<string, number>();
  for (const v of validated) {
    const prev = firstSeenAt.get(v.email);
    if (prev !== undefined) {
      rowErrors.push({
        row: v.row,
        message: `E-mail repetido na planilha (já aparece na linha ${prev}).`,
      });
    } else {
      firstSeenAt.set(v.email, v.row);
    }
  }
  const unique = validated.filter((v) => firstSeenAt.get(v.email) === v.row);

  // E-mails already registered in this company.
  if (unique.length > 0) {
    const existing = await withTenant(ctx, (tx) =>
      tx
        .select({ email: users.email })
        .from(users)
        .where(
          and(
            eq(users.companyId, companyId),
            inArray(
              users.email,
              unique.map((u) => u.email),
            ),
          ),
        ),
    );
    const taken = new Set(existing.map((e) => e.email));
    for (const u of unique) {
      if (taken.has(u.email)) {
        rowErrors.push({
          row: u.row,
          message: "Já existe colaborador com esse e-mail.",
        });
      }
    }
  }

  // Capacity: active users + everyone we'd insert must fit max_users.
  const toInsert = unique.filter(
    (u) => !rowErrors.some((e) => e.row === u.row),
  );
  const { maxUsers, activeCount } = await getCompanyCapacity(ctx, companyId);
  const remaining = maxUsers - activeCount;
  let capacityError: string | undefined;
  if (toInsert.length > remaining) {
    capacityError = `Importar ${toInsert.length} colaborador(es) excede o limite contratado: restam ${Math.max(remaining, 0)} vaga(s) de ${maxUsers}. Desative inativos ou contate a Serraggio.`;
  }

  // All-or-nothing: any row problem or capacity overflow aborts before
  // writing. The admin fixes the sheet and re-imports.
  if (rowErrors.length > 0 || capacityError) {
    rowErrors.sort((a, b) => a.row - b.row);
    return {
      ok: false,
      error:
        capacityError ??
        "Algumas linhas têm problemas. Corrija e importe novamente.",
      rowErrors,
    };
  }

  // Insert all rows in one transaction (provisional hash per row, same
  // pending shape as createMember). A unique/max_users race rolls the
  // whole batch back — nothing partial.
  const valuesWithHash = await Promise.all(
    toInsert.map(async (u) => ({
      companyId,
      email: u.email,
      passwordHash: await hash(generateProvisionalPassword()),
      name: u.name,
      role: "member" as const,
      isActive: true,
      onboardingCompleted: false,
      createdBy: ctx.userId,
    })),
  );
  let inserted: { id: string; name: string; email: string }[];
  try {
    inserted = await withTenant(ctx, (tx) =>
      tx
        .insert(users)
        .values(valuesWithHash)
        .returning({ id: users.id, name: users.name, email: users.email }),
    );
  } catch (err) {
    return { ok: false, error: mapDbError(err) };
  }

  // Onboarding e-mails (optional, per the modal checkbox). Non-fatal
  // per row, exactly like createMember: a failure only logs + tallies;
  // the admin can "Reenviar onboarding" individually afterward.
  let emailsSent = 0;
  let emailsFailed = 0;
  if (sendOnboarding) {
    for (const u of inserted) {
      try {
        const res = await dispatchOnboarding(ctx, {
          userId: u.id,
          name: u.name,
          email: u.email,
          companyName,
        });
        if (res.ok) {
          emailsSent++;
        } else {
          emailsFailed++;
          console.error(
            `[importMembers] onboarding ${res.reason} for ${u.id}: ${res.detail}`,
          );
        }
      } catch (err) {
        emailsFailed++;
        console.error(
          `[importMembers] onboarding pipeline error for ${u.id}:`,
          err,
        );
      }
    }
  }

  revalidatePath(LIST_PATH);
  return { ok: true, imported: inserted.length, emailsSent, emailsFailed };
}
