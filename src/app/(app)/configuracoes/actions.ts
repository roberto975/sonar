"use server";

import { eq } from "drizzle-orm";

import { signOut } from "@/auth";
import { withTenant } from "@/db";
import { users } from "@/db/schema";
import { getCompanyContext, type CompanyContext } from "@/lib/auth/context";
import { hash, verify } from "@/lib/auth/hash";

import { ChangePasswordSchema } from "./schema";

/**
 * Change the signed-in user's password (/configuracoes, PRODUCT.md §2.2).
 *
 * Authenticated, own-row only: the UPDATE targets `id = ctx.userId`
 * exclusively, and the DB enforces the same scope — members go through the
 * M0032 policy (own row) + column-guard trigger (only password_hash /
 * updated_at may change); admins through their company policy. Requires the
 * CURRENT password: a stolen session must not be enough to take over the
 * account by rotating its credential.
 *
 * After the change the person logs in again. Every session carries a
 * fingerprint of the password it was opened with
 * (src/lib/auth/session-policy.ts), so the account check ends the sessions
 * of the old password within minutes, on every device. This one is ended
 * right here, so the person is sent to the login now instead of being
 * dropped in the middle of something a few minutes later.
 *
 * Logging: nothing here logs identity or any password material — the only
 * failure modes are returned to the caller.
 */

/** Same banner the onboarding and the password reset land on. */
const LOGIN_AFTER_CHANGE = "/login?flash=password_set";

export interface ChangePasswordState {
  error?: string;
  fieldErrors?: Record<string, string>;
}

export async function changePasswordAction(
  _prev: ChangePasswordState,
  formData: FormData,
): Promise<ChangePasswordState> {
  const ctx = await getCompanyContext();

  const parsed = ChangePasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    password: formData.get("password"),
    confirmation: formData.get("confirmation"),
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      fieldErrors[key] ??= issue.message;
    }
    return { fieldErrors };
  }

  let failure: ChangePasswordState | null;
  try {
    failure = await replaceOwnPassword(ctx, {
      currentPassword: parsed.data.currentPassword,
      newPassword: parsed.data.password,
    });
  } catch {
    return { error: "Não foi possível alterar a senha. Tente novamente." };
  }
  if (failure) return failure;

  // Redirects (throws), so it stays outside the try above.
  await signOut({ redirectTo: LOGIN_AFTER_CHANGE });
  return {};
}

/** Null when the password was replaced; otherwise what to show. */
async function replaceOwnPassword(
  ctx: CompanyContext,
  input: { currentPassword: string; newPassword: string },
): Promise<ChangePasswordState | null> {
  return withTenant(ctx, async (tx): Promise<ChangePasswordState | null> => {
    const [row] = await tx
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, ctx.userId))
      .limit(1);
    if (!row) {
      return { error: "Não foi possível carregar sua conta." };
    }

    const currentMatches = await verify(input.currentPassword, row.passwordHash);
    if (!currentMatches) {
      return { fieldErrors: { currentPassword: "Senha atual incorreta." } };
    }

    const newHash = await hash(input.newPassword);
    const updated = await tx
      .update(users)
      .set({ passwordHash: newHash, updatedAt: new Date() })
      .where(eq(users.id, ctx.userId))
      .returning({ id: users.id });

    if (updated.length !== 1) {
      // RLS filtered the row (policy missing/misconfigured) — loud
      // generic failure, nothing about why.
      return { error: "Não foi possível alterar a senha." };
    }
    return null;
  });
}
