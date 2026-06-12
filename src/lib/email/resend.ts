import { Resend } from "resend";

/**
 * Resend client + a single sendEmail() helper.
 *
 * LAZY INIT — deliberate. The client is built on the first send, NOT
 * at module load. CI's build job (.github/workflows/ci.yml) injects
 * only AUTH_SECRET + DATABASE_URL placeholders and explicitly
 * requires server modules to import without throwing; `next build`
 * imports this module transitively (createMember → @/lib/email). A
 * top-level throw on a missing RESEND_API_KEY would break CI/deploy.
 * Instead a missing key degrades to a logged send failure — which is
 * exactly the failure mode the onboarding pipeline already tolerates
 * (the member stays pending; the admin can "Reenviar onboarding").
 */
let resendClient: Resend | null = null;

function getResendClient(): Resend | null {
  if (resendClient) return resendClient;
  const key = process.env.RESEND_API_KEY;
  if (!key) return null;
  resendClient = new Resend(key);
  return resendClient;
}

export const SENDER_EMAIL = "Sonar <nao-responda@usesonar.com.br>";

/**
 * Emails ALWAYS link to production. A member opens the onboarding
 * link hours or days later; a dev/preview URL would 404 by then.
 * Hardcoded on purpose — there is no per-env app URL var, and there
 * should not be one for transactional links.
 */
export const APP_URL = "https://app.usesonar.com.br";

export interface SendEmailParams {
  to: string;
  subject: string;
  html: string;
  /** Plain-text fallback — accessibility + lower spam score. */
  text: string;
  /** Optional Reply-To. Used by internal notifications (e.g. the
   *  landing intent) so replying goes straight to the person who
   *  filled the form instead of the no-reply sender. */
  replyTo?: string;
}

export type SendEmailResult =
  | { success: true; emailId: string }
  | { success: false; error: string };

export async function sendEmail(
  params: SendEmailParams,
): Promise<SendEmailResult> {
  const client = getResendClient();
  if (!client) {
    console.error("[email] RESEND_API_KEY missing — email not sent");
    return { success: false, error: "RESEND_API_KEY missing in environment" };
  }

  try {
    const { data, error } = await client.emails.send({
      from: SENDER_EMAIL,
      to: params.to,
      subject: params.subject,
      html: params.html,
      text: params.text,
      ...(params.replyTo ? { replyTo: params.replyTo } : {}),
    });

    if (error) {
      console.error("[email] Resend API error:", error);
      return { success: false, error: error.message ?? "Resend API error" };
    }

    return { success: true, emailId: data?.id ?? "unknown" };
  } catch (err) {
    console.error("[email] sendEmail exception:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : "Unknown email error",
    };
  }
}
