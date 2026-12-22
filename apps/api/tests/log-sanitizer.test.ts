import { describe, expect, it } from 'vitest';
import { sanitizeMessage, sanitizeMetadata, sanitizeStackTrace } from '../src/lib/log-sanitizer.js';
import {
  generateIngestionCredential,
  parseIngestionCredential,
  verifyIngestionKeyHash,
} from '../src/lib/ingestion-credential.js';

describe('Phase 5 log-sanitizer', () => {
  it('redacts sensitive fields recursively with case variations', () => {
    const clean = sanitizeMetadata({
      operation: 'login',
      Password: 'super-secret-password',
      nested: {
        'X-API-Key': 'tpk_0123456789ab_abcdefghijklmnopqrstuvwxyz123456',
        Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.abcdefghijklmnop',
        Refresh_Token: 'ref-secret',
        items: [{ clientSecret: 'cs-123', ok: true }],
      },
    });

    const json = JSON.stringify(clean);
    expect(json).not.toContain('super-secret-password');
    expect(json).not.toContain('abcdefghijklmnopqrstuvwxyz123456');
    expect(json).not.toContain('ref-secret');
    expect(json).not.toContain('cs-123');
    expect(json).toContain('[REDACTED]');
    expect((clean as Record<string, unknown>).operation).toBe('login');
  });

  it('sanitizes messages and stack traces containing secrets, connection strings, PEM keys, and emails', () => {
    const msg = sanitizeMessage(
      'Failed for user alice@example.com with postgres://admin:p@ssword123@db:5432/app and Bearer secretToken12345',
    );
    expect(msg).not.toContain('alice@example.com');
    expect(msg).not.toContain('p@ssword123');
    expect(msg).not.toContain('secretToken12345');
    expect(msg).toContain('[REDACTED_EMAIL]');
    expect(msg).toContain('postgres://[REDACTED]@');
    expect(msg).toContain('Bearer [REDACTED]');

    const stack = sanitizeStackTrace(
      'Error: boom\napi_key=sk-1234567890abcdefghij\n-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG\n-----END PRIVATE KEY-----',
    );
    expect(stack).not.toContain('sk-1234567890abcdefghij');
    expect(stack).not.toContain('MIIEvgIBADANBgkqhki');
    expect(stack).toContain('[REDACTED_PRIVATE_KEY]');
  });

  it('caps metadata nesting depth safely', () => {
    const deep = { a: { b: { c: { d: { e: { f: { g: { h: 'too-deep' } } } } } } } };
    const clean = sanitizeMetadata(deep);
    expect(JSON.stringify(clean)).toContain('[MAX_DEPTH]');
    expect(JSON.stringify(clean)).not.toContain('too-deep');
  });
});

describe('Phase 5 ingestion credential crypto', () => {
  it('generates, parses, and verifies high-entropy credentials without storing plaintext', () => {
    const cred = generateIngestionCredential();
    expect(cred.rawKey.startsWith(cred.keyId)).toBe(true);
    expect(cred.keyPrefix.endsWith('…')).toBe(true);
    expect(cred.keyHash).toHaveLength(64);
    expect(cred.keyHash).not.toContain(cred.rawKey);

    const parsed = parseIngestionCredential(cred.rawKey);
    expect(parsed?.keyId).toBe(cred.keyId);
    expect(verifyIngestionKeyHash(cred.rawKey, cred.keyHash)).toBe(true);
    expect(verifyIngestionKeyHash(`${cred.rawKey}x`, cred.keyHash)).toBe(false);
    expect(parseIngestionCredential('invalid-key')).toBeNull();
  });
});
