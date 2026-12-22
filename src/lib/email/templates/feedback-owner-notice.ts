import { formatDateBRT } from "@/lib/dates";
import { firstName } from "@/lib/format/names";

import { APP_URL } from "../resend";

/**
 * Feedback-owner notice (HTML + plain-text) — sent at the close of a cycle
 * to each FEEDBACK OWNER (M0042, board item 1b): what is waiting for them
 * in "Devolutivas", the date the people they own read their own report
 * (M0041), and that they may release each one earlier, after the feedback
 * conversation (M0047).
 *
 * It tells apart the people who have a report from the ones who do not
 * (no quorum): until 22/12/2026 it said "the reports are in Sonar" for
 * everyone, and an owner of someone without a report found only a notice.
 *
 * Names the cycle, the company, how many people the owner is responsible
 * for, how many of them have a report, and the date. Never anything about
 * respondents: "no report" is the same fact the owner already sees as
 * "Quórum insuficiente" in the list. CTA goes to /login. Admin-set strings
 * are HTML-escaped.
 */

export interface FeedbackOwnerNoticeParams {
  ownerName: string;
  companyName: string;
  cycleName: string;
  /** Everyone this owner gives feedback to in the cycle. */
  evaluateeCount: number;
  /** How many of them have a report (the quorum verdict, M0045). */
  withReportCount: number;
  releaseAt: Date;
}

export function buildFeedbackOwnerNotice(params: FeedbackOwnerNoticeParams) {
  const { ownerName, companyName, cycleName } = params;
  const link = `${APP_URL}/login`;
  const greetingName = firstName(ownerName);
  const hasAnyReport = params.withReportCount > 0;

  const subject = hasAnyReport
    ? `${companyName}: relatórios para a sua devolutiva do ciclo ${cycleName}`
    : `${companyName}: o ciclo ${cycleName} foi encerrado`;
  const html = composeNotice(params, {
    strong: (value) => `<strong>${value}</strong>`,
    escape: escapeHtml,
  });
  const text = composeNotice(params, {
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

/**
 * The two paragraphs, written once for HTML and plain text. Three cases:
 * everyone has a report, some do, nobody does.
 */
function composeNotice(
  params: FeedbackOwnerNoticeParams,
  format: {
    strong: (value: string) => string;
    escape: (value: string) => string;
  },
): { lead: string; body: string } {
  const { strong, escape } = format;
  const total = params.evaluateeCount;
  const withReport = Math.min(params.withReportCount, total);
  const without = total - withReport;
  const date = strong(formatDateBRT(params.releaseAt));
  const people = strong(total === 1 ? "1 pessoa" : `${total} pessoas`);
  const opening = `O ciclo de avaliação 360 ${strong(escape(params.cycleName))} da ${strong(escape(params.companyName))} foi encerrado. Você é responsável pela devolutiva de ${people}`;
  const area = strong("Devolutivas");

  if (withReport === 0) {
    const whose = total === 1 ? "o relatório dela" : "o relatório de nenhuma delas";
    const each = total === 1 ? "A pessoa" : "Cada pessoa";
    return {
      lead: `${opening}, mas não houve respondentes suficientes para gerar ${whose} sem expor quem respondeu. Os detalhes estão no Sonar, na área ${area}.`,
      body: `${each} só fica sabendo disso em ${date}. Você pode conversar antes e liberar o aviso na página da devolutiva.`,
    };
  }

  const release = `Cada pessoa lê o próprio relatório em ${date}. Até lá, leia os relatórios e prepare a conversa. Depois de cada devolutiva, você pode liberar o relatório daquela pessoa antes da data, na página da devolutiva.`;
  if (without === 0) {
    return {
      lead: `${opening}, e os relatórios já estão no Sonar, na área ${area}.`,
      body: release,
    };
  }

  const withText = strong(withReport === 1 ? "1 delas" : `${withReport} delas`);
  const withoutText =
    without === 1 ? `para ${strong("a outra")}` : `para as outras ${strong(String(without))}`;
  return {
    lead: `${opening}. Há relatório para ${withText}; ${withoutText}, não houve respondentes suficientes para gerar um relatório sem expor quem respondeu. Está tudo no Sonar, na área ${area}.`,
    body: `${release} Quem ficou sem relatório também só fica sabendo na mesma data, a menos que você libere o aviso antes.`,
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
  <title>Relatórios para a sua devolutiva</title>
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
