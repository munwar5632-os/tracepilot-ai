import { describe, expect, it } from 'vitest';
import {
  getDummyPasswordHash,
  hashPassword,
  OWASP_ARGON2_DEFAULTS,
  verifyPassword,
} from '../src/lib/password.js';

describe('Argon2id password security', () => {
  it('hashes with OWASP Argon2id parameters and unique salts', async () => {
    const h1 = await hashPassword('Correct Horse Battery Staple 2026');
    const h2 = await hashPassword('Correct Horse Battery Staple 2026');

    expect(h1).toMatch(/^\$argon2id\$/);
    expect(h1).toContain(`m=${OWASP_ARGON2_DEFAULTS.memoryCost}`);
    expect(h1).toContain(`t=${OWASP_ARGON2_DEFAULTS.timeCost}`);
    expect(h1).toContain(`p=${OWASP_ARGON2_DEFAULTS.parallelism}`);
    expect(h1).not.toBe(h2);
  });

  it('verifies valid passwords including spaces, Unicode, and 72+ characters without truncation', async () => {
    const longUnicode = '  Passphrase 🚀 日本語 ' + 'a'.repeat(65) + ' END  ';
    const hash = await hashPassword(longUnicode);

    expect(await verifyPassword(hash, longUnicode)).toBe(true);
    expect(await verifyPassword(hash, longUnicode.trim())).toBe(false);
    expect(await verifyPassword(hash, longUnicode.slice(0, 72))).toBe(false);
    expect(await verifyPassword(hash, 'wrong-password-12345')).toBe(false);
  });

  it('safely rejects invalid stored hashes and disabled seed markers', async () => {
    expect(await verifyPassword('!disabled-demo-account:abcdef123456', 'anything')).toBe(false);
    expect(await verifyPassword('not-a-hash', 'anything')).toBe(false);
    expect(await verifyPassword('', 'anything')).toBe(false);
    expect(await verifyPassword('$argon2id$corrupted', 'anything')).toBe(false);
  });

  it('rejects weakening parameters below OWASP minimums', async () => {
    await expect(hashPassword('ValidPassphrase-12345', { memoryCost: 4096 })).rejects.toThrow(
      /19456/,
    );
    await expect(hashPassword('ValidPassphrase-12345', { timeCost: 1 })).rejects.toThrow(/2/);
  });

  it('provides a valid cached dummy Argon2id hash', async () => {
    const dummy = await getDummyPasswordHash();
    expect(dummy).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(dummy, 'guess-attempt-12345')).toBe(false);
  });
});
