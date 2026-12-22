import { renderEmailHtml } from './layout.js';
import type { RenderedEmail } from './verify-email.js';

export function buildPasswordChangedTemplate(params: {
  fullName: string;
  changedAtIso: string;
}): RenderedEmail {
  const html = renderEmailHtml({
    title: 'Your password has been changed',
    preheader: 'Security alert: your TracePilot AI password was recently updated.',
    greeting: `Hi ${params.fullName},`,
    bodyParagraphs: [
      `This is a confirmation that your TracePilot AI password was changed on ${params.changedAtIso} (UTC).`,
      'All previously active device sessions were signed out. Please sign in again with your new passphrase.',
    ],
    securityNote:
      'If you did not make this change, contact your workspace administrator immediately and secure your email account.',
  });

  const text = [
    'TracePilot AI — Your password has been changed',
    '',
    `Hi ${params.fullName},`,
    '',
    `Your TracePilot AI password was changed on ${params.changedAtIso} (UTC).`,
    'All previously active device sessions were signed out. Please sign in again with your new passphrase.',
    '',
    'If you did not make this change, contact your workspace administrator immediately.',
  ].join('\n');

  return {
    subject: 'Your TracePilot AI password was changed',
    html,
    text,
  };
}
