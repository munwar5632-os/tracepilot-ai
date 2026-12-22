import { renderEmailHtml } from './layout.js';

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export function buildVerifyEmailTemplate(params: {
  fullName: string;
  frontendUrl: string;
  rawToken: string;
  ttlMinutes: number;
}): RenderedEmail {
  const baseUrl = params.frontendUrl.replace(/\/+$/, '');
  // Fragment-based link keeps the token out of HTTP server referrers and access logs.
  const verifyUrl = `${baseUrl}/verify-email#token=${encodeURIComponent(params.rawToken)}`;
  const hours = Math.round(params.ttlMinutes / 60);
  const expiryText =
    params.ttlMinutes >= 120
      ? `This link expires in ${hours} hours and can only be used once.`
      : `This link expires in ${params.ttlMinutes} minutes and can only be used once.`;

  const html = renderEmailHtml({
    title: 'Verify your email address',
    preheader: 'Confirm your email address to complete your TracePilot AI setup.',
    greeting: `Hi ${params.fullName},`,
    bodyParagraphs: [
      'Thank you for creating a TracePilot AI account. Please confirm your email address using the button below.',
    ],
    ctaLabel: 'Verify Email Address',
    ctaUrl: verifyUrl,
    expiryNote: expiryText,
    securityNote:
      'If you did not create a TracePilot AI account, you can safely ignore this message. No action will be taken.',
  });

  const text = [
    `TracePilot AI — Verify your email address`,
    '',
    `Hi ${params.fullName},`,
    '',
    'Thank you for creating a TracePilot AI account. Please confirm your email address by opening this link:',
    verifyUrl,
    '',
    expiryText,
    '',
    'If you did not create a TracePilot AI account, you can safely ignore this message.',
  ].join('\n');

  return {
    subject: 'Verify your TracePilot AI email address',
    html,
    text,
  };
}
