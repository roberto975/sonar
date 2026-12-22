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
  type ParsedMemberRow,
  type ParseResult,
} from "@/lib/colaboradores/excel";
import { summarizeError } from "@/lib/error-summary";
import { audit } from "@/lib/logger";

import { memberEditLocks } from "./edit-locks";
import {
  planMemberImport,
  type ExistingCompanyUser,
  type ImportPlan,
} from "./import-plan";
import {
  getCompanyCapacity,
  getCompanyName,
  type ImportMembersResult,
  type MemberActionResult,
} from "./queries";
import { CreateMemberSchema, UpdateMemberSchema } from "./schema";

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

/** Whose row the edit form may open: admins and members, never a
 *  super_admin. What each actor may change in it is decided by
 *  updateMember (an admin edits another admin's job title and direct
 *  leader only). */
const EDITABLE_ROLES = inArray(users.role, ["admin", "member"]);

const EMAIL_LOCKED_ERROR =
  "O e-mail não pode ser alterado. Se estiver errado, desative este cadastro e crie outro, ou fale com o suporte do Sonar.";
const ADMIN_NAME_LOCKED_ERROR =
  "O nome de um administrador só é alterado pelo suporte do Sonar. Aqui você define cargo e líder direto.";

/**
 * Map a Postgres error to a friendly message. Parsing by SQLSTATE +
 * partial message match is the correct pattern for trigger errors:
 * the friendly text is built in the app (loose coupling), the DB
 * only emits a stable token. The neon driver surfaces pg fields on
 * the error or its `.cause`; we read both defensively.
 *   23505 unique_violation  (constraint users_email_unique)
 *   P0001 raise_exception   (enforce_max_users → 'company_max_users_exceeded')
 *   23514 check_violation   (M0040: job title length, leader not self,
 *                            leader of another company — the last one
 *                            raised by trg_users_direct_leader_same_company)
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
  if (code === "23514" && constraint === "users_job_title_length") {
    return "Cargo muito longo (máximo 100 caracteres).";
  }
  if (code === "23514" && constraint === "users_direct_leader_not_self") {
    return LEADER_SELF_ERROR;
  }
  if (code === "23514" && message.includes("direct leader")) {
    return LEADER_COMPANY_ERROR;
  }
  // Name and code only: the message of a failed query carries its
  // parameters (e-mails, the provisional password hash, a raw onboarding
  // token). See src/lib/error-summary.ts and TODO.md "raw onboarding token
  // nunca em log".
  console.error(
    "colaboradores action — unexpected DB error:",
    summarizeError(err),
  );
  return "Erro ao salvar colaborador. Tente novamente em alguns instantes.";
}

const LEADER_SELF_ERROR = "Uma pessoa não pode ser líder direta de si mesma.";
const LEADER_COMPANY_ERROR = "O líder direto precisa ser colaborador da mesma empresa.";

/**
 * Friendly pre-check for the direct leader (M0040): set, it must be someone
 * else of the same company. The DB enforces the same (CHECK
 * users_direct_leader_not_self + trigger trg_users_direct_leader_same_company);
 * this turns it into a field message instead of a generic error.
 */
async function directLeaderError(
  ctx: CompanyContext,
  input: { leaderId: string | null; companyId: string; selfId?: string },
): Promise<string | null> {
  if (input.leaderId === null) return null;
  if (input.leaderId === input.selfId) return LEADER_SELF_ERROR;
  const leader = await withTenant(ctx, (tx) =>
    tx
      .select({ id: users.id })
      .from(users)
      .where(
        and(eq(users.id, input.leaderId!), eq(users.companyId, input.companyId)),
      )
      .limit(1),
  );
  return leader[0] ? null : LEADER_COMPANY_ERROR;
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
    jobTitle: formData.get("jobTitle"),
    directLeaderId: formData.get("directLeaderId"),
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

  const leaderError = await directLeaderError(ctx, {
    leaderId: parsed.data.directLeaderId,
    companyId,
  });
  if (leaderError) {
    return {
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: { directLeaderId: leaderError },
    };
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
          jobTitle: parsed.data.jobTitle,
          directLeaderId: parsed.data.directLeaderId,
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
    // summarizeError: the failed query's message would print the raw token.
    console.error(
      "[createMember] onboarding pipeline error:",
      summarizeError(err),
    );
  }

  // Modal flow: revalidate the list so the new row is there when the
  // client closes the modal, and return ok — the client drives the
  // flash (?created=true) + keeps super_admin on the same company.
  revalidatePath(LIST_PATH);
  return { ok: true };
}

