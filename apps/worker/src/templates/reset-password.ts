import { renderEmailHtml } from './layout.js';
import type { RenderedEmail } from './verify-email.js';

export function buildResetPasswordTemplate(params: {
  fullName: string;
  frontendUrl: string;
  rawToken: string;
  ttlMinutes: number;
}): RenderedEmail {
  const baseUrl = params.frontendUrl.replace(/\/+$/, '');
  // Fragment-based link keeps the token out of HTTP server referrers and access logs.
  const resetUrl = `${baseUrl}/reset-password#token=${encodeURIComponent(params.rawToken)}`;
  const expiryText = `This password reset link expires in ${params.ttlMinutes} minutes and can only be used once.`;

  const html = renderEmailHtml({
    title: 'Reset your password',
    preheader: 'Use this one-time link to choose a new TracePilot AI password.',
    greeting: `Hi ${params.fullName},`,
    bodyParagraphs: [
      'We received a request to reset the password for your TracePilot AI account.',
      'Click the button below to choose a new passphrase. Resetting your password will sign out all existing sessions.',
    ],
    ctaLabel: 'Reset Password',
    ctaUrl: resetUrl,
    expiryNote: expiryText,
    securityNote:
      'If you did not request a password reset, you can safely ignore this email. Your current password and active sessions remain unchanged.',
  });

  const text = [
    'TracePilot AI — Reset your password',
    '',
    `Hi ${params.fullName},`,
    '',
    'We received a request to reset the password for your TracePilot AI account.',
    'Open the link below to choose a new passphrase:',
    resetUrl,
    '',
    expiryText,
    '',
    'If you did not request this, you can safely ignore this email. Your password and sessions remain unchanged.',
  ].join('\n');

  return {
    subject: 'Reset your TracePilot AI password',
    html,
    text,
  };
}
