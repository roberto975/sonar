import { sql } from "drizzle-orm";

import { dbPublic } from "@/db";
import { hash } from "@/lib/auth/hash";
import { SetPasswordSchema } from "@/lib/auth/set-password-schema";
import { summarizeError } from "@/lib/error-summary";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

/**
 * Sonar — setting a password through an e-mailed token. Shared by
 * /onboarding (first password) and /redefinir-senha ("Esqueci minha
 * senha"); the token's purpose (M0044) keeps the two apart: a link only
 * works on its own page. docs/ANONYMITY.md §3.8.1.
 *
 * PRE-AUTH: no session, no ctx — dbPublic plus the SECURITY DEFINER
 * functions peek_onboarding_token / consume_onboarding_token.
 *
 * Every consume failure (invalid, used, expired, wrong purpose, user
 * state) collapses into ONE message per page: revealing the reason would
 * let a prober enumerate tokens and account states. The reason goes to
 * the server log only, never with the raw token. Exceptions are logged
 * with summarizeError (name + code): the driver puts the query parameters,
 * token and password hash included, in the error message.
 */

export type TokenPurpose = "onboarding" | "password_reset";

/** The 64-hex shape generateOnboardingToken emits. */
export const TOKEN_RE = /^[0-9a-f]{64}$/;

export interface SetPasswordState {
  error?: string;
  fieldErrors?: Record<string, string>;
}

export type SetPasswordResult =
  | { ok: true; userId: string; userEmail: string }
  | { ok: false; state: SetPasswordState };

const RATE_LIMIT_SCOPE: Record<TokenPurpose, string> = {
  onboarding: "onboarding",
  password_reset: "password_reset_set",
};

/**
 * Read-only check before rendering the form (mail scanners prefetch GET
 * links, so opening a link must never consume it). UX only: consume at
 * submit is the authority. FAILS OPEN: a DB hiccup renders the form and
 * consume decides.
 */
export async function isTokenUsable(
  token: string,
  purpose: TokenPurpose,
): Promise<boolean> {
  try {
    const result = await dbPublic.execute(
      sql`SELECT peek_onboarding_token(${token}, ${purpose}) AS usable`,
    );
    const row = result.rows[0] as { usable: boolean } | undefined;
    return row?.usable !== false;
  } catch (err) {
    console.error(`[${purpose}] peek exception:`, summarizeError(err));
    return true;
  }
}

export async function setPasswordWithToken(
  formData: FormData,
  purpose: TokenPurpose,
  invalidLinkMessage: string,
): Promise<SetPasswordResult> {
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
    return { ok: false, state: { fieldErrors } };
  }

  // Per-IP brake only: the token is 256-bit random, not guessable; the
  // limiter guards against automated flooding. Fail-open by design.
  const rate = await checkRateLimit(RATE_LIMIT_SCOPE[purpose], await getClientIp());
  if (!rate.ok) {
    return {
      ok: false,
      state: {
        error: "Muitas tentativas em sequência. Aguarde um minuto e tente novamente.",
      },
    };
  }

  try {
    const passwordHash = await hash(parsed.data.password);
    const result = await dbPublic.execute(
      sql`SELECT user_id, user_email, success, error_reason
            FROM consume_onboarding_token(${parsed.data.token}, ${passwordHash}, ${purpose})`,
    );
    const row = result.rows[0] as
      | {
          user_id: string | null;
          user_email: string | null;
          success: boolean;
          error_reason: string | null;
        }
      | undefined;
    if (row?.success !== true || !row.user_id || !row.user_email) {
      console.error(`[${purpose}] consume failed:`, row?.error_reason ?? "no_row");
      return { ok: false, state: { error: invalidLinkMessage } };
    }
    return { ok: true, userId: row.user_id, userEmail: row.user_email };
  } catch (err) {
    console.error(`[${purpose}] consume exception:`, summarizeError(err));
    return {
      ok: false,
      state: {
        error: "Erro ao processar o link. Tente novamente em alguns instantes.",
      },
    };
  }
}
