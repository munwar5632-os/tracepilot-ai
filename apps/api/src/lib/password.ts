import crypto from 'node:crypto';
import argon2 from 'argon2';

export interface PasswordHashOptions {
  memoryCost: number;
  timeCost: number;
  parallelism: number;
}

export const OWASP_ARGON2_DEFAULTS: PasswordHashOptions = {
  memoryCost: 19456, // 19 MiB (OWASP minimum)
  timeCost: 2,
  parallelism: 1,
};

function normalizeOptions(options?: Partial<PasswordHashOptions>): PasswordHashOptions {
  const memoryCost = options?.memoryCost ?? OWASP_ARGON2_DEFAULTS.memoryCost;
  const timeCost = options?.timeCost ?? OWASP_ARGON2_DEFAULTS.timeCost;
  const parallelism = options?.parallelism ?? OWASP_ARGON2_DEFAULTS.parallelism;

  if (memoryCost < 19456) {
    throw new Error('Argon2id memoryCost must be at least 19456 KiB (OWASP minimum)');
  }
  if (timeCost < 2) {
    throw new Error('Argon2id timeCost must be at least 2 (OWASP minimum)');
  }
  if (parallelism < 1) {
    throw new Error('Argon2id parallelism must be at least 1');
  }

  return { memoryCost, timeCost, parallelism };
}

/**
 * Hashes a password with Argon2id and a unique automatically generated salt.
 * Never trims, lowercases, or silently truncates input passwords.
 */
export async function hashPassword(
  plainPassword: string,
  options?: Partial<PasswordHashOptions>,
): Promise<string> {
  if (typeof plainPassword !== 'string' || plainPassword.length === 0) {
    throw new Error('Password must be a non-empty string');
  }
  const cfg = normalizeOptions(options);
  return argon2.hash(plainPassword, {
    type: argon2.argon2id,
    memoryCost: cfg.memoryCost,
    timeCost: cfg.timeCost,
    parallelism: cfg.parallelism,
  });
}

/**
 * Verifies a plaintext password against a stored Argon2id hash.
 * Safely rejects non-Argon2id values (such as disabled seed markers) and
 * malformed hash strings without throwing.
 */
export async function verifyPassword(
  storedHash: string,
  candidatePassword: string,
): Promise<boolean> {
  if (
    typeof storedHash !== 'string' ||
    typeof candidatePassword !== 'string' ||
    candidatePassword.length === 0 ||
    !storedHash.startsWith('$argon2id$')
  ) {
    return false;
  }

  try {
    return await argon2.verify(storedHash, candidatePassword);
  } catch {
    return false;
  }
}

let cachedDummyHash: Promise<string> | null = null;

/**
 * Returns a valid Argon2id hash of random bytes used to equalize timing when
 * verifying unknown, suspended, or non-login-capable accounts.
 */
export function getDummyPasswordHash(options?: Partial<PasswordHashOptions>): Promise<string> {
  if (!cachedDummyHash) {
    const randomInput = crypto.randomBytes(32).toString('base64url');
    cachedDummyHash = hashPassword(randomInput, options);
  }
  return cachedDummyHash;
}
