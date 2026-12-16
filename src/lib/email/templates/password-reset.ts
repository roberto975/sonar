import { formatDateTimeBRT } from "@/lib/dates";
import { firstName } from "@/lib/format/names";

import { APP_URL } from "../resend";

/**
 * "Esqueci minha senha" e-mails (board request 07/12/2026, M0044).
 *
 *   - buildPasswordResetLink: the answer to a request. `reset` carries a
 *     1h link to /redefinir-senha; `first_access` goes to a user who never
 *     set a password and carries a fresh 72h onboarding link instead.
 *   - buildPasswordChangedNotice: sent after a reset succeeds, so the owner
 *     of the inbox learns about a change they did not make.
 *
 * The raw token goes ONLY in the link of the e-mail body (no logs, no DB
 * column beyond its hash). HTML constraints follow the onboarding
 * template: inline CSS, table layout, 600px, no <img>; names escaped.
 */

export interface PasswordResetLinkParams {
  recipientName: string;
  tokenRaw: string;
  kind: "reset" | "first_access";
}

export function buildPasswordResetLink(params: PasswordResetLinkParams) {
  const greeting = firstName(params.recipientName);
  const token = encodeURIComponent(params.tokenRaw);
  const isReset = params.kind === "reset";
  const link = isReset
    ? `${APP_URL}/redefinir-senha?token=${token}`
    : `${APP_URL}/onboarding?token=${token}`;
  const paragraphs = isReset
    ? [
        "Recebemos um pedido para redefinir a sua senha do Sonar.",
        "O link abaixo vale por 1 hora e pode ser usado uma vez. Um pedido novo cancela este link.",
      ]
    : [
        "Recebemos um pedido para redefinir a sua senha do Sonar, mas você ainda não criou uma senha.",
        "Use o link abaixo para criar a sua senha. Ele vale por 72 horas e substitui convites anteriores.",
      ];
  const ignore =
    "Se você não fez esse pedido, ignore este e-mail: a sua senha continua a mesma.";
  const button = isReset ? "Redefinir senha" : "Criar minha senha";

  return {
    subject: isReset
      ? "Sonar: redefinição de senha"
      : "Sonar: crie a sua senha",
    html: shell(
      isReset ? "Redefinição de senha" : "Crie a sua senha",
      `<h2 style="margin:0 0 20px 0;font-size:22px;font-weight:600;color:#1f2937;">Olá, ${escapeHtml(greeting)}.</h2>
        ${paragraphs.map(paragraph).join("\n        ")}
        ${ctaButton(link, button)}
        ${paragraph(ignore)}
        <p style="margin:0;font-size:13px;line-height:1.6;color:#9ca3af;">
          Se o botão não funcionar, copie e cole este link no seu navegador:<br>
          <a href="${link}" style="color:#3eb1c3;word-break:break-all;font-size:12px;">${link}</a>
        </p>`,
    ),
    text: `Olá, ${greeting}.

${paragraphs.join("\n\n")}

${link}

${ignore}
${TEXT_FOOTER}`,
  };
}

export function buildPasswordChangedNotice(params: { changedAt: Date }) {
  const when = formatDateTimeBRT(params.changedAt);
  const lines = [
    `A sua senha do Sonar foi alterada em ${when} (horário de Brasília).`,
    "Se foi você, não precisa fazer nada.",
    "Se não foi você, peça um novo link em “Esqueci minha senha” na tela de login e avise o administrador da sua empresa.",
  ];
  return {
    subject: "Sonar: sua senha foi alterada",
    html: shell(
      "Senha alterada",
      `${lines.map(paragraph).join("\n        ")}
        ${ctaButton(`${APP_URL}/login`, "Ir para o login")}`,
    ),
    text: `${lines.join("\n\n")}

${APP_URL}/login
${TEXT_FOOTER}`,
  };
}

const TEXT_FOOTER = `
---
Sonar — Avaliação 360 com anonimato auditável
Serraggio Consultoria e Serviços Ltda
Caxias do Sul, RS — Brasil

Este é um email transacional. Não responda a este endereço.`;

function paragraph(text: string): string {
  return `<p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;color:#374151;">${escapeHtml(text)}</p>`;
}

function ctaButton(link: string, label: string): string {
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center" style="margin:8px auto 24px auto;">
          <tr>
            <td style="border-radius:8px;background-color:#3eb1c3;">
              <a href="${link}" target="_blank" style="display:inline-block;padding:16px 36px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${label}</a>
            </td>
          </tr>
        </table>`;
}

function shell(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="only light">
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background-color:#f5f5f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center" width="100%" style="max-width:600px;margin:0 auto;">
    <tr>
      <td style="padding:40px 30px 20px 30px;text-align:center;background-color:#ffffff;">
        <h1 style="margin:0;font-size:28px;font-weight:700;letter-spacing:-0.02em;color:#3eb1c3;">Sonar</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:30px;background-color:#ffffff;color:#1f2937;">
        ${body}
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
