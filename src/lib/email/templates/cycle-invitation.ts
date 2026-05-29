import { APP_URL } from "../resend";

/**
 * Cycle-invitation email (HTML + plain-text).
 *
 * Sent at cycle activation to every distinct evaluator of the cycle —
 * including self-rows when has_self_assessment is on. Recipients are
 * always already onboarded (the wizard filters
 * onboarding_completed=true on Tela 2 and Tela 5), so the CTA goes to
 * /login, not /onboarding.
 *
 * Privacy posture:
 *   - The body says "you have evaluations pending" without naming who
 *     the evaluator must rate. The wizard groups by category to enable
 *     anonymity cascades (§3.5); naming evaluatees here would leak the
 *     evaluator → evaluatee map outside the buffered pipeline.
 *   - The cycle name and response window dates are not sensitive —
 *     they're already known to the recipient as soon as they log in.
 *
 * HTML constraints follow the onboarding template (inline CSS, table
 * layout, 600px max width, no <img>). evaluatorName / companyName /
 * cycleName are HTML-escaped — admin-set strings should never be able
 * to inject markup.
 */

export interface CycleInvitationParams {
  evaluatorName: string;
  companyName: string;
  cycleName: string;
  responseWindowStart: Date;
  responseWindowEnd: Date;
}

export function buildCycleInvitation(params: CycleInvitationParams) {
  const { evaluatorName, companyName, cycleName, responseWindowStart, responseWindowEnd } =
    params;
  const link = `${APP_URL}/login`;
  const greetingName = firstName(evaluatorName);
  const startLabel = formatDate(responseWindowStart);
  const endLabel = formatDate(responseWindowEnd);
  return {
    subject: `${companyName}: novo ciclo de avaliação no Sonar`,
    html: buildHtml(
      escapeHtml(greetingName),
      escapeHtml(companyName),
      escapeHtml(cycleName),
      startLabel,
      endLabel,
      link,
    ),
    text: buildText(
      greetingName,
      companyName,
      cycleName,
      startLabel,
      endLabel,
      link,
    ),
  };
}

function buildHtml(
  evaluatorName: string,
  companyName: string,
  cycleName: string,
  startLabel: string,
  endLabel: string,
  link: string,
): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="only light">
  <title>Novo ciclo no Sonar</title>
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
        <h2 style="margin:0 0 20px 0;font-size:22px;font-weight:600;color:#1f2937;">Olá, ${evaluatorName}.</h2>
        <p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;color:#374151;">
          <strong>${companyName}</strong> acaba de iniciar um novo ciclo de avaliação 360 no Sonar e você tem avaliações para responder.
        </p>
        <p style="margin:0 0 8px 0;font-size:15px;line-height:1.6;color:#374151;">
          <strong>Ciclo:</strong> ${cycleName}
        </p>
        <p style="margin:0 0 30px 0;font-size:15px;line-height:1.6;color:#374151;">
          <strong>Janela de resposta:</strong> ${startLabel} até ${endLabel}
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:0 30px 30px 30px;text-align:center;background-color:#ffffff;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center">
          <tr>
            <td style="border-radius:8px;background-color:#3eb1c3;">
              <a href="${link}" target="_blank" style="display:inline-block;padding:16px 36px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">Acessar minhas avaliações</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:0 30px 30px 30px;background-color:#ffffff;color:#6b7280;">
        <p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;">
          Suas respostas são submetidas em buffer anônimo: o Sonar separa o que você respondeu de quem você é antes de qualquer relatório ser gerado.
        </p>
        <p style="margin:0;font-size:13px;line-height:1.6;color:#9ca3af;">
          Se o botão não funcionar, copie e cole este link no seu navegador:<br>
          <a href="${link}" style="color:#3eb1c3;word-break:break-all;font-size:12px;">${link}</a>
        </p>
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

function buildText(
  evaluatorName: string,
  companyName: string,
  cycleName: string,
  startLabel: string,
  endLabel: string,
  link: string,
): string {
  return `Olá, ${evaluatorName}.

${companyName} acaba de iniciar um novo ciclo de avaliação 360 no Sonar e você tem avaliações para responder.

Ciclo: ${cycleName}
Janela de resposta: ${startLabel} até ${endLabel}

Acesse suas avaliações pelo link abaixo:

${link}

Suas respostas são submetidas em buffer anônimo: o Sonar separa o que você respondeu de quem você é antes de qualquer relatório ser gerado.

---
Sonar — Avaliação 360 com anonimato auditável
Serraggio Consultoria e Serviços Ltda
Caxias do Sul, RS — Brasil

Este é um email transacional. Não responda a este endereço.`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function firstName(fullName: string): string {
  const trimmed = fullName.trim();
  const space = trimmed.indexOf(" ");
  return space === -1 ? trimmed : trimmed.slice(0, space);
}

function formatDate(d: Date): string {
  // pt-BR DD/MM/YYYY. Manual format avoids locale-data assumptions on
  // the Node runtime that ships in Vercel functions.
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}