/**
 * Update a person's name, job title and direct leader. Never role, company,
 * is_active or onboarding state. Who may change what (decision 09/12/2026):
 *
 *   - E-MAIL: only the super_admin, and each change leaves an audit line.
 *     A company admin never changes an e-mail. The e-mail is the login and
 *     the address "Esqueci minha senha" answers to, so an admin who could
 *     repoint it would receive the reset link, enter as that person, read
 *     their report (even having rated them, docs/ANONYMITY.md §3.13) and
 *     answer evaluations in their name. A wrong e-mail is fixed by
 *     deactivating the record and creating another.
 *   - ANOTHER ADMIN (or the admin themself): job title and direct leader
 *     only, so an evaluated admin has a title in the cycle. Name stays
 *     with the super_admin, like every other admin field.
 *   - A MEMBER: name, job title and direct leader.
 *
 * The form sends every field; a locked field must come back unchanged, and
 * a different value is refused with the reason instead of being ignored.
 * RLS scopes the UPDATE for admin; for super_admin it is transversal by
 * design. A zero-row result means the target is outside the caller's scope
 * (or gone).
 */
export async function updateMember(
  formData: FormData,
): Promise<MemberActionResult> {
  const ctx = await requireManager();
  const isSuperAdmin = ctx.role === "super_admin";

  const id = formData.get("id");
  if (typeof id !== "string" || id.length === 0) {
    return { ok: false, error: "Colaborador inválido." };
  }

  const parsed = UpdateMemberSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    jobTitle: formData.get("jobTitle"),
    directLeaderId: formData.get("directLeaderId"),
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      fieldErrors[key] ??= issue.message;
    }
    return { ok: false, error: "Verifique os campos.", fieldErrors };
  }

  // The current row: its company (the leader must be of the same one;
  // super_admin edits any company, RLS limits admin to their own) and the
  // values the locked fields are compared against.
  const [target] = await withTenant(ctx, (tx) =>
    tx
      .select({
        companyId: users.companyId,
        role: users.role,
        name: users.name,
        email: users.email,
      })
      .from(users)
      .where(and(eq(users.id, id), EDITABLE_ROLES))
      .limit(1),
  );
  if (!target?.companyId) {
    return { ok: false, error: "Colaborador não encontrado." };
  }

  const emailChanged = parsed.data.email !== target.email;
  const { emailLocked, nameLocked } = memberEditLocks({
    actorIsSuperAdmin: isSuperAdmin,
    // EDITABLE_ROLES above leaves only these two.
    targetRole: target.role === "admin" ? "admin" : "member",
  });
  const lockedFieldErrors: Record<string, string> = {};
  if (emailChanged && emailLocked) {
    lockedFieldErrors.email = EMAIL_LOCKED_ERROR;
  }
  if (nameLocked && parsed.data.name !== target.name) {
    lockedFieldErrors.name = ADMIN_NAME_LOCKED_ERROR;
  }
  if (Object.keys(lockedFieldErrors).length > 0) {
    return {
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: lockedFieldErrors,
    };
  }

  const leaderError = await directLeaderError(ctx, {
    leaderId: parsed.data.directLeaderId,
    companyId: target.companyId,
    selfId: id,
  });
  if (leaderError) {
    return {
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: { directLeaderId: leaderError },
    };
  }

  try {
    const updated = await withTenant(ctx, (tx) =>
      tx
        .update(users)
        .set({
          jobTitle: parsed.data.jobTitle,
          directLeaderId: parsed.data.directLeaderId,
          updatedAt: new Date(),
          // Locked fields are left out of the statement, not just
          // re-written with the same value.
          ...(nameLocked ? {} : { name: parsed.data.name }),
          ...(emailLocked ? {} : { email: parsed.data.email }),
        })
        .where(and(eq(users.id, id), EDITABLE_ROLES))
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

  // §3.11 external trail: a login e-mail was repointed. Ids only, never
  // the addresses.
  if (emailChanged) {
    audit.memberEmailChanged({ actorUserId: ctx.userId, targetUserId: id });
  }

  // Modal flow (see createMember): revalidate the list, return ok, and
  // let the client drive the flash (?updated=true) + company scope.
  revalidatePath(LIST_PATH);
  return { ok: true };
}

/**
 * "Tornar administrador": an active member becomes one of their company's
 * admins (board request 21/12/2026, item 5; CLAUDE.md §6, decision 13).
 *
 * ONLY the super_admin. An admin reads the company's reports, so a company
 * admin able to promote would be handing that reading out; and each grant
 * leaves a line in the external trail, which a local script would not.
 * There is no demotion here.
 *
 * Nothing is backfilled for anonymity: what an admin reads is decided at
 * READ time by the admin policies (M0037/M0045), from the evaluations they
 * already completed. The reports of people the new admin rated stay closed
 * to them from the first access (docs/ANONYMITY.md §3.13).
 *
 * The role and is_active guards sit in the UPDATE itself, so a stale row
 * (already promoted, or deactivated meanwhile) changes nothing. The
 * person's open session ends at the next recheck, because the role changed
 * (src/lib/auth/session-policy.ts); they sign in again as admin.
 *
 * Plain `<form action={…}>`: always redirects, outcome in the flash.
 */
export async function grantAdminAction(formData: FormData): Promise<void> {
  const ctx = await getCompanyContext();
  if (ctx.role !== "super_admin") {
    throw new Error("forbidden: only super_admin grants admin");
  }

  const id = formData.get("id");
  if (typeof id !== "string" || id.length === 0) {
    redirect(`${LIST_PATH}?error=not_found`);
  }

  let promoted: { companyId: string | null }[] | null = null;
  try {
    promoted = await withTenant(ctx, (tx) =>
      tx
        .update(users)
        .set({ role: "admin", updatedAt: new Date() })
        .where(
          and(eq(users.id, id), eq(users.role, "member"), eq(users.isActive, true)),
        )
        .returning({ companyId: users.companyId }),
    );
  } catch (err) {
    console.error("grantAdminAction unexpected error:", summarizeError(err));
  }

  // Outside the try: redirect throws NEXT_REDIRECT and must not be caught.
  if (promoted === null) {
    redirect(`${LIST_PATH}?error=unknown`);
  }
  const companyId = promoted[0]?.companyId;
  if (!companyId) {
    redirect(`${LIST_PATH}?error=not_promotable`);
  }

  // §3.11 external trail: who gave whom the admin role, in which company.
  audit.adminGranted({ actorUserId: ctx.userId, targetUserId: id, companyId });

  revalidatePath(LIST_PATH);
  redirect(`${LIST_PATH}?promoted=true`);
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
    console.error("[resendOnboarding] pipeline error:", summarizeError(err));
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
 * preenchido" flow). What each row does is decided by planMemberImport
 * (import-plan.ts): a new e-mail becomes a pending member (same shape as
 * createMember), an e-mail already in the company updates that person
 * (name; title and direct leader when filled), and leaders are linked by
 * e-mail. ALL-OR-NOTHING: if any row has a problem or the new people would
 * exceed the company's contracted max_users, nothing is written and the
 * specific problems come back for the admin to fix. When `sendOnboarding`
 * is checked, each NEW person gets an onboarding e-mail (non-fatal per
 * row, tallied in the result).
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
    console.error("[importMembers] parse error:", summarizeError(err));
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

  const existingByEmail = await loadMentionedUsers(ctx, companyId, parsed.rows);
  const plan = planMemberImport(
    parsed.rows,
    existingByEmail,
    ctx.role === "super_admin" ? "super_admin" : "admin",
  );

  // Capacity: only the new people take a slot.
  const { maxUsers, activeCount } = await getCompanyCapacity(ctx, companyId);
  const remaining = maxUsers - activeCount;
  let capacityError: string | undefined;
  if (plan.inserts.length > remaining) {
    capacityError = `Importar ${plan.inserts.length} colaborador(es) novo(s) excede o limite contratado: restam ${Math.max(remaining, 0)} vaga(s) de ${maxUsers}. Desative inativos ou contate a Serraggio.`;
  }

  // All-or-nothing: any row problem or capacity overflow aborts before
  // writing. The admin fixes the sheet and re-imports.
  if (plan.rowErrors.length > 0 || capacityError) {
    return {
      ok: false,
      error:
        capacityError ??
        "Algumas linhas têm problemas. Corrija e importe novamente.",
      rowErrors: plan.rowErrors,
    };
  }

  let inserted: { id: string; name: string; email: string }[];
  try {
    inserted = await writeImportPlan(ctx, plan, { companyId, existingByEmail });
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
          summarizeError(err),
        );
      }
    }
  }

  revalidatePath(LIST_PATH);
  return {
    ok: true,
    imported: inserted.length,
    updated: plan.updates.length,
    emailsSent,
    emailsFailed,
  };
}

