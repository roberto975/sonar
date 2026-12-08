import { formatDateBRT } from "@/lib/dates";
import { firstName } from "@/lib/format/names";

import { APP_URL } from "../resend";

/**
 * Cycle-invitation email (HTML + plain-text).
 *
 * Sent at cycle activation to every distinct evaluator of the cycle —
 * including self-rows when has_self_assessment is on. The CTA goes to
 * /login, not /onboarding. Recipients may still be pending onboarding
 * (the wizard deliberately lets them participate — they show a
 * "Pendente" badge); they finish through the onboarding email sent at
 * registration, which the admin can resend.
 *
 * Pre-cycle communication (board request 07/12/2026, item 8b): the email
 * carries the cycle's purpose (the wizard's "Propósito"), the evaluated
 * period, the recipient's own scope (how many evaluations, whether one is
 * the self-assessment, how many are identified because they are the
 * feedback owner) and short comment tips.
 *
 * Privacy posture:
 *   - The body never names who the evaluator must rate. Naming evaluatees
 *     here would leak the evaluator → evaluatee map outside the app. The
 *     counts are the recipient's own and reveal nothing about others.
 *   - The cycle name, purpose and dates are not sensitive — the recipient
 *     sees them as soon as they log in.
 *
 * HTML constraints follow the onboarding template (inline CSS, table
 * layout, 600px max width, no <img>). Admin-set strings (names, purpose)
 * are HTML-escaped.
 */

export interface CycleInvitationParams {
  evaluatorName: string;
  companyName: string;
  cycleName: string;
  /** The wizard's "Propósito do ciclo" (cycles.description); null = none. */
  purpose: string | null;
  evaluationPeriodStart: Date;
  evaluationPeriodEnd: Date;
  responseWindowEnd: Date;
  /** This recipient's evaluations in the cycle. */
  evaluationCount: number;
  includesSelf: boolean;
  /** How many of them are identified: this recipient is the feedback owner. */
  feedbackOwnerCount: number;
}

const COMMENT_TIPS =
  "Nos comentários, descreva o comportamento que você observou, o efeito dele e uma sugestão. Fale de padrões, não de episódios com data: isso deixa o comentário mais útil e protege o seu anonimato.";

export function buildCycleInvitation(params: CycleInvitationParams) {
  const link = `${APP_URL}/login`;
  const period = `${formatDateBRT(params.evaluationPeriodStart)} a ${formatDateBRT(params.evaluationPeriodEnd)}`;
  const deadline = formatDateBRT(params.responseWindowEnd);
  const scope = scopeSentences(params);
  const greetingName = firstName(params.evaluatorName);

  const html = buildHtml({
    greetingName: escapeHtml(greetingName),
    companyName: escapeHtml(params.companyName),
    cycleName: escapeHtml(params.cycleName),
    purposeHtml: params.purpose
      ? escapeHtml(params.purpose).replace(/\n/g, "<br>")
      : null,
    period,
    deadline,
    scope,
    link,
  });

  const text = `Olá, ${greetingName}.

${params.companyName} acaba de iniciar um novo ciclo de avaliação 360 no Sonar e você tem avaliações para responder.

Ciclo: ${params.cycleName}
${params.purpose ? `Propósito: ${params.purpose}\n` : ""}Período avaliado: ${period}
Prazo para responder: até ${deadline}

${scope.join(" ")}

${COMMENT_TIPS}

Acesse suas avaliações pelo link abaixo:

${link}

Suas respostas anônimas são separadas de quem você é antes de qualquer relatório ser gerado.

---
Sonar — Avaliação 360 com anonimato auditável
Serraggio Consultoria e Serviços Ltda
Caxias do Sul, RS — Brasil

Este é um email transacional. Não responda a este endereço.`;

  return {
    subject: `${params.companyName}: novo ciclo de avaliação no Sonar`,
    html,
    text,
  };
}

/** The recipient's scope, in plain sentences. Exported for tests. */
export function scopeSentences(params: {
  evaluationCount: number;
  includesSelf: boolean;
  feedbackOwnerCount: number;
}): string[] {
  const { evaluationCount, includesSelf, feedbackOwnerCount } = params;
  const sentences = [
    evaluationCount === 1
      ? "Você tem 1 avaliação para responder."
      : `Você tem ${evaluationCount} avaliações para responder.`,
  ];
  if (includesSelf) sentences.push("Uma delas é a sua autoavaliação.");
  if (feedbackOwnerCount > 0) {
    sentences.push(
      feedbackOwnerCount === 1
        ? "Em 1 delas você é o responsável pelo feedback da pessoa avaliada: essa avaliação é identificada."
        : `Em ${feedbackOwnerCount} delas você é o responsável pelo feedback da pessoa avaliada: essas avaliações são identificadas.`,
    );
  }
  const anonymous = evaluationCount - (includesSelf ? 1 : 0) - feedbackOwnerCount;
  if (anonymous > 0 && (includesSelf || feedbackOwnerCount > 0)) {
    sentences.push(
      anonymous === 1 ? "A outra é anônima." : "As demais são anônimas.",
    );
  }
  return sentences;
}

function buildHtml(input: {
  greetingName: string;
  companyName: string;
  cycleName: string;
  purposeHtml: string | null;
  period: string;
  deadline: string;
  scope: string[];
  link: string;
}): string {
  const line = (label: string, value: string, bottom = 8) =>
    `<p style="margin:0 0 ${bottom}px 0;font-size:15px;line-height:1.6;color:#374151;"><strong>${label}:</strong> ${value}</p>`;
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
        <h2 style="margin:0 0 20px 0;font-size:22px;font-weight:600;color:#1f2937;">Olá, ${input.greetingName}.</h2>
        <p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;color:#374151;">
          <strong>${input.companyName}</strong> acaba de iniciar um novo ciclo de avaliação 360 no Sonar e você tem avaliações para responder.
        </p>
        ${line("Ciclo", input.cycleName)}
        ${input.purposeHtml ? line("Propósito", input.purposeHtml) : ""}
        ${line("Período avaliado", input.period)}
        ${line("Prazo para responder", `até ${input.deadline}`, 20)}
        <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#374151;">
          ${input.scope.join(" ")}
        </p>
        <p style="margin:0 0 24px 0;padding:12px 16px;font-size:14px;line-height:1.6;color:#374151;background-color:#f0f9fa;border-radius:8px;">
          ${COMMENT_TIPS}
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:0 30px 30px 30px;text-align:center;background-color:#ffffff;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center">
          <tr>
            <td style="border-radius:8px;background-color:#3eb1c3;">
              <a href="${input.link}" target="_blank" style="display:inline-block;padding:16px 36px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">Acessar minhas avaliações</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:0 30px 30px 30px;background-color:#ffffff;color:#6b7280;">
        <p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;">
          Suas respostas anônimas são separadas de quem você é antes de qualquer relatório ser gerado.
        </p>
        <p style="margin:0;font-size:13px;line-height:1.6;color:#9ca3af;">
          Se o botão não funcionar, copie e cole este link no seu navegador:<br>
          <a href="${input.link}" style="color:#3eb1c3;word-break:break-all;font-size:12px;">${input.link}</a>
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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
