import crypto from 'node:crypto';

const KEY_ID_BYTES = 6; // 12 hex chars
const SECRET_BYTES = 32; // 256-bit entropy
const RAW_KEY_PATTERN = /^(tpk_[a-f0-9]{12})_([A-Za-z0-9_-]{32,128})$/;

export interface GeneratedIngestionCredential {
  keyId: string;
  keyPrefix: string;
  keyHash: string;
  /** Returned to the administrator ONCE at creation/rotation; never persisted. */
  rawKey: string;
}

export function hashIngestionKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

export function generateIngestionCredential(): GeneratedIngestionCredential {
  const keyId = `tpk_${crypto.randomBytes(KEY_ID_BYTES).toString('hex')}`;
  const secret = crypto.randomBytes(SECRET_BYTES).toString('base64url');
  const rawKey = `${keyId}_${secret}`;
  const keyPrefix = `${keyId}_${secret.slice(0, 4)}…`;
  const keyHash = hashIngestionKey(rawKey);
  return { keyId, keyPrefix, keyHash, rawKey };
}

export function parseIngestionCredential(rawKey: string | undefined | null): {
  keyId: string;
  rawKey: string;
} | null {
  if (!rawKey) return null;
  const trimmed = rawKey.trim();
  const match = RAW_KEY_PATTERN.exec(trimmed);
  if (!match?.[1]) return null;
  return { keyId: match[1], rawKey: trimmed };
}

export function verifyIngestionKeyHash(rawKey: string, expectedHexHash: string): boolean {
  const actualBuf = Buffer.from(hashIngestionKey(rawKey), 'hex');
  const expectedBuf = Buffer.from(expectedHexHash, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}
