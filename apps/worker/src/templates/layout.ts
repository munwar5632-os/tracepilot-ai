export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface EmailLayoutParams {
  title: string;
  preheader: string;
  greeting: string;
  bodyParagraphs: string[];
  ctaLabel?: string;
  ctaUrl?: string;
  expiryNote?: string;
  securityNote: string;
}

export function renderEmailHtml(params: EmailLayoutParams): string {
  const safeTitle = escapeHtml(params.title);
  const safePreheader = escapeHtml(params.preheader);
  const safeGreeting = escapeHtml(params.greeting);
  const safeSecurity = escapeHtml(params.securityNote);
  const safeExpiry = params.expiryNote ? escapeHtml(params.expiryNote) : null;

  const paragraphsHtml = params.bodyParagraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#cbd5e1;">${escapeHtml(p)}</p>`,
    )
    .join('\n');

  const ctaHtml =
    params.ctaLabel && params.ctaUrl
      ? `
      <div style="margin:24px 0;">
        <a href="${escapeHtml(params.ctaUrl)}"
           style="display:inline-block;padding:12px 24px;background-color:#34d399;color:#052e1e;font-weight:600;font-size:14px;text-decoration:none;border-radius:6px;">
          ${escapeHtml(params.ctaLabel)}
        </a>
      </div>
      <p style="margin:0 0 16px;font-size:12px;line-height:1.5;color:#94a3b8;word-break:break-all;">
        If the button does not work, copy and paste this link into your browser:<br />
        <a href="${escapeHtml(params.ctaUrl)}" style="color:#34d399;">${escapeHtml(params.ctaUrl)}</a>
      </p>`
      : '';

  const expiryHtml = safeExpiry
    ? `<p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:#fbbf24;">${safeExpiry}</p>`
    : '';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#0b0d10;font-family:Inter,Segoe UI,Arial,sans-serif;">
    <span style="display:none;max-height:0;overflow:hidden;">${safePreheader}</span>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0b0d10;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#111419;border:1px solid #232832;border-radius:10px;overflow:hidden;">
            <tr>
              <td style="padding:20px 28px;border-bottom:1px solid #232832;background-color:#0f1217;">
                <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background-color:#34d399;margin-right:8px;vertical-align:middle;"></span>
                <span style="font-size:16px;font-weight:700;color:#f1f5f9;letter-spacing:-0.01em;vertical-align:middle;">TracePilot AI</span>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <h1 style="margin:0 0 16px;font-size:20px;font-weight:600;color:#f1f5f9;">${safeTitle}</h1>
                <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#f1f5f9;">${safeGreeting}</p>
                ${paragraphsHtml}
                ${ctaHtml}
                ${expiryHtml}
                <div style="margin-top:24px;padding:14px 16px;border-radius:6px;background-color:#171b22;border:1px solid #232832;">
                  <p style="margin:0;font-size:12px;line-height:1.5;color:#94a3b8;">${safeSecurity}</p>
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 28px;border-top:1px solid #232832;background-color:#0f1217;">
                <p style="margin:0;font-size:11px;color:#64748b;">
                  TracePilot AI — Local-first application monitoring &amp; incident investigation.
                  This is an automated security message; please do not reply.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
