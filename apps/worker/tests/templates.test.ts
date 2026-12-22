import { describe, expect, it } from 'vitest';
import { buildPasswordChangedTemplate } from '../src/templates/password-changed.js';
import { buildResetPasswordTemplate } from '../src/templates/reset-password.js';
import { buildVerifyEmailTemplate } from '../src/templates/verify-email.js';

describe('Email templates', () => {
  it('escapes user-supplied values and uses fragment-based frontend URLs', () => {
    const verify = buildVerifyEmailTemplate({
      fullName: '<script>alert("xss")</script> & Bob',
      frontendUrl: 'http://127.0.0.1:5174/',
      rawToken: 'abc_def-123',
      ttlMinutes: 1440,
    });
    expect(verify.html).not.toContain('<script>');
    expect(verify.html).toContain('&lt;script&gt;');
    expect(verify.html).toContain('http://127.0.0.1:5174/verify-email#token=abc_def-123');
    expect(verify.text).toContain('http://127.0.0.1:5174/verify-email#token=abc_def-123');
    expect(verify.html).toContain('24 hours');

    const reset = buildResetPasswordTemplate({
      fullName: 'Alice',
      frontendUrl: 'http://127.0.0.1:5174',
      rawToken: 'xyz_789',
      ttlMinutes: 15,
    });
    expect(reset.html).toContain('http://127.0.0.1:5174/reset-password#token=xyz_789');
    expect(reset.html).toContain('15 minutes');

    const changed = buildPasswordChangedTemplate({
      fullName: '<b>Charlie</b>',
      changedAtIso: '2026-12-19T17:00:00.000Z',
    });
    expect(changed.html).not.toContain('<b>Charlie</b>');
    expect(changed.html).toContain('2026-12-19T17:00:00.000Z');
  });
});
