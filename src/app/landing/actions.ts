"use server";

import { buildLandingIntent } from "@/lib/email/templates/landing-intent";
import { sendEmail } from "@/lib/email/resend";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

import { LandingIntentSchema } from "./schema";

/**
 * Landing contact form → internal notification e-mail.
 *
 * PUBLIC endpoint (the landing is pre-auth), so the defenses stack:
 *   - honeypot field ("website", visually hidden): bots that fill
 *     every input get a fake success and nothing is sent;
 *   - Zod bounds on every field;
 *   - rate limit per IP + per IP+e-mail (same Upstash limiters as
 *     login/onboarding; fail-open by design — a Redis outage must
 *     not kill the lead form).
 *
 * The notification goes to the operator inbox (LANDING_INTENT_RECIPIENT
 * — env, not hardcoded: the repo is public and a literal address would
 * be spam-harvested; forks plug their own) with Reply-To set to the
 * visitor, so answering the e-mail answers the lead. Logging is
 * count-only — the lead's name/e-mail live in the e-mail, not in
 * the application logs.
 */

export interface LandingIntentState {
  ok?: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
}

export async function submitLandingIntent(
  _prev: LandingIntentState,
  formData: FormData,
): Promise<LandingIntentState> {
  // Honeypot: humans never see the field (aria-hidden, sr-only-style
  // offscreen). Pretend success so the bot has nothing to learn.
  const honeypot = formData.get("website");
  if (typeof honeypot === "string" && honeypot.length > 0) {
    return { ok: true };
  }

  const parsed = LandingIntentSchema.safeParse({
    companyName: formData.get("companyName"),
    employeeCount: formData.get("employeeCount"),
    responsibleName: formData.get("responsibleName"),
    responsibleEmail: formData.get("responsibleEmail"),
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      fieldErrors[key] ??= issue.message;
    }
    return { error: "Verifique os campos.", fieldErrors };
  }

  const clientIp = await getClientIp();
  const rate = await checkRateLimit(
    "landing",
    clientIp,
    parsed.data.responsibleEmail.toLowerCase(),
  );
  if (!rate.ok) {
    return {
      error:
        "Muitas tentativas em sequência. Aguarde um minuto e tente novamente.",
    };
  }

  const recipient = process.env.LANDING_INTENT_RECIPIENT;
  if (!recipient) {
    // Misconfiguration, not a visitor problem — but swallowing it
    // would silently lose the lead, so surface the generic error.
    console.error("[landing] LANDING_INTENT_RECIPIENT not set — intent lost");
    return {
      error:
        "Não conseguimos registrar agora. Tente novamente em alguns instantes.",
    };
  }

  const { subject, html, text } = buildLandingIntent(parsed.data);
  const result = await sendEmail({
    to: recipient,
    replyTo: parsed.data.responsibleEmail,
    subject,
    html,
    text,
  });

  if (!result.success) {
    console.error("[landing] intent e-mail failed:", result.error);
    return {
      error:
        "Não conseguimos registrar agora. Tente novamente em alguns instantes.",
    };
  }

  console.log("[landing] intent received", {
    employeeCount: parsed.data.employeeCount,
  });
  return { ok: true };
}
