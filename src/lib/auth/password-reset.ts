import { sql } from "drizzle-orm";

import { dbPublic } from "@/db";
import {
  authLog,
  redactEmail,
  type PasswordResetOutcome,
} from "@/lib/auth/events";
import { findUserForLogin } from "@/lib/auth/find-user-for-login";
import { generateOnboardingToken } from "@/lib/auth/hash";
import type { TokenPurpose } from "@/lib/auth/password-token";
import {
  type ResetRecipient,
  resetRecipient,
} from "@/lib/auth/reset-recipient";
import {
  buildPasswordChangedNotice,
  buildPasswordResetLink,
  sendEmail,
} from "@/lib/email";
import { summarizeError } from "@/lib/error-summary";
import { checkAccountRateLimit } from "@/lib/security/rate-limit";

/**
 * Sonar — "Esqueci minha senha" request (board request 07/12/2026, M0044;
 * docs/ANONYMITY.md §3.8.1).
 *
 * The browser always gets the same answer, whether the account exists or
 * not. This function runs AFTER that answer (`after()` in the server
 * action), so neither the lookup, the token minting nor the e-mail send
 * shows up in the response time.
 *
 * Who gets what:
 *   - active, onboarded user of an active company, not super_admin → a 1h
 *     reset link (create_onboarding_token, purpose 'password_reset');
 *   - user who never set a password (pending onboarding) → a fresh 72h
 *     onboarding link instead (the reset token answers not_onboarded);
 *   - anyone else (no account, inactive, suspended company, super_admin,
 *     whose password is reset only via SQL) → nothing.
 *
 * No new SECURITY DEFINER: the lookup is find_user_for_login (M0007) and
 * the tokens come from the existing create_onboarding_token with a purpose.
 * The raw token exists only here and in the e-mail body.
 */

const RESET_TOKEN_TTL_HOURS = 1;
const FIRST_ACCESS_TOKEN_TTL_HOURS = 72;

/** Entry point for `after()`: never throws, always leaves one audit line. */
export async function processPasswordResetRequest(email: string): Promise<void> {
  let outcome: PasswordResetOutcome;
  try {
    const rate = await checkAccountRateLimit("password_reset", email);
    outcome = rate.ok ? await sendResetOrFirstAccessLink(email) : "throttled";
  } catch (err) {
    console.error("[password-reset] request failed:", summarizeError(err));
    outcome = "failed";
  }
  authLog.event("password_reset_requested", {
    emailRedacted: redactEmail(email),
    outcome,
  });
}

/**
 * "Sua senha foi alterada" (for `after()` once a reset succeeds): the
 * inbox owner learns about a change they did not make. Never throws.
 */
export async function sendPasswordChangedNotice(
  email: string,
  changedAt: Date,
): Promise<void> {
  try {
    const mail = buildPasswordChangedNotice({ changedAt });
    const sent = await sendEmail({
      to: email,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    });
    if (!sent.success) console.error("[password-reset] changed notice not sent");
  } catch (err) {
    console.error("[password-reset] changed notice failed:", summarizeError(err));
  }
}

async function sendResetOrFirstAccessLink(
  email: string,
): Promise<PasswordResetOutcome> {
  const recipient = resetRecipient(await findUserForLogin(email));
  if (!recipient) return "not_eligible";

  const resetToken = generateOnboardingToken();
  const reset = await mintToken(
    recipient.userId,
    resetToken,
    RESET_TOKEN_TTL_HOURS,
    "password_reset",
  );
  if (reset.success) {
    const sent = await sendLink(email, recipient, resetToken, "reset");
    return sent ? "reset_link" : "failed";
  }
  if (reset.errorReason !== "not_onboarded") return "failed";

  const firstAccessToken = generateOnboardingToken();
  const firstAccess = await mintToken(
    recipient.userId,
    firstAccessToken,
    FIRST_ACCESS_TOKEN_TTL_HOURS,
    "onboarding",
  );
  if (!firstAccess.success) return "failed";
  const sent = await sendLink(email, recipient, firstAccessToken, "first_access");
  return sent ? "first_access_link" : "failed";
}

async function mintToken(
  userId: string,
  tokenRaw: string,
  ttlHours: number,
  purpose: TokenPurpose,
): Promise<{ success: boolean; errorReason: string | null }> {
  const result = await dbPublic.execute(
    sql`SELECT success, error_reason
          FROM create_onboarding_token(${userId}::uuid, ${tokenRaw}::text, ${ttlHours}::int, ${purpose}::text)`,
  );
  const row = result.rows[0] as
    | { success: boolean; error_reason: string | null }
    | undefined;
  return {
    success: row?.success === true,
    errorReason: row?.error_reason ?? null,
  };
}

async function sendLink(
  email: string,
  recipient: ResetRecipient,
  tokenRaw: string,
  kind: "reset" | "first_access",
): Promise<boolean> {
  const mail = buildPasswordResetLink({
    recipientName: recipient.name,
    tokenRaw,
    kind,
  });
  const sent = await sendEmail({
    to: email,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
  });
  return sent.success;
}
