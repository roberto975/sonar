"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";

import { authLog } from "@/lib/auth/events";
import { sendPasswordChangedNotice } from "@/lib/auth/password-reset";
import {
  type SetPasswordState,
  setPasswordWithToken,
} from "@/lib/auth/password-token";

/**
 * Set a new password via a reset token (purpose 'password_reset', M0044).
 * Validation, rate limit, consume and the single generic failure message
 * live in setPasswordWithToken.
 *
 * On success: one audit line, the "senha alterada" notice to the account's
 * inbox (after the response), and /login with a flash. No auto-login.
 * Sessions opened with the old password end at their next account check,
 * within minutes (src/lib/auth/session-policy.ts, docs/ANONYMITY.md
 * §3.8.1).
 */
const INVALID =
  "Link inválido ou expirado. Peça um novo link em “Esqueci minha senha”.";

export async function resetPasswordAction(
  _previous: SetPasswordState,
  formData: FormData,
): Promise<SetPasswordState> {
  const result = await setPasswordWithToken(formData, "password_reset", INVALID);
  if (!result.ok) return result.state;

  const changedAt = new Date();
  authLog.event("password_reset_completed", { userId: result.userId });
  after(() => sendPasswordChangedNotice(result.userEmail, changedAt));
  redirect("/login?flash=password_set");
}
