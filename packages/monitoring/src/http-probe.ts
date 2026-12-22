import http from 'node:http';
import https from 'node:https';
import { performance } from 'node:perf_hooks';
import type {
  CheckFailureCategory,
  HttpProbeRequest,
  HttpProbeResult,
} from './monitoring.types.js';
import { resolveAndAuthorizeTarget } from './target-policy.js';

const DEFAULT_MAX_RESPONSE_BYTES = 4096;

const TLS_ERROR_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

const DNS_ERROR_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_NONAME', 'EAI_FAIL']);

function classifySocketError(err: unknown): {
  category: CheckFailureCategory;
  safeErrorMessage: string;
} {
  const code =
    typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string'
      ? err.code
      : '';

  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT' || code === 'ABORT_ERR') {
    return {
      category: 'TIMEOUT',
      safeErrorMessage: 'Health check request timed out.',
    };
  }
  if (TLS_ERROR_CODES.has(code) || code.startsWith('ERR_TLS_')) {
    return {
      category: 'TLS_ERROR',
      safeErrorMessage: 'TLS certificate verification failed.',
    };
  }
  if (DNS_ERROR_CODES.has(code)) {
    return {
      category: 'DNS_ERROR',
      safeErrorMessage: 'Could not resolve monitoring target hostname.',
    };
  }
  if (code === 'ECONNREFUSED') {
    return {
      category: 'CONNECTION_ERROR',
      safeErrorMessage: 'Connection was refused by the target.',
    };
  }
  if (
    code === 'ECONNRESET' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH' ||
    code === 'EPIPE'
  ) {
    return {
      category: 'CONNECTION_ERROR',
      safeErrorMessage: 'Could not establish a stable connection to the target.',
    };
  }

  return {
    category: 'CONNECTION_ERROR',
    safeErrorMessage: 'Health check connection failed.',
  };
}

/**
 * Executes a bounded, read-only HTTP/HTTPS health probe pinned to an explicitly
 * authorized resolved address. Never follows redirects, forwards cookies/auth,
 * inherits proxies, or buffers/stores response bodies.
 */
