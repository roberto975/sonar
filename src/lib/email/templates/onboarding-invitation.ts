import { APP_URL } from "../resend";

/**
 * Onboarding-invitation email (HTML + plain-text).
 *
 * Email HTML constraints, not web: inline CSS only (Gmail/Outlook
 * strip <style>), table layout (Outlook's Word engine), 600px max
 * width. No <img> logo (blocked by default in many clients) — the
 * wordmark is text. memberName/companyName come from the DB; they
 * are HTML-escaped anyway (defense in depth — an admin-set name
 * should never be able to inject markup into an email).
 */

export interface OnboardingInvitationParams {
  memberName: string;
  companyName: string;
  /** Raw onboarding token — goes ONLY in this email body, nowhere
   *  else (no logs, no DB column beyond its hash). */
  tokenRaw: string;
}

export function buildOnboardingInvitation(params: OnboardingInvitationParams) {
  const { memberName, companyName, tokenRaw } = params;
  const link = `${APP_URL}/onboarding?token=${encodeURIComponent(tokenRaw)}`;
  const greetingName = firstName(memberName);
  return {
    subject: `${companyName} te convidou para o Sonar`,
    html: buildHtml(escapeHtml(greetingName), escapeHtml(companyName), link),
    text: buildText(greetingName, companyName, link),
  };
}

function buildHtml(
  memberName: string,
  companyName: string,
  link: string,
): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="only light">
  <title>Convite Sonar</title>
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
        <h2 style="margin:0 0 20px 0;font-size:22px;font-weight:600;color:#1f2937;">Olá, ${memberName}.</h2>
        <p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;color:#374151;">
          <strong>${companyName}</strong> te convidou para o Sonar — uma plataforma de avaliação 360 anônima auditável.
        </p>
        <p style="margin:0 0 30px 0;font-size:16px;line-height:1.6;color:#374151;">
          Para acessar o sistema, primeiro defina sua senha clicando no botão abaixo:
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:0 30px 30px 30px;text-align:center;background-color:#ffffff;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center">
          <tr>
            <td style="border-radius:8px;background-color:#3eb1c3;">
              <a href="${link}" target="_blank" style="display:inline-block;padding:16px 36px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">Definir minha senha</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:0 30px 30px 30px;background-color:#ffffff;color:#6b7280;">
        <p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;">
          Este link é válido por <strong>72 horas</strong>. Se você não solicitou este convite, pode ignorar este email com segurança.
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
  memberName: string,
  companyName: string,
  link: string,
): string {
  return `Olá, ${memberName}.

${companyName} te convidou para o Sonar — uma plataforma de avaliação 360 anônima auditável.

Para acessar o sistema, defina sua senha acessando o link abaixo:

${link}

Este link é válido por 72 horas. Se você não solicitou este convite, pode ignorar este email com segurança.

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
