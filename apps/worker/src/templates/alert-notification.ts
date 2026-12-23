import { renderEmailHtml } from './layout.js';

export interface AlertNotificationTemplateInput {
  fullName: string;
  severity: string;
  title: string;
  message: string;
  frontendUrl: string;
  linkUrl?: string | null;
}

/**
 * Renders a safe operational alert email containing zero raw logs, secrets, or tokens.
 */
export function buildAlertNotificationTemplate(input: AlertNotificationTemplateInput) {
  const safeUrl = input.linkUrl
    ? `${input.frontendUrl.replace(/\/+$/, '')}${input.linkUrl.startsWith('/') ? '' : '/'}${input.linkUrl}`
    : `${input.frontendUrl.replace(/\/+$/, '')}/notifications`;
  const subject = `[TracePilot ${input.severity}] ${input.title}`.slice(0, 140);

  const html = renderEmailHtml({
    title: input.title,
    preheader: `[${input.severity}] ${input.title}`,
    greeting: `Hi ${input.fullName},`,
    bodyParagraphs: [`Severity: ${input.severity}`, input.message],
    ctaLabel: 'View in TracePilot AI',
    ctaUrl: safeUrl,
    securityNote:
      'Manage alert frequency and severity thresholds under Security & Preferences in TracePilot AI. No raw logs or secrets are included in alert emails.',
  });

  const text = [
    `Hi ${input.fullName},`,
    '',
    `[${input.severity}] ${input.title}`,
    input.message,
    '',
    `View in TracePilot AI: ${safeUrl}`,
    '',
    'Manage alert preferences in TracePilot AI settings.',
  ].join('\n');

  return { subject, html, text };
}
