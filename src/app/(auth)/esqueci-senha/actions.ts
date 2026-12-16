"use server";

import { after } from "next/server";
import { z } from "zod";

import { processPasswordResetRequest } from "@/lib/auth/password-reset";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

/**
 * "Esqueci minha senha" request (board request 07/12/2026, M0044).
 *
 * The answer is the same whether the account exists or not, and it goes
 * out BEFORE any lookup: the account check, the token and the e-mail run
 * in `after()` (processPasswordResetRequest), so the response time says
 * nothing about the account either. Only the format check and the per-IP
 * brake answer differently, and neither depends on the account.
 */

export interface ForgotPasswordState {
  sent?: boolean;
  error?: string;
}

const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Informe um e-mail válido."));

export async function requestPasswordResetAction(
  _previous: ForgotPasswordState,
  formData: FormData,
): Promise<ForgotPasswordState> {
  const parsed = EmailSchema.safeParse(String(formData.get("email") ?? ""));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Informe um e-mail válido." };
  }

  const rate = await checkRateLimit("password_reset", await getClientIp());
  if (!rate.ok) {
    return {
      error: "Muitas tentativas em sequência. Aguarde um minuto e tente novamente.",
    };
  }

  const email = parsed.data;
  after(() => processPasswordResetRequest(email));
  return { sent: true };
}
