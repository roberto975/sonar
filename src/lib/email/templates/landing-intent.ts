/**
 * Landing-intent notification (HTML + plain-text) — INTERNAL e-mail,
 * sent to Roberto when someone fills the landing page contact form
 * (src/app/landing/ContactForm.tsx → submitLandingIntent).
 *
 * Not a member-facing transactional template: the recipient is the
 * operator, the content is whatever the visitor typed. Strings are
 * still HTML-escaped (the form is public — markup injection into the
 * operator's mailbox is exactly the kind of thing escaping is for),
 * and the layout mirrors the other templates so the inbox stays
 * coherent. Reply-To is set to the visitor by the caller, so
 * answering the notification answers the lead.
 */

export interface LandingIntentParams {
  companyName: string;
  employeeCount: number;
  responsibleName: string;
  responsibleEmail: string;
}

export function buildLandingIntent(params: LandingIntentParams) {
  const { companyName, employeeCount, responsibleName, responsibleEmail } =
    params;

  const subject = `Sonar — intenção de contato: ${companyName} (${employeeCount} funcionário${employeeCount === 1 ? "" : "s"})`;

  const lead = `Recebemos uma intenção de contato da empresa <strong>${escapeHtml(companyName)}</strong>. São <strong>${employeeCount}</strong> funcionário${employeeCount === 1 ? "" : "s"}.`;

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="only light">
  <title>Intenção de contato</title>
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
        <h2 style="margin:0 0 20px 0;font-size:22px;font-weight:600;color:#1f2937;">Nova intenção pela landing page</h2>
        <p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;color:#374151;">
          ${lead}
        </p>
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="margin:0 0 16px 0;border:1px solid #e5e7eb;border-radius:8px;">
          <tr>
            <td style="padding:12px 16px;font-size:14px;line-height:1.6;color:#374151;">
              <strong>Empresa:</strong> ${escapeHtml(companyName)}<br>
              <strong>Funcionários:</strong> ${employeeCount}<br>
              <strong>Responsável:</strong> ${escapeHtml(responsibleName)}<br>
              <strong>E-mail:</strong> <a href="mailto:${escapeHtml(responsibleEmail)}" style="color:#3eb1c3;">${escapeHtml(responsibleEmail)}</a>
            </td>
          </tr>
        </table>
        <p style="margin:0;font-size:14px;line-height:1.6;color:#6b7280;">
          Responder este e-mail responde direto pro contato (Reply-To).
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:30px;background-color:#f9fafb;border-top:1px solid #e5e7eb;text-align:center;color:#6b7280;">
        <p style="margin:0;font-size:13px;line-height:1.5;"><strong style="color:#374151;">Sonar</strong> — notificação interna da landing page</p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `Nova intenção pela landing page

Recebemos uma intenção de contato da empresa ${companyName}. São ${employeeCount} funcionário${employeeCount === 1 ? "" : "s"}.

Empresa: ${companyName}
Funcionários: ${employeeCount}
Responsável: ${responsibleName}
E-mail: ${responsibleEmail}

Responder este e-mail responde direto pro contato (Reply-To).`;

  return { subject, html, text };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
