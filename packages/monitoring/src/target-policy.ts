import dns from 'node:dns/promises';
import net from 'node:net';
import type {
  ApprovedTargetRule,
  AuthorizedTarget,
  DnsResolver,
  MonitoringPolicyConfig,
  ResolvedAddress,
  TargetValidationResult,
} from './monitoring.types.js';

const DEFAULT_PORTS: Record<'http:' | 'https:', number> = {
  'http:': 80,
  'https:': 443,
};

function parseIpv4Octets(ip: string): number[] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums;
}

export function isLoopbackAddress(address: string): boolean {
  const lower = address.toLowerCase();
  if (lower === '::1' || lower === '0:0:0:0:0:0:0:1') return true;
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice('::ffff:'.length);
    return isLoopbackAddress(mapped);
  }
  const octets = parseIpv4Octets(lower);
  return octets !== null && octets[0] === 127;
}

export function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return lower === 'localhost' || isLoopbackAddress(lower);
}

/**
 * Unconditionally forbidden addresses (metadata, unspecified, link-local, multicast).
 */
export function isAlwaysBlockedAddress(address: string): boolean {
  const lower = address.toLowerCase();
  if (lower === '::' || lower === '0:0:0:0:0:0:0:0') return true;
  if (lower.startsWith('fe80:') || lower.startsWith('ff')) return true;
  if (lower.startsWith('::ffff:')) {
    return isAlwaysBlockedAddress(lower.slice('::ffff:'.length));
  }
  const octets = parseIpv4Octets(lower);
  if (!octets) return false;
  const [a, b] = octets;
  // Unspecified 0.0.0.0/8, link-local/metadata 169.254.0.0/16, multicast/reserved 224.0.0.0/4+
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a !== undefined && a >= 224) return true;
  return false;
}

function isPrivateOrUniqueLocalAddress(address: string): boolean {
  const lower = address.toLowerCase();
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
  if (lower.startsWith('::ffff:')) {
    return isPrivateOrUniqueLocalAddress(lower.slice('::ffff:'.length));
  }
  const octets = parseIpv4Octets(lower);
  if (!octets) return false;
  const [a, b] = octets;
  if (a === 10) return true;
  if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b !== undefined && b >= 64 && b <= 127) return true;
  return false;
}

function parseStrictCanonicalUrl(
  rawUrl: string,
):
  | { ok: true; rule: ApprovedTargetRule; canonicalUrl: string }
  | { ok: false; reason: string; safeErrorMessage: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed !== rawUrl) {
    return {
      ok: false,
      reason: 'non_canonical_whitespace',
      safeErrorMessage: 'Target URL must not contain leading or trailing whitespace.',
    };
  }
  if (/[\r\n\t\0]/.test(trimmed)) {
    return {
      ok: false,
      reason: 'control_characters',
      safeErrorMessage: 'Target URL contains invalid characters.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      reason: 'malformed_url',
      safeErrorMessage: 'Target URL is malformed.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      reason: 'unsupported_protocol',
      safeErrorMessage: 'Only HTTP and HTTPS target URLs are permitted.',
    };
  }

  if (parsed.username !== '' || parsed.password !== '') {
    return {
      ok: false,
      reason: 'embedded_credentials',
      safeErrorMessage: 'Target URL must not include embedded credentials.',
    };
  }

  if (parsed.search !== '' || trimmed.includes('?')) {
    return {
      ok: false,
      reason: 'query_string_disallowed',
      safeErrorMessage: 'Target URL query strings are not permitted.',
    };
  }

  if (parsed.hash !== '' || trimmed.includes('#')) {
    return {
      ok: false,
      reason: 'fragment_disallowed',
      safeErrorMessage: 'Target URL fragments are not permitted.',
    };
  }

  const rawHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!rawHost || rawHost.endsWith('.')) {
    return {
      ok: false,
      reason: 'ambiguous_hostname',
      safeErrorMessage: 'Target hostname is invalid or ambiguous.',
    };
  }

  const port = parsed.port ? Number(parsed.port) : DEFAULT_PORTS[parsed.protocol];
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return {
      ok: false,
      reason: 'invalid_port',
      safeErrorMessage: 'Target port is invalid.',
    };
  }

  if (!parsed.pathname.startsWith('/') || parsed.pathname.includes('//')) {
    return {
      ok: false,
      reason: 'ambiguous_path',
      safeErrorMessage: 'Target URL path is invalid or ambiguous.',
    };
  }

  const hostForUrl = rawHost.includes(':') ? `[${rawHost}]` : rawHost;
  const isDefaultPort = port === DEFAULT_PORTS[parsed.protocol];
  const canonicalUrl = `${parsed.protocol}//${hostForUrl}${isDefaultPort ? '' : `:${port}`}${parsed.pathname}`;

  return {
    ok: true,
    rule: {
      protocol: parsed.protocol,
      hostname: rawHost,
      port,
      pathname: parsed.pathname,
    },
    canonicalUrl,
  };
}

