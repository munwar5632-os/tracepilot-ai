import crypto from 'node:crypto';

const REFRESH_TOKEN_BYTES = 32;
// 32 random bytes base64url-encoded without padding = 43 characters.
const REFRESH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;

export interface GeneratedRefreshToken {
  rawToken: string;
  tokenHash: string;
}

export function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function generateRefreshToken(): GeneratedRefreshToken {
  const rawToken = crypto.randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
  return {
    rawToken,
    tokenHash: hashRefreshToken(rawToken),
  };
}

export function isValidRefreshTokenFormat(candidate: unknown): candidate is string {
  return typeof candidate === 'string' && REFRESH_TOKEN_PATTERN.test(candidate);
}
