"use server";

import { eq } from "drizzle-orm";

import { withTenant } from "@/db";
import { users } from "@/db/schema";
import { getCompanyContext } from "@/lib/auth/context";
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
 * Logging: nothing here logs identity or any password material — the only
 * failure modes are returned to the caller. Known JWT trade-off (CLAUDE.md
 * §3): other sessions stay valid up to maxAge (1h) — acceptable under the
 * current threat model; revisit with the database-session migration.
 */

export interface ChangePasswordState {
  success?: boolean;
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

  try {
    return await withTenant(ctx, async (tx): Promise<ChangePasswordState> => {
      const [row] = await tx
        .select({ passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.id, ctx.userId))
        .limit(1);
      if (!row) {
        return { error: "Não foi possível carregar sua conta." };
      }

      const currentMatches = await verify(
        parsed.data.currentPassword,
        row.passwordHash,
      );
      if (!currentMatches) {
        return { fieldErrors: { currentPassword: "Senha atual incorreta." } };
      }

      const newHash = await hash(parsed.data.password);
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
      return { success: true };
    });
  } catch {
    return { error: "Não foi possível alterar a senha. Tente novamente." };
  }
}
