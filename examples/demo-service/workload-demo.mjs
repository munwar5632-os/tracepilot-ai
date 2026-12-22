#!/usr/bin/env node
/**
 * Bounded local metrics workload & reporter demo for TracePilot AI.
 *
 * Generates REAL HTTP requests against a local loopback demo server instrumented
 * with `createMetricsReporter()`, measuring actual latencies, status codes,
 * CPU deltas, and process memory, and submits them to POST /api/v1/ingest/metrics.
 *
 * Usage (PowerShell):
 *   $env:TRACEPILOT_METRICS_KEY="tpk_<key-id>_<secret>"
 *   node examples/demo-service/workload-demo.mjs
 */

import http from 'node:http';
import { createMetricsReporter } from './metrics-reporter.mjs';

const apiUrl = (process.env.TRACEPILOT_API_URL || 'http://127.0.0.1:4100').replace(/\/+$/, '');
const ingestKey = process.env.TRACEPILOT_METRICS_KEY || '';
const mode = (process.argv[2] || 'mixed').toLowerCase();

if (!ingestKey) {
  console.error('Missing TRACEPILOT_METRICS_KEY environment variable.');
  process.exit(1);
}

const reporter = createMetricsReporter({
  apiUrl,
  ingestKey,
  flushIntervalMs: 10_000,
});

function createDemoHttpServer() {
  return http.createServer((req, res) => {
    const startNs = process.hrtime.bigint();
    res.once('finish', () => {
      const durMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      reporter.recordRequest(res.statusCode, durMs);
    });

    const url = req.url || '/';
    if (url.startsWith('/slow')) {
      setTimeout(
        () => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, scenario: 'slow' }));
        },
        180 + Math.floor(Math.random() * 140),
      );
      return;
    }
    if (url.startsWith('/not-found')) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }
    if (url.startsWith('/fail')) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Simulated server error' }));
      return;
    }
    if (url.startsWith('/timeout')) {
      setTimeout(() => {
        res.writeHead(504, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Upstream timeout' }));
      }, 320);
      return;
    }
    setTimeout(
      () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      },
      8 + Math.floor(Math.random() * 28),
    );
  });
}

async function hit(port, route) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}${route}`);
    await r.text();
  } catch {
    // ignore local demo error
  }
}

async function main() {
  const server = createDemoHttpServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const waves =
      mode === 'errors'
        ? ['/fail', '/timeout', '/not-found', '/fail', '/ok']
        : mode === 'slow'
          ? ['/slow', '/slow', '/ok', '/slow']
          : mode === 'recovery'
            ? ['/ok', '/ok', '/ok', '/ok', '/ok']
            : ['/ok', '/ok', '/ok', '/slow', '/not-found', '/fail'];

    for (let wave = 0; wave < 4; wave++) {
      await Promise.all(waves.map((route) => hit(port, route)));
      const result = await reporter.flush();
      console.log(`Wave ${wave + 1}/${4} flushed:`, JSON.stringify(result));
      await new Promise((r) => setTimeout(r, 800));
    }
  } finally {
    await reporter.close();
    await new Promise((resolve) => server.close(() => resolve()));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
