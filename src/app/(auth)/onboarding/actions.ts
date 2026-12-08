"use server";

import { redirect } from "next/navigation";

import {
  type SetPasswordState,
  setPasswordWithToken,
} from "@/lib/auth/password-token";

/**
 * Set the first password via an onboarding token (purpose 'onboarding').
 * Validation, rate limit, consume and the single generic failure message
 * live in setPasswordWithToken (src/lib/auth/password-token.ts).
 *
 * On success, redirect to /login with a flash (no auto-login — the member
 * re-types the new password on the real login screen, which also gets it
 * into the browser password manager). redirect() throws NEXT_REDIRECT, so
 * it stays out of any try/catch.
 */
const INVALID =
  "Link inválido ou expirado. Verifique o link no e-mail ou peça para o administrador reenviar.";

export async function consumeOnboardingAction(
  _previous: SetPasswordState,
  formData: FormData,
): Promise<SetPasswordState> {
  const result = await setPasswordWithToken(formData, "onboarding", INVALID);
  if (!result.ok) return result.state;
  redirect("/login?flash=password_set");
}
