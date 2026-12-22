const MAX_METADATA_DEPTH = 6;
const MAX_OBJECT_KEYS = 50;
const MAX_ARRAY_ITEMS = 50;
const MAX_STRING_LEN = 1000;
const MAX_MESSAGE_LEN = 2000;
const MAX_STACK_LEN = 8000;
const MAX_METADATA_BYTES = 16_384;

const SENSITIVE_KEY_TOKENS = [
  'password',
  'passwd',
  'pwd',
  'secret',
  'token',
  'apikey',
  'authorization',
  'cookie',
  'setcookie',
  'sessionid',
  'sessionkey',
  'privatekey',
  'credential',
  'connectionstring',
  'databaseurl',
  'dburl',
  'dsn',
  'ssn',
  'creditcard',
  'cardnumber',
  'cvv',
  'cvc',
  'passphrase',
  'otp',
  'pin',
] as const;

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function isSensitiveFieldName(key: string): boolean {
  const normalized = normalizeKey(key);
  if (!normalized) return false;
  return SENSITIVE_KEY_TOKENS.some((tok) => normalized.includes(tok));
}

// Linear/bounded regexes — no nested quantifiers to avoid ReDoS.
const PEM_KEY_RE =
  /-----BEGIN [A-Z0-9 ]{0,32}PRIVATE KEY-----[\s\S]{0,8192}?-----END [A-Z0-9 ]{0,32}PRIVATE KEY-----/g;
const BEARER_RE = /\b(Bearer)\s+[A-Za-z0-9._~+/-]{8,512}={0,2}/gi;
const BASIC_RE = /\b(Basic)\s+[A-Za-z0-9+/]{8,256}={0,2}/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,512}\.eyJ[A-Za-z0-9_-]{8,1024}\.[A-Za-z0-9_-]{8,512}\b/g;
const TPK_KEY_RE = /\btpk_[a-f0-9]{12}_[A-Za-z0-9_-]{16,128}\b/gi;
const COMMON_KEY_RE = /\b(?:sk-[A-Za-z0-9_-]{16,128}|ghp_[A-Za-z0-9]{20,64}|AKIA[0-9A-Z]{16})\b/g;
const CONN_STR_RE =
  /\b(postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqps?):\/\/[^:\s/@"']{1,128}:[^@\s/"']{1,256}@/gi;
const KV_SECRET_RE =
  /\b(password|passwd|pwd|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|session[_-]?secret|authorization|cookie)\s*([=:])\s*(?:"[^"\r\n]{0,512}"|'[^'\r\n]{0,512}'|[^\s,;}"']{1,512})/gi;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,128}\.[A-Za-z]{2,12}\b/g;

export function sanitizeText(input: string, maxLength = MAX_STRING_LEN): string {
  const truncated = input.length > maxLength ? `${input.slice(0, maxLength)}…[TRUNCATED]` : input;
  return truncated
    .replace(PEM_KEY_RE, '[REDACTED_PRIVATE_KEY]')
    .replace(CONN_STR_RE, '$1://[REDACTED]@')
    .replace(BEARER_RE, '$1 [REDACTED]')
    .replace(BASIC_RE, '$1 [REDACTED]')
    .replace(JWT_RE, '[REDACTED_JWT]')
    .replace(TPK_KEY_RE, '[REDACTED_API_KEY]')
    .replace(COMMON_KEY_RE, '[REDACTED_API_KEY]')
    .replace(KV_SECRET_RE, '$1$2[REDACTED]')
    .replace(EMAIL_RE, '[REDACTED_EMAIL]');
}

export function sanitizeMessage(message: string): string {
  return sanitizeText(message.trim(), MAX_MESSAGE_LEN);
}

export function sanitizeStackTrace(stackTrace: string | null | undefined): string | null {
  if (!stackTrace) return null;
  const cleaned = stackTrace.trim();
  if (!cleaned) return null;
  return sanitizeText(cleaned, MAX_STACK_LEN);
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'string') return sanitizeText(value, MAX_STRING_LEN);
  if (typeof value === 'bigint') return value.toString();

  if (depth >= MAX_METADATA_DEPTH) {
    return '[MAX_DEPTH]';
  }

  if (Array.isArray(value)) {
    const sliced = value.slice(0, MAX_ARRAY_ITEMS).map((item) => sanitizeValue(item, depth + 1));
    if (value.length > MAX_ARRAY_ITEMS) {
      sliced.push(`[+${value.length - MAX_ARRAY_ITEMS} truncated]`);
    }
    return sliced;
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>);
    const limit = Math.min(entries.length, MAX_OBJECT_KEYS);
    for (let i = 0; i < limit; i++) {
      const entry = entries[i];
      if (!entry) continue;
      const [key, val] = entry;
      const safeKey = key.slice(0, 80);
      if (isSensitiveFieldName(safeKey)) {
        out[safeKey] = '[REDACTED]';
      } else {
        out[safeKey] = sanitizeValue(val, depth + 1);
      }
    }
    if (entries.length > MAX_OBJECT_KEYS) {
      out._truncatedKeys = entries.length - MAX_OBJECT_KEYS;
    }
    return out;
  }

  return sanitizeText(String(value), MAX_STRING_LEN);
}

export function sanitizeMetadata(
  input: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return null;
  }
  const sanitized = sanitizeValue(input, 0) as Record<string, unknown>;
  try {
    const serialized = JSON.stringify(sanitized);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_METADATA_BYTES) {
      return {
        _truncated: true,
        _reason: 'metadata_exceeded_byte_limit',
      };
    }
  } catch {
    return {
      _truncated: true,
      _reason: 'metadata_not_serializable',
    };
  }
  return sanitized;
}