export async function executeHttpProbe(request: HttpProbeRequest): Promise<HttpProbeResult> {
  const startedAt = new Date();
  const startMono = performance.now();

  if (request.httpMethod !== 'GET' && request.httpMethod !== 'HEAD') {
    return {
      outcome: 'FAILURE',
      startedAt,
      completedAt: new Date(),
      latencyMs: Math.max(0, Math.round(performance.now() - startMono)),
      httpStatusCode: null,
      failureCategory: 'INTERNAL_ERROR',
      safeErrorMessage: 'Unsupported HTTP probe method.',
      isInternalFailure: true,
    };
  }

  if (request.signal?.aborted) {
    return {
      outcome: 'FAILURE',
      startedAt,
      completedAt: new Date(),
      latencyMs: Math.max(0, Math.round(performance.now() - startMono)),
      httpStatusCode: null,
      failureCategory: 'INTERNAL_ERROR',
      safeErrorMessage: 'Health check execution was cancelled.',
      isInternalFailure: true,
    };
  }

  const authorized = await resolveAndAuthorizeTarget(
    request.targetUrl,
    request.policy,
    request.resolver,
  );

  if (!authorized.ok) {
    return {
      outcome: 'FAILURE',
      startedAt,
      completedAt: new Date(),
      latencyMs: Math.max(0, Math.round(performance.now() - startMono)),
      httpStatusCode: null,
      failureCategory: authorized.category,
      safeErrorMessage: authorized.safeErrorMessage,
      isInternalFailure: authorized.category === 'TARGET_DISALLOWED',
    };
  }

  const { target } = authorized;
  const maxBytes = request.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const hostHeader =
    (target.protocol === 'http:' && target.port === 80) ||
    (target.protocol === 'https:' && target.port === 443)
      ? target.hostname.includes(':')
        ? `[${target.hostname}]`
        : target.hostname
      : `${target.hostname.includes(':') ? `[${target.hostname}]` : target.hostname}:${target.port}`;

  return new Promise<HttpProbeResult>((resolve) => {
    let settled = false;
    let timeoutTimer: NodeJS.Timeout | undefined;
    let req: http.ClientRequest | undefined;

    const finish = (partial: {
      outcome: 'SUCCESS' | 'FAILURE';
      httpStatusCode: number | null;
      failureCategory: CheckFailureCategory | null;
      safeErrorMessage: string | null;
      isInternalFailure: boolean;
    }) => {
      if (settled) return;
      settled = true;
      if (timeoutTimer) clearTimeout(timeoutTimer);
      request.signal?.removeEventListener('abort', onAbort);
      const completedAt = new Date();
      const latencyMs = Math.max(0, Math.round(performance.now() - startMono));
      resolve({
        ...partial,
        startedAt,
        completedAt,
        latencyMs,
      });
    };

    const onAbort = () => {
      req?.destroy();
      finish({
        outcome: 'FAILURE',
        httpStatusCode: null,
        failureCategory: 'INTERNAL_ERROR',
        safeErrorMessage: 'Health check execution was cancelled.',
        isInternalFailure: true,
      });
    };

    request.signal?.addEventListener('abort', onAbort, { once: true });

    const pinnedLookup: http.RequestOptions['lookup'] = (_hostname, options, cb) => {
      if (typeof options === 'object' && options !== null && options.all) {
        cb(null, [
          { address: target.resolvedAddress.address, family: target.resolvedAddress.family },
        ]);
        return;
      }
      cb(null, target.resolvedAddress.address, target.resolvedAddress.family);
    };

    const baseOptions: http.RequestOptions = {
      method: request.httpMethod,
      hostname: target.hostname,
      port: target.port,
      path: target.pathname,
      agent: false,
      lookup: pinnedLookup,
      headers: {
        Host: hostHeader,
        'User-Agent': 'TracePilot-HealthProbe/1.0',
        Accept: '*/*',
        Connection: 'close',
      },
    };

    try {
      const transport = target.protocol === 'https:' ? https : http;
      const requestOptions: https.RequestOptions =
        target.protocol === 'https:'
          ? {
              ...baseOptions,
              servername: target.hostname,
              rejectUnauthorized: true,
            }
          : baseOptions;

      req = transport.request(requestOptions, (res) => {
        const statusCode = res.statusCode ?? null;
        let bytesRead = 0;

        // Drain up to maxBytes to release sockets promptly without storing body content.
        res.on('data', (chunk: Buffer) => {
          bytesRead += chunk.byteLength;
          if (bytesRead > maxBytes) {
            res.destroy();
          }
        });

        res.on('error', () => {
          // Body drain errors after status receipt do not override a received status.
        });

        res.on('end', () => {
          if (statusCode === request.expectedStatusCode) {
            finish({
              outcome: 'SUCCESS',
              httpStatusCode: statusCode,
              failureCategory: null,
              safeErrorMessage: null,
              isInternalFailure: false,
            });
            return;
          }
          const isRedirect = statusCode !== null && statusCode >= 300 && statusCode < 400;
          finish({
            outcome: 'FAILURE',
            httpStatusCode: statusCode,
            failureCategory: 'UNEXPECTED_STATUS',
            safeErrorMessage: isRedirect
              ? `Unexpected redirect response (HTTP ${statusCode}); redirects are disabled.`
              : `Expected HTTP ${request.expectedStatusCode}, received HTTP ${statusCode ?? 'unknown'}.`,
            isInternalFailure: false,
          });
        });

        // If stream was destroyed early due to size cap, settle immediately once status is known.
        res.on('close', () => {
          if (!settled && statusCode !== null) {
            if (statusCode === request.expectedStatusCode) {
              finish({
                outcome: 'SUCCESS',
                httpStatusCode: statusCode,
                failureCategory: null,
                safeErrorMessage: null,
                isInternalFailure: false,
              });
            } else {
              finish({
                outcome: 'FAILURE',
                httpStatusCode: statusCode,
                failureCategory: 'UNEXPECTED_STATUS',
                safeErrorMessage: `Expected HTTP ${request.expectedStatusCode}, received HTTP ${statusCode}.`,
                isInternalFailure: false,
              });
            }
          }
        });
      });

      timeoutTimer = setTimeout(() => {
        req?.destroy();
        finish({
          outcome: 'FAILURE',
          httpStatusCode: null,
          failureCategory: 'TIMEOUT',
          safeErrorMessage: `Health check timed out after ${request.timeoutMs} ms.`,
          isInternalFailure: false,
        });
      }, request.timeoutMs);

      req.on('error', (err) => {
        const classified = classifySocketError(err);
        finish({
          outcome: 'FAILURE',
          httpStatusCode: null,
          failureCategory: classified.category,
          safeErrorMessage: classified.safeErrorMessage,
          isInternalFailure: false,
        });
      });

      req.end();
    } catch {
      finish({
        outcome: 'FAILURE',
        httpStatusCode: null,
        failureCategory: 'INTERNAL_ERROR',
        safeErrorMessage: 'Internal monitoring probe error.',
        isInternalFailure: true,
      });
    }
  });
}