export function parseApprovedTargetRules(approvedTargets: readonly string[]): ApprovedTargetRule[] {
  const rules: ApprovedTargetRule[] = [];
  for (const entry of approvedTargets) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const parsed = parseStrictCanonicalUrl(trimmed);
    if (parsed.ok) {
      rules.push(parsed.rule);
    }
  }
  return rules;
}

export function validateMonitoringTarget(
  targetUrl: string,
  policy: MonitoringPolicyConfig,
): TargetValidationResult {
  const parsed = parseStrictCanonicalUrl(targetUrl);
  if (!parsed.ok) {
    return {
      allowed: false,
      reason: parsed.reason,
      safeErrorMessage: parsed.safeErrorMessage,
    };
  }

  const rules = parseApprovedTargetRules(policy.approvedTargets);
  if (rules.length === 0) {
    return {
      allowed: false,
      reason: 'policy_empty',
      safeErrorMessage: 'Monitoring target is not approved by policy.',
    };
  }

  const { rule } = parsed;

  if (net.isIP(rule.hostname) !== 0 && isAlwaysBlockedAddress(rule.hostname)) {
    return {
      allowed: false,
      reason: 'always_blocked_ip',
      safeErrorMessage: 'Monitoring target address is forbidden.',
    };
  }

  if (isLoopbackHostname(rule.hostname)) {
    if (policy.isProduction || !policy.allowLoopbackTargets) {
      return {
        allowed: false,
        reason: 'loopback_disallowed',
        safeErrorMessage: 'Loopback monitoring targets are not permitted.',
      };
    }
  } else if (net.isIP(rule.hostname) !== 0 && isPrivateOrUniqueLocalAddress(rule.hostname)) {
    return {
      allowed: false,
      reason: 'private_ip_disallowed',
      safeErrorMessage: 'Private network monitoring targets are not permitted.',
    };
  }

  const matched = rules.some(
    (approved) =>
      approved.protocol === rule.protocol &&
      approved.hostname === rule.hostname &&
      approved.port === rule.port &&
      approved.pathname === rule.pathname,
  );

  if (!matched) {
    return {
      allowed: false,
      reason: 'not_in_allowlist',
      safeErrorMessage: 'Monitoring target is not in the approved destination list.',
    };
  }

  return {
    allowed: true,
    rule,
    canonicalUrl: parsed.canonicalUrl,
  };
}

const defaultResolver: DnsResolver = async (hostname) => {
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  return records.map((r) => ({
    address: r.address,
    family: r.family === 6 ? 6 : 4,
  }));
};

export async function resolveAndAuthorizeTarget(
  targetUrl: string,
  policy: MonitoringPolicyConfig,
  resolver: DnsResolver = defaultResolver,
): Promise<
  | { ok: true; target: AuthorizedTarget }
  | { ok: false; category: 'TARGET_DISALLOWED' | 'DNS_ERROR'; safeErrorMessage: string }
> {
  const validation = validateMonitoringTarget(targetUrl, policy);
  if (!validation.allowed) {
    return {
      ok: false,
      category: 'TARGET_DISALLOWED',
      safeErrorMessage: validation.safeErrorMessage,
    };
  }

  const { rule, canonicalUrl } = validation;
  const literalFamily = net.isIP(rule.hostname);

  let addresses: ResolvedAddress[];
  if (literalFamily === 4 || literalFamily === 6) {
    addresses = [{ address: rule.hostname, family: literalFamily }];
  } else {
    try {
      addresses = await resolver(rule.hostname);
    } catch {
      return {
        ok: false,
        category: 'DNS_ERROR',
        safeErrorMessage: 'Could not resolve monitoring target hostname.',
      };
    }
  }

  if (addresses.length === 0) {
    return {
      ok: false,
      category: 'DNS_ERROR',
      safeErrorMessage: 'Monitoring target hostname resolved to no addresses.',
    };
  }

  for (const addr of addresses) {
    if (isAlwaysBlockedAddress(addr.address)) {
      return {
        ok: false,
        category: 'TARGET_DISALLOWED',
        safeErrorMessage: 'Resolved target address is forbidden.',
      };
    }
    if (isLoopbackAddress(addr.address)) {
      if (policy.isProduction || !policy.allowLoopbackTargets) {
        return {
          ok: false,
          category: 'TARGET_DISALLOWED',
          safeErrorMessage: 'Resolved loopback address is not permitted.',
        };
      }
    } else if (isPrivateOrUniqueLocalAddress(addr.address)) {
      return {
        ok: false,
        category: 'TARGET_DISALLOWED',
        safeErrorMessage: 'Resolved private network address is not permitted.',
      };
    }
  }

  return {
    ok: true,
    target: {
      canonicalUrl,
      protocol: rule.protocol,
      hostname: rule.hostname,
      port: rule.port,
      pathname: rule.pathname,
      resolvedAddress: addresses[0]!,
    },
  };
}
