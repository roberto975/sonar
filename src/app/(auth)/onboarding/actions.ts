"use server";

import { sql } from "drizzle-orm";
import { redirect } from "next/navigation";

import { dbPublic } from "@/db";
import { hash } from "@/lib/auth/hash";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

import { SetPasswordSchema } from "./schema";

export interface ActionState {
  error?: string;
  fieldErrors?: Record<string, string>;
}

/**
 * Set the password via an onboarding token. PRE-AUTH: no session,
 * no ctx — uses dbPublic (the designated client for pre-auth routes;
 * src/db/index.ts). consume_onboarding_token is SECURITY DEFINER, so
 * it does its own RLS bypass internally; dbPublic just needs the
 * EXECUTE grant.
 *
 * Error handling collapses EVERY consume failure (invalid_token,
 * already_used, expired, already_onboarded, user_inactive) into ONE
 * generic message. This is the function's COMMENT contract (CLAUDE.md
 * §2/§7, ANONYMITY.md §3.8.1): revealing which reason leaks token /
 * user-state enumeration. The specific reason goes to console.error
 * only (audit/debug; never the raw token — see TODO.md invariant).
 *
 * On success, redirect to /login with a flash (no auto-login — the
 * member re-types the new password on the real login screen, which
 * also gets it into the browser password manager). redirect() throws
 * NEXT_REDIRECT and MUST sit outside the try/catch.
 */
const INVALID = "Link inválido ou expirado. Verifique o link no e-mail ou peça para o administrador reenviar.";

export async function consumeOnboardingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = SetPasswordSchema.safeParse({
    token: formData.get("token"),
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

  // Pre-auth abuse brake (Sprint 4): per-IP only — there is no meaningful
  // per-target key here (the token is 256-bit random, not enumerable; the
  // limiter guards against automated flooding, not guessing). Fail-open by
  // design — see src/lib/security/rate-limit.ts.
  const clientIp = await getClientIp();
  const rate = await checkRateLimit("onboarding", clientIp);
  if (!rate.ok) {
    return {
      error: "Muitas tentativas em sequência. Aguarde um minuto e tente novamente.",
    };
  }

  try {
    const passwordHash = await hash(parsed.data.password);
    const result = await dbPublic.execute(
      sql`SELECT success, error_reason
            FROM consume_onboarding_token(${parsed.data.token}, ${passwordHash})`,
    );
    const row = result.rows[0] as
      | { success: boolean; error_reason: string | null }
      | undefined;

    if (row?.success !== true) {
      // Audit/debug only — NEVER surfaced to the user, NEVER the raw
      // token (TODO.md "raw token never in log" invariant).
      console.error(
        "[onboarding] consume failed:",
        row?.error_reason ?? "no_row",
      );
      return { error: INVALID };
    }
  } catch (err) {
    console.error("[onboarding] consume exception:", err);
    return {
      error:
        "Erro ao processar o link. Tente novamente em alguns instantes.",
    };
  }

  // Outside try/catch: NEXT_REDIRECT must propagate, not be caught.
  redirect("/login?flash=password_set");
}
