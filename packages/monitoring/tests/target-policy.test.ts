import { describe, expect, it } from 'vitest';
import {
  isAlwaysBlockedAddress,
  resolveAndAuthorizeTarget,
  validateMonitoringTarget,
} from '../src/target-policy.js';

const DEV_POLICY = {
  approvedTargets: ['http://127.0.0.1:4200/health', 'https://status.example.com/healthz'],
  allowLoopbackTargets: true,
  isProduction: false,
};

describe('Monitoring target authorization policy', () => {
  it('allows explicitly approved loopback endpoint in non-production when enabled', () => {
    const res = validateMonitoringTarget('http://127.0.0.1:4200/health', DEV_POLICY);
    expect(res.allowed).toBe(true);
    if (res.allowed) {
      expect(res.canonicalUrl).toBe('http://127.0.0.1:4200/health');
    }
  });

  it('denies everything when approvedTargets is empty (default-deny)', () => {
    const res = validateMonitoringTarget('http://127.0.0.1:4200/health', {
      approvedTargets: [],
      allowLoopbackTargets: true,
      isProduction: false,
    });
    expect(res.allowed).toBe(false);
  });

  it('denies loopback in production even if listed and flagged', () => {
    const res = validateMonitoringTarget('http://127.0.0.1:4200/health', {
      approvedTargets: ['http://127.0.0.1:4200/health'],
      allowLoopbackTargets: true,
      isProduction: true,
    });
    expect(res.allowed).toBe(false);
  });

  it('rejects unapproved port, unapproved path, and unapproved host', () => {
    expect(validateMonitoringTarget('http://127.0.0.1:4201/health', DEV_POLICY).allowed).toBe(
      false,
    );
    expect(validateMonitoringTarget('http://127.0.0.1:4200/readyz', DEV_POLICY).allowed).toBe(
      false,
    );
    expect(validateMonitoringTarget('http://127.0.0.1:4200/admin', DEV_POLICY).allowed).toBe(false);
    expect(validateMonitoringTarget('https://other.example.com/healthz', DEV_POLICY).allowed).toBe(
      false,
    );
  });

  it('rejects unsupported protocols, credentials, query strings, fragments, and whitespace', () => {
    expect(validateMonitoringTarget('file:///etc/passwd', DEV_POLICY).allowed).toBe(false);
    expect(validateMonitoringTarget('ftp://127.0.0.1:4200/health', DEV_POLICY).allowed).toBe(false);
    expect(
      validateMonitoringTarget('http://user:pass@127.0.0.1:4200/health', DEV_POLICY).allowed,
    ).toBe(false);
    expect(
      validateMonitoringTarget('http://127.0.0.1:4200/health?foo=bar', DEV_POLICY).allowed,
    ).toBe(false);
    expect(
      validateMonitoringTarget('http://127.0.0.1:4200/health#section', DEV_POLICY).allowed,
    ).toBe(false);
    expect(validateMonitoringTarget(' http://127.0.0.1:4200/health', DEV_POLICY).allowed).toBe(
      false,
    );
    expect(validateMonitoringTarget('not-a-url', DEV_POLICY).allowed).toBe(false);
  });

  it('always blocks cloud metadata, unspecified, link-local, and multicast addresses', () => {
    expect(isAlwaysBlockedAddress('169.254.169.254')).toBe(true);
    expect(isAlwaysBlockedAddress('0.0.0.0')).toBe(true);
    expect(isAlwaysBlockedAddress('224.0.0.1')).toBe(true);
    expect(isAlwaysBlockedAddress('fe80::1')).toBe(true);
    expect(isAlwaysBlockedAddress('::ffff:169.254.169.254')).toBe(true);
    expect(
      validateMonitoringTarget('http://169.254.169.254/latest/meta-data', {
        approvedTargets: ['http://169.254.169.254/latest/meta-data'],
        allowLoopbackTargets: true,
        isProduction: false,
      }).allowed,
    ).toBe(false);
  });

  it('rejects DNS resolution to private/metadata IPs (DNS rebinding guard)', async () => {
    const blocked = await resolveAndAuthorizeTarget(
      'https://status.example.com/healthz',
      DEV_POLICY,
      async () => [{ address: '169.254.169.254', family: 4 }],
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.category).toBe('TARGET_DISALLOWED');
    }

    const rfc1918 = await resolveAndAuthorizeTarget(
      'https://status.example.com/healthz',
      DEV_POLICY,
      async () => [{ address: '10.0.0.5', family: 4 }],
    );
    expect(rfc1918.ok).toBe(false);
  });

  it('pins authorized resolved address for valid DNS targets', async () => {
    const resolved = await resolveAndAuthorizeTarget(
      'https://status.example.com/healthz',
      DEV_POLICY,
      async () => [{ address: '93.184.216.34', family: 4 }],
    );
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.target.resolvedAddress.address).toBe('93.184.216.34');
    }
  });
});
