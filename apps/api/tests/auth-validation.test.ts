import { describe, expect, it } from 'vitest';
import {
  isDatabaseUnavailableError,
  isEmailUniqueConflict,
  isWorkspaceSlugConflict,
} from '../src/lib/prisma-errors.js';
import { hashRateLimitIdentifier } from '../src/middleware/rate-limit.js';
import {
  loginRequestSchema,
  normalizeEmail,
  registerRequestSchema,
} from '../src/modules/auth/auth.validation.js';
import { buildWorkspaceSlugCandidate, toWorkspaceSlugBase } from '../src/utils/slug.js';

describe('Auth validation, slug, and error helpers', () => {
  it('validates registration with international names, spaces, Unicode, and >=64 char passwords', () => {
    const longPassword = '  🔑 Sécurisé Passphrase ' + 'x'.repeat(55);
    const parsed = registerRequestSchema.safeParse({
      fullName: '  Renée O’Connor  ',
      email: '  Renee@Example.COM  ',
      password: longPassword,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.fullName).toBe('Renée O’Connor');
      expect(normalizeEmail(parsed.data.email)).toBe('renee@example.com');
      // Password must NOT be trimmed or lowercased
      expect(parsed.data.password).toBe(longPassword);
    }
  });

  it('rejects short passwords, bad emails, bad names, and sensitive field injection', () => {
    expect(
      registerRequestSchema.safeParse({
        fullName: 'A',
        email: 'valid@example.com',
        password: 'Valid-Long-Password-2026',
      }).success,
    ).toBe(false);

    expect(
      registerRequestSchema.safeParse({
        fullName: 'Valid User',
        email: 'not-an-email',
        password: 'Valid-Long-Password-2026',
      }).success,
    ).toBe(false);

    expect(
      registerRequestSchema.safeParse({
        fullName: 'Valid User',
        email: 'valid@example.com',
        password: 'too-short-1234',
      }).success,
    ).toBe(false);

    for (const extraField of [
      { role: 'ADMIN' },
      { isAdmin: true },
      { status: 'ACTIVE' },
      { workspaceId: '00000000-0000-0000-0000-000000000000' },
      { emailVerifiedAt: new Date().toISOString() },
      { passwordHash: 'fake' },
    ]) {
      expect(
        registerRequestSchema.safeParse({
          fullName: 'Valid User',
          email: 'valid@example.com',
          password: 'Valid-Long-Password-2026',
          ...extraField,
        }).success,
      ).toBe(false);
    }
  });

  it('rejects empty login password and unknown fields', () => {
    expect(loginRequestSchema.safeParse({ email: 'a@b.com', password: '' }).success).toBe(false);
    expect(
      loginRequestSchema.safeParse({ email: 'a@b.com', password: 'pw', role: 'ADMIN' }).success,
    ).toBe(false);
  });

  it('builds safe lowercase kebab-case workspace slugs', () => {
    expect(toWorkspaceSlugBase('José Álvarez')).toBe('jose-alvarez-workspace');
    expect(toWorkspaceSlugBase('日本語')).toBe('workspace-workspace');
    const slug = buildWorkspaceSlugCandidate('Jordan Patel', 0);
    expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(slug.length).toBeLessThanOrEqual(80);
  });

  it('distinguishes email vs workspace slug unique conflicts accurately', () => {
    const emailErr = { code: 'P2002', meta: { target: ['email_normalized'] } };
    const slugErr = { code: 'P2002', meta: { target: ['slug'] } };
    const otherErr = { code: 'P2002', meta: { target: ['token_hash'] } };

    expect(isEmailUniqueConflict(emailErr)).toBe(true);
    expect(isWorkspaceSlugConflict(emailErr)).toBe(false);

    expect(isWorkspaceSlugConflict(slugErr)).toBe(true);
    expect(isEmailUniqueConflict(slugErr)).toBe(false);

    expect(isEmailUniqueConflict(otherErr)).toBe(false);
    expect(isWorkspaceSlugConflict(otherErr)).toBe(false);

    expect(isDatabaseUnavailableError({ code: 'P1001' })).toBe(true);
    expect(isDatabaseUnavailableError({ code: 'ECONNREFUSED' })).toBe(true);
    expect(isDatabaseUnavailableError({ code: 'P2002' })).toBe(false);
  });

  it('hashes rate-limit identifiers without exposing raw email', () => {
    const email = 'sensitive.user@example.com';
    const digest = hashRateLimitIdentifier(email, 'test-pepper-1234567890');
    expect(digest).not.toContain('sensitive');
    expect(digest).not.toContain('example.com');
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
  });
});
