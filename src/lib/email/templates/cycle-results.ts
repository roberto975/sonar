import { firstName } from "@/lib/format/names";

import { APP_URL } from "../resend";

/**
 * Cycle-results email (HTML + plain-text) — sent to each EVALUATEE when
 * their cycle closes (PRODUCT.md §3.10; decision 2026-06-12).
 *
 * Two variants on `hasReport`, decided by the §3.5 anonymity quorum
 * (≥2 non-self respondents — getReportStatus/cycle_report_meta):
 *
 *   - true  → "seus resultados estão disponíveis no dashboard".
 *   - false → the honest one: the cycle closed but this evaluatee did not
 *     reach the quorum, so NO report was generated — by design, protecting
 *     respondent anonymity. Same framing the report screen uses; the email
 *     must never feel like an error or blame anyone.
 *
 * Privacy posture mirrors the other templates: the email names the cycle
 * and the company, NEVER who responded, how many responded (counts could
 * be cross-referenced socially) or any content. CTA goes to /login
 * (PRODUCT §3.10 — no token links outside onboarding).
 *
 * evaluateeName / companyName / cycleName are HTML-escaped — admin-set
 * strings must never inject markup.
 */

export interface CycleResultsParams {
  evaluateeName: string;
  companyName: string;
  cycleName: string;
  /** §3.5 quorum met → report exists. */
  hasReport: boolean;
}

export function buildCycleResults(params: CycleResultsParams) {
  const { evaluateeName, companyName, cycleName, hasReport } = params;
  const link = `${APP_URL}/login`;
  const greetingName = firstName(evaluateeName);

  const subject = hasReport
    ? `${companyName}: seus resultados do ciclo ${cycleName} estão disponíveis`
    : `${companyName}: o ciclo ${cycleName} foi encerrado`;

  const lead = hasReport
    ? `O ciclo de avaliação 360 <strong>${escapeHtml(cycleName)}</strong> da <strong>${escapeHtml(companyName)}</strong> foi encerrado — e o seu relatório já está disponível no Sonar.`
    : `O ciclo de avaliação 360 <strong>${escapeHtml(cycleName)}</strong> da <strong>${escapeHtml(companyName)}</strong> foi encerrado.`;

  // Deliberately does NOT enumerate report features (self-assessment
  // contrast, evaluator comments): a cycle without self-assessment — or
  // one where nobody commented — would get an email promising things its
  // report doesn't have (smoke-test finding 2026-06-12). Section scores
  // and the PDF exist in every report.
  const body = hasReport
    ? `Acesse seu dashboard para ver as suas notas por seção — sempre agregadas de forma anônima. Você também pode baixar o relatório em PDF.`
    : `Desta vez não foi possível gerar o seu relatório: o número de avaliadores que responderam ficou abaixo do mínimo que o Sonar exige para preservar o anonimato de quem avalia. Essa é uma proteção deliberada — preferimos não entregar resultados a arriscar identificar respondentes. Fale com quem organizou o ciclo para que a próxima rodada conte com mais avaliadores.`;

  const cta = hasReport ? "Ver meu relatório" : "Acessar o Sonar";

  return {
    subject,
    html: buildHtml(escapeHtml(greetingName), lead, body, cta, link, hasReport),
    text: buildText(greetingName, companyName, cycleName, link, hasReport),
  };
}

function buildHtml(
  evaluateeName: string,
  leadHtml: string,
  bodyText: string,
  ctaLabel: string,
  link: string,
  hasReport: boolean,
): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="only light">
  <title>${hasReport ? "Seus resultados estão disponíveis" : "Ciclo encerrado"}</title>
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
          ${bodyText}
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:0 30px 30px 30px;text-align:center;background-color:#ffffff;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center">
          <tr>
            <td style="border-radius:8px;background-color:#3eb1c3;">
              <a href="${link}" target="_blank" style="display:inline-block;padding:16px 36px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${ctaLabel}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:0 30px 30px 30px;background-color:#ffffff;color:#6b7280;">
        <p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;">
          Os resultados do Sonar são sempre agregados: ninguém — nem você, nem a empresa — consegue ver quem deu qual nota ou escreveu qual comentário.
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
  evaluateeName: string,
  companyName: string,
  cycleName: string,
  link: string,
  hasReport: boolean,
): string {
  const middle = hasReport
    ? `O ciclo de avaliação 360 "${cycleName}" da ${companyName} foi encerrado — e o seu relatório já está disponível no Sonar.

Acesse seu dashboard para ver as suas notas por seção — sempre agregadas de forma anônima. Você também pode baixar o relatório em PDF.`
    : `O ciclo de avaliação 360 "${cycleName}" da ${companyName} foi encerrado.

Desta vez não foi possível gerar o seu relatório: o número de avaliadores que responderam ficou abaixo do mínimo que o Sonar exige para preservar o anonimato de quem avalia. Essa é uma proteção deliberada — preferimos não entregar resultados a arriscar identificar respondentes. Fale com quem organizou o ciclo para que a próxima rodada conte com mais avaliadores.`;

  return `Olá, ${evaluateeName}.

${middle}

${link}

Os resultados do Sonar são sempre agregados: ninguém — nem você, nem a empresa — consegue ver quem deu qual nota ou escreveu qual comentário.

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
