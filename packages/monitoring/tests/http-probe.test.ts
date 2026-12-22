import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { executeHttpProbe } from '../src/http-probe.js';

describe('HTTP health probe engine', () => {
  let server: http.Server;
  let port = 0;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
        return;
      }
      if (req.url === '/unhealthy') {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'down', secret: 'should-never-be-stored' }));
        return;
      }
      if (req.url === '/redirect') {
        res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data' });
        res.end();
        return;
      }
      if (req.url === '/slow') {
        const timer = setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200);
            res.end('ok');
          }
        }, 1200);
        req.on('close', () => clearTimeout(timer));
        return;
      }
      if (req.url === '/large') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('A'.repeat(20_000));
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        port = (server.address() as AddressInfo).port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  const policy = () => ({
    approvedTargets: [
      `http://127.0.0.1:${port}/health`,
      `http://127.0.0.1:${port}/unhealthy`,
      `http://127.0.0.1:${port}/redirect`,
      `http://127.0.0.1:${port}/slow`,
      `http://127.0.0.1:${port}/large`,
    ],
    allowLoopbackTargets: true,
    isProduction: false,
  });

  it('records SUCCESS and monotonic latency for matching HTTP status', async () => {
    const result = await executeHttpProbe({
      targetUrl: `http://127.0.0.1:${port}/health`,
      httpMethod: 'GET',
      expectedStatusCode: 200,
      timeoutMs: 2000,
      policy: policy(),
    });
    expect(result.outcome).toBe('SUCCESS');
    expect(result.httpStatusCode).toBe(200);
    expect(result.failureCategory).toBeNull();
    expect(result.isInternalFailure).toBe(false);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('classifies unexpected status and disables automatic redirects', async () => {
    const unhealthy = await executeHttpProbe({
      targetUrl: `http://127.0.0.1:${port}/unhealthy`,
      httpMethod: 'GET',
      expectedStatusCode: 200,
      timeoutMs: 2000,
      policy: policy(),
    });
    expect(unhealthy.outcome).toBe('FAILURE');
    expect(unhealthy.httpStatusCode).toBe(503);
    expect(unhealthy.failureCategory).toBe('UNEXPECTED_STATUS');
    expect(unhealthy.safeErrorMessage).not.toContain('should-never-be-stored');

    const redirect = await executeHttpProbe({
      targetUrl: `http://127.0.0.1:${port}/redirect`,
      httpMethod: 'GET',
      expectedStatusCode: 200,
      timeoutMs: 2000,
      policy: policy(),
    });
    expect(redirect.outcome).toBe('FAILURE');
    expect(redirect.httpStatusCode).toBe(302);
    expect(redirect.failureCategory).toBe('UNEXPECTED_STATUS');
    expect(redirect.safeErrorMessage).toContain('redirects are disabled');
  });

  it('times out cleanly and supports abort cancellation', async () => {
    const timedOut = await executeHttpProbe({
      targetUrl: `http://127.0.0.1:${port}/slow`,
      httpMethod: 'GET',
      expectedStatusCode: 200,
      timeoutMs: 250,
      policy: policy(),
    });
    expect(timedOut.outcome).toBe('FAILURE');
    expect(timedOut.failureCategory).toBe('TIMEOUT');
    expect(timedOut.isInternalFailure).toBe(false);

    const controller = new AbortController();
    setTimeout(() => controller.abort(), 120);
    const aborted = await executeHttpProbe({
      targetUrl: `http://127.0.0.1:${port}/slow`,
      httpMethod: 'GET',
      expectedStatusCode: 200,
      timeoutMs: 3000,
      policy: policy(),
      signal: controller.signal,
    });
    expect(aborted.outcome).toBe('FAILURE');
    expect(aborted.failureCategory).toBe('INTERNAL_ERROR');
    expect(aborted.isInternalFailure).toBe(true);
  });

  it('handles oversized responses safely without buffering body', async () => {
    const res = await executeHttpProbe({
      targetUrl: `http://127.0.0.1:${port}/large`,
      httpMethod: 'GET',
      expectedStatusCode: 200,
      timeoutMs: 2000,
      maxResponseBytes: 512,
      policy: policy(),
    });
    expect(res.outcome).toBe('SUCCESS');
    expect(res.httpStatusCode).toBe(200);
  });

  it('maps unreachable port to CONNECTION_ERROR and unapproved target to TARGET_DISALLOWED', async () => {
    // Grab an unused ephemeral port by binding and immediately closing.
    const unusedPort = await new Promise<number>((resolve) => {
      const tmp = http.createServer();
      tmp.listen(0, '127.0.0.1', () => {
        const p = (tmp.address() as AddressInfo).port;
        tmp.close(() => resolve(p));
      });
    });

    const connErr = await executeHttpProbe({
      targetUrl: `http://127.0.0.1:${unusedPort}/health`,
      httpMethod: 'GET',
      expectedStatusCode: 200,
      timeoutMs: 1500,
      policy: {
        approvedTargets: [`http://127.0.0.1:${unusedPort}/health`],
        allowLoopbackTargets: true,
        isProduction: false,
      },
    });
    expect(connErr.outcome).toBe('FAILURE');
    expect(connErr.failureCategory).toBe('CONNECTION_ERROR');
    expect(connErr.isInternalFailure).toBe(false);

    const disallowed = await executeHttpProbe({
      targetUrl: `http://127.0.0.1:${port}/health`,
      httpMethod: 'GET',
      expectedStatusCode: 200,
      timeoutMs: 1000,
      policy: { approvedTargets: [], allowLoopbackTargets: false },
    });
    expect(disallowed.outcome).toBe('FAILURE');
    expect(disallowed.failureCategory).toBe('TARGET_DISALLOWED');
    expect(disallowed.isInternalFailure).toBe(true);
  });
});
