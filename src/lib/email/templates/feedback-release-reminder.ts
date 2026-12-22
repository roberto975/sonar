import { formatDateBRT } from "@/lib/dates";
import { firstName } from "@/lib/format/names";

import { APP_URL } from "../resend";

/**
 * Feedback-release reminder (HTML + plain-text). Board request 21/12/2026,
 * item 3: sent at 08:00 Brasília time on the three days before a cycle's
 * release date (D-3, D-2, D-1) to each FEEDBACK OWNER who still has someone
 * to release (src/lib/cycles/dispatch-feedback-reminders.ts).
 *
 * What it says: the date, how many days are left, and how many people the
 * owner has not released yet. What the date does is stated plainly: on it,
 * each person reads their own report whether or not the conversation
 * happened.
 *
 * Names the cycle, the company, the date and a count. NEVER the evaluatees
 * (decision 22/12/2026) and never anything about respondents. CTA goes to
 * /login. Admin-set strings are HTML-escaped.
 */

export interface FeedbackReleaseReminderParams {
  ownerName: string;
  companyName: string;
  cycleName: string;
  /** People this owner is responsible for and has not released yet. */
  pendingCount: number;
  releaseAt: Date;
  /** Brasília calendar days until the release: 3, 2 or 1. */
  daysLeft: number;
}

export function buildFeedbackReleaseReminder(
  params: FeedbackReleaseReminderParams,
) {
  const { ownerName, companyName, cycleName, daysLeft } = params;
  const link = `${APP_URL}/login`;
  const greetingName = firstName(ownerName);
  const when = daysLeft === 1 ? "amanhã" : `em ${daysLeft} dias`;
  const subject =
    daysLeft === 1
      ? `${companyName}: os relatórios do ciclo ${cycleName} abrem amanhã`
      : `${companyName}: os relatórios do ciclo ${cycleName} abrem em ${daysLeft} dias`;

  const html = composeReminder(params, when, {
    strong: (value) => `<strong>${value}</strong>`,
    escape: escapeHtml,
  });
  const text = composeReminder(params, when, {
    strong: (value) => value,
    escape: (value) => value,
  });

  return {
    subject,
    html: buildHtml(escapeHtml(greetingName), html.lead, html.body, link),
    text: `Olá, ${greetingName}.

${text.lead}

${text.body}

${link}

---
Sonar — Avaliação 360 com anonimato auditável
Serraggio Consultoria e Serviços Ltda
Caxias do Sul, RS — Brasil

Este é um email transacional. Não responda a este endereço.`,
  };
}

/** The two paragraphs, written once for HTML and plain text. */
function composeReminder(
  params: FeedbackReleaseReminderParams,
  when: string,
  format: {
    strong: (value: string) => string;
    escape: (value: string) => string;
  },
): { lead: string; body: string } {
  const { strong, escape } = format;
  const date = strong(formatDateBRT(params.releaseAt));
  const people = strong(
    params.pendingCount === 1 ? "1 pessoa" : `${params.pendingCount} pessoas`,
  );
  const they = params.pendingCount === 1 ? "essa pessoa passa" : "essas pessoas passam";
  const eachPage =
    params.pendingCount === 1
      ? "na página da devolutiva dela"
      : "na página da devolutiva de cada uma";

  return {
    lead: `No ciclo de avaliação 360 ${strong(escape(params.cycleName))} da ${strong(escape(params.companyName))}, você é responsável pela devolutiva de ${people} que ainda não liberou. A data de liberação do ciclo é ${date}, ${when}.`,
    body: `Nessa data, ${they} a ler o próprio relatório (ou o aviso de que não houve relatório), com ou sem a conversa de devolutiva. Se a conversa já aconteceu, você pode liberar antes, ${eachPage}, na área ${strong("Devolutivas")} do Sonar.`,
  };
}

function buildHtml(
  ownerName: string,
  leadHtml: string,
  bodyHtml: string,
  link: string,
): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="only light">
  <title>Devolutivas a liberar</title>
</head>
<body style="margin:0;padding:0;background-color:#f5f5f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center" width="100%" style="max-width:600px;margin:0 auto;">
    <tr>
      <td style="padding:40px 30px 20px 30px;text-align:center;background-color:#ffffff;">
        <h1 style="margin:0;font-size:28px;font-weight:700;letter-spacing:-0.02em;color:#3eb1c3;">Sonar</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:30px 30px 20px 30px;background-color:#ffffff;color:#1f2937;">
        <h2 style="margin:0 0 20px 0;font-size:22px;font-weight:600;color:#1f2937;">Olá, ${ownerName}.</h2>
        <p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;color:#374151;">
          ${leadHtml}
        </p>
        <p style="margin:0 0 30px 0;font-size:15px;line-height:1.6;color:#374151;">
          ${bodyHtml}
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:0 30px 30px 30px;text-align:center;background-color:#ffffff;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center">
          <tr>
            <td style="border-radius:8px;background-color:#3eb1c3;">
              <a href="${link}" target="_blank" style="display:inline-block;padding:16px 36px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">Abrir o Sonar</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:30px;background-color:#f9fafb;border-top:1px solid #e5e7eb;text-align:center;color:#6b7280;">
        <p style="margin:0 0 8px 0;font-size:13px;line-height:1.5;"><strong style="color:#374151;">Sonar</strong> — Avaliação 360 com anonimato auditável</p>
        <p style="margin:0 0 8px 0;font-size:12px;line-height:1.5;color:#9ca3af;">Serraggio Consultoria e Serviços Ltda<br>Caxias do Sul, RS — Brasil</p>
        <p style="margin:12px 0 0 0;font-size:12px;line-height:1.5;color:#9ca3af;">Este é um email transacional. Não responda a este endereço.</p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