/** The company's users that the sheet mentions, as row e-mails (those rows
 *  update) or leader e-mails (leaders can point at them). */
async function loadMentionedUsers(
  ctx: CompanyContext,
  companyId: string,
  rows: ParsedMemberRow[],
): Promise<Map<string, ExistingCompanyUser>> {
  const mentioned = [
    ...new Set(
      rows
        .flatMap((r) => [r.email, r.leaderEmail])
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e !== ""),
    ),
  ];
  if (mentioned.length === 0) return new Map();
  const found = await withTenant(ctx, (tx) =>
    tx
      .select({ id: users.id, email: users.email, role: users.role })
      .from(users)
      .where(and(eq(users.companyId, companyId), inArray(users.email, mentioned))),
  );
  // Company users are admins or members; super_admin has no company.
  return new Map(
    found.map((u) => [
      u.email,
      { id: u.id, email: u.email, role: u.role as "admin" | "member" },
    ]),
  );
}

/**
 * Write an import plan in ONE transaction (a unique/max_users race or a
 * leader rejected by the M0040 trigger rolls everything back): insert the
 * new people (pending, same shape as createMember), update the existing
 * ones (a blank title keeps the current one), then link direct leaders,
 * now that every leader exists. Returns the inserted people for the
 * onboarding e-mails.
 */
