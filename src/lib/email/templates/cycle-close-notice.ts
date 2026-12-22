import { formatDateBRT } from "@/lib/dates";
import { firstName } from "@/lib/format/names";

import { APP_URL } from "../resend";

/**
 * Cycle close notice (HTML + plain-text) — sent to each EVALUATEE when a
 * cycle with a future report release date closes (M0041, board item 1a).
 *
 * Between the close and the release, the company prepares the feedback
 * conversation; the evaluatee learns the date now and gets the results
 * e-mail (cycle-results.ts) on that day, or earlier if their feedback owner
 * releases them after the conversation (M0047). The wording is neutral on
 * purpose:
 * "o resultado da sua avaliação", not "seu relatório", because whether a
 * report exists (the §3.5 quorum) is only told on the release day, by the
 * results e-mail.
 *
 * Privacy posture mirrors the other templates: cycle and company names and
 * the date only, never who or how many responded. CTA goes to /login.
 * Admin-set strings are HTML-escaped.
 */

export interface CycleCloseNoticeParams {
  evaluateeName: string;
  companyName: string;
  cycleName: string;
  releaseAt: Date;
}

export function buildCycleCloseNotice(params: CycleCloseNoticeParams) {
  const { evaluateeName, companyName, cycleName, releaseAt } = params;
  const link = `${APP_URL}/login`;
  const greetingName = firstName(evaluateeName);
  const releaseDate = formatDateBRT(releaseAt);

  const subject = `${companyName}: o ciclo ${cycleName} foi encerrado`;
  const leadHtml = `O ciclo de avaliação 360 <strong>${escapeHtml(cycleName)}</strong> da <strong>${escapeHtml(companyName)}</strong> foi encerrado. Obrigado por participar.`;
  const bodyHtml = `O resultado da sua avaliação fica disponível no Sonar em <strong>${releaseDate}</strong>, ou antes, se quem conduz a sua devolutiva liberar depois da conversa. Até lá, a empresa prepara a devolutiva com base no relatório. Você recebe outro e-mail quando ele for liberado.`;

  return {
    subject,
    html: buildHtml(escapeHtml(greetingName), leadHtml, bodyHtml, link),
    text: `Olá, ${greetingName}.

O ciclo de avaliação 360 "${cycleName}" da ${companyName} foi encerrado. Obrigado por participar.

O resultado da sua avaliação fica disponível no Sonar em ${releaseDate}, ou antes, se quem conduz a sua devolutiva liberar depois da conversa. Até lá, a empresa prepara a devolutiva com base no relatório. Você recebe outro e-mail quando ele for liberado.

${link}

---
Sonar — Avaliação 360 com anonimato auditável
Serraggio Consultoria e Serviços Ltda
Caxias do Sul, RS — Brasil

Este é um email transacional. Não responda a este endereço.`,
  };
}

function buildHtml(
  evaluateeName: string,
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
  <title>Ciclo encerrado</title>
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
        <h2 style="margin:0 0 20px 0;font-size:22px;font-weight:600;color:#1f2937;">Olá, ${evaluateeName}.</h2>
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
              <a href="${link}" target="_blank" style="display:inline-block;padding:16px 36px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">Acessar o Sonar</a>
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
