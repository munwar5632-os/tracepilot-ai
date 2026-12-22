#!/usr/bin/env node
/**
 * Local synthetic structured log producer for TracePilot AI.
 *
 * Usage (PowerShell):
 *   $env:TRACEPILOT_INGEST_KEY="tpk_<key-id>_<secret>"
 *   node examples/demo-service/log-producer.mjs normal
 *   node examples/demo-service/log-producer.mjs warnings
 *   node examples/demo-service/log-producer.mjs errors
 *   node examples/demo-service/log-producer.mjs dependency-failure
 *   node examples/demo-service/log-producer.mjs recovery
 *   node examples/demo-service/log-producer.mjs seed
 */

import crypto from 'node:crypto';

const apiUrl = (process.env.TRACEPILOT_API_URL || 'http://127.0.0.1:4100').replace(/\/+$/, '');
const ingestKey = process.env.TRACEPILOT_INGEST_KEY || '';
const mode = (process.argv[2] || 'normal').toLowerCase();

if (!ingestKey) {
  console.error('Missing TRACEPILOT_INGEST_KEY environment variable.');
  console.error('Generate a credential on a service page and export it before running.');
  process.exit(1);
}

function rid(prefix) {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

function buildScenarioEvents(scenario) {
  const now = Date.now();
  const reqId = rid('req');
  const traceId = rid('trace');

  if (scenario === 'warnings') {
    return [
      {
        eventId: `evt-${crypto.randomUUID()}`,
        timestamp: new Date(now - 2000).toISOString(),
        level: 'WARN',
        message: 'Database connection pool utilization reached 85%',
        source: 'db-pool',
        requestId: reqId,
        traceId,
        metadata: { activeConnections: 17, maxConnections: 20 },
      },
      {
        eventId: `evt-${crypto.randomUUID()}`,
        timestamp: new Date(now - 1000).toISOString(),
        level: 'WARN',
        message: 'Slow database query detected on orders table',
        source: 'orders-repository',
        requestId: reqId,
        traceId,
        httpMethod: 'GET',
        httpRoute: '/api/orders',
        durationMs: 1420,
        metadata: { rowsReturned: 500, thresholdMs: 500 },
      },
    ];
  }

  if (scenario === 'errors' || scenario === 'dependency-failure') {
    return [
      {
        eventId: `evt-${crypto.randomUUID()}`,
        timestamp: new Date(now - 3000).toISOString(),
        level: 'INFO',
        message: 'Incoming checkout request received',
        source: 'http-gateway',
        requestId: reqId,
        traceId,
        httpMethod: 'POST',
        httpRoute: '/api/checkout',
      },
      {
        eventId: `evt-${crypto.randomUUID()}`,
        timestamp: new Date(now - 1500).toISOString(),
        level: 'WARN',
        message: 'Upstream payment gateway latency elevated',
        source: 'payment-client',
        requestId: reqId,
        traceId,
        httpMethod: 'POST',
        httpRoute: '/api/payments/authorize',
        durationMs: 2850,
        metadata: { attempt: 2, maxAttempts: 3 },
      },
      {
        eventId: `evt-${crypto.randomUUID()}`,
        timestamp: new Date(now).toISOString(),
        level: 'ERROR',
        message:
          scenario === 'dependency-failure'
            ? 'Database connection timed out while fetching orders'
            : 'Checkout failed with HTTP 500 internal server error',
        source: scenario === 'dependency-failure' ? 'database-service' : 'checkout-service',
        requestId: reqId,
        traceId,
        httpMethod: 'POST',
        httpRoute: scenario === 'dependency-failure' ? '/api/orders' : '/api/checkout',
        httpStatusCode: scenario === 'dependency-failure' ? 503 : 500,
        durationMs: 3200,
        errorType:
          scenario === 'dependency-failure' ? 'DatabaseTimeoutError' : 'InternalServerError',
        stackTrace:
          'DatabaseTimeoutError: Connection terminated due to timeout\n    at Pool.query (pg/pool.js:120:11)\n    at fetchOrders (orders.service.js:48:24)',
        metadata: { operation: 'fetchOrders', retryCount: 3 },
      },
    ];
  }

  if (scenario === 'recovery') {
    return [
      {
        eventId: `evt-${crypto.randomUUID()}`,
        timestamp: new Date(now - 500).toISOString(),
        level: 'INFO',
        message: 'Upstream dependency health restored; circuit breaker closed',
        source: 'circuit-breaker',
        requestId: reqId,
        traceId,
        metadata: { dependency: 'orders-db', previousState: 'OPEN', nextState: 'CLOSED' },
      },
      {
        eventId: `evt-${crypto.randomUUID()}`,
        timestamp: new Date(now).toISOString(),
        level: 'INFO',
        message: 'GET /api/orders completed successfully',
        source: 'http-gateway',
        requestId: reqId,
        traceId,
        httpMethod: 'GET',
        httpRoute: '/api/orders',
        httpStatusCode: 200,
        durationMs: 42,
      },
    ];
  }

  if (scenario === 'seed') {
    const events = [];
    const templates = [
      {
        level: 'DEBUG',
        source: 'cache-client',
        msg: 'Cache lookup hit for session metadata',
        dur: 4,
      },
      {
        level: 'INFO',
        source: 'http-gateway',
        msg: 'GET /api/orders completed',
        method: 'GET',
        route: '/api/orders',
        status: 200,
        dur: 48,
      },
      {
        level: 'INFO',
        source: 'auth-service',
        msg: 'Synthetic user login verified successfully',
        method: 'POST',
        route: '/api/auth/login',
        status: 200,
        dur: 96,
      },
      {
        level: 'WARN',
        source: 'db-pool',
        msg: 'Slow database query exceeded 500ms budget',
        method: 'GET',
        route: '/api/reports',
        status: 200,
        dur: 820,
      },
      {
        level: 'WARN',
        source: 'http-gateway',
        msg: 'Resource not found on GET /api/v1/items/missing',
        method: 'GET',
        route: '/api/v1/items/missing',
        status: 404,
        dur: 19,
      },
      {
        level: 'ERROR',
        source: 'database-service',
        msg: 'Database connection timed out during fetchOrders',
        method: 'GET',
        route: '/api/orders',
        status: 503,
        dur: 3200,
        errorType: 'DatabaseTimeoutError',
      },
    ];
    for (let i = 0; i < 36; i++) {
      const minutesAgo = Math.floor((i / 36) * 52);
      const t = templates[i % templates.length];
      const corrReq = rid('req');
      const corrTrace = rid('trace');
      events.push({
        eventId: `seed-${Date.now()}-${i}`,
        timestamp: new Date(now - minutesAgo * 60_000 - (i % 5) * 1000).toISOString(),
        level: t.level,
        message: t.msg,
        source: t.source,
        requestId: corrReq,
        traceId: corrTrace,
        httpMethod: t.method ?? null,
        httpRoute: t.route ?? null,
        httpStatusCode: t.status ?? null,
        durationMs: t.dur,
        errorType: t.errorType ?? null,
        metadata: { operation: t.source, synthetic: true, batchIndex: i },
      });
    }
    return events;
  }

  return [
    {
      eventId: `evt-${crypto.randomUUID()}`,
      timestamp: new Date(now).toISOString(),
      level: 'INFO',
      message: 'GET /health completed normally',
      source: 'http-gateway',
      requestId: reqId,
      traceId,
      httpMethod: 'GET',
      httpRoute: '/health',
      httpStatusCode: 200,
      durationMs: 12,
    },
  ];
}

async function main() {
  const events = buildScenarioEvents(mode);
  const res = await fetch(`${apiUrl}/api/v1/ingest/logs`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-TracePilot-Key': ingestKey,
    },
    body: JSON.stringify({ events }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`Ingestion failed (${res.status}):`, JSON.stringify(body));
    process.exit(1);
  }
  console.log(`Submitted ${mode} scenario:`, JSON.stringify(body));
}

main().catch((err) => {
  console.error('Demo log producer error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