async function writeImportPlan(
  ctx: CompanyContext,
  plan: ImportPlan,
  input: { companyId: string; existingByEmail: Map<string, ExistingCompanyUser> },
): Promise<{ id: string; name: string; email: string }[]> {
  const insertValues = await Promise.all(
    plan.inserts.map(async (u) => ({
      companyId: input.companyId,
      email: u.email,
      passwordHash: await hash(generateProvisionalPassword()),
      name: u.name,
      jobTitle: u.jobTitle,
      role: "member" as const,
      isActive: true,
      onboardingCompleted: false,
      createdBy: ctx.userId,
    })),
  );
  return withTenant(ctx, async (tx) => {
    const inserted = insertValues.length
      ? await tx
          .insert(users)
          .values(insertValues)
          .returning({ id: users.id, name: users.name, email: users.email })
      : [];
    for (const u of plan.updates) {
      await tx
        .update(users)
        .set({
          name: u.name,
          ...(u.jobTitle !== null ? { jobTitle: u.jobTitle } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(users.id, u.id), manageableRoleCondition(ctx)));
    }
    const idByEmail = new Map(
      [...input.existingByEmail.values()].map((u) => [u.email, u.id]),
    );
    for (const u of inserted) idByEmail.set(u.email, u.id);
    for (const link of plan.leaderLinks) {
      await tx
        .update(users)
        .set({ directLeaderId: idByEmail.get(link.leaderEmail)!, updatedAt: new Date() })
        .where(eq(users.id, idByEmail.get(link.email)!));
    }
    return inserted;
  });
}
