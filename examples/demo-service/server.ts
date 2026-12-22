import http from 'node:http';

type DemoMode = 'healthy' | 'unhealthy' | 'slow';

const RAW_MODE = (process.env.DEMO_MODE || 'healthy').trim().toLowerCase();
const DEMO_MODE: DemoMode = RAW_MODE === 'unhealthy' || RAW_MODE === 'slow' ? RAW_MODE : 'healthy';

const DEMO_HOST = process.env.DEMO_HOST || '127.0.0.1';
const DEMO_PORT = Number(process.env.DEMO_PORT || 4200);
const DEMO_SLOW_DELAY_MS = Math.min(
  30_000,
  Math.max(100, Number(process.env.DEMO_SLOW_DELAY_MS || 3500)),
);

if (DEMO_HOST !== '127.0.0.1' && DEMO_HOST !== 'localhost' && DEMO_HOST !== '::1') {
  throw new Error(
    `TracePilot demo-service is restricted to loopback hosts only (received ${DEMO_HOST}).`,
  );
}

function sendJson(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  statusCode: number,
  payload: Record<string, unknown>,
) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

const server = http.createServer((req, res) => {
  const method = req.method ?? 'GET';
  const pathname = (req.url ?? '/').split('?')[0];

  if (
    (method === 'GET' || method === 'HEAD') &&
    (pathname === '/health' || pathname === '/readyz')
  ) {
    const respond = () => {
      if (res.writableEnded || res.destroyed) return;
      if (DEMO_MODE === 'unhealthy') {
        sendJson(req, res, 503, {
          service: 'tracepilot-demo-service',
          status: 'unhealthy',
          mode: DEMO_MODE,
          endpoint: pathname,
          timestamp: new Date().toISOString(),
        });
        return;
      }

      sendJson(req, res, 200, {
        service: 'tracepilot-demo-service',
        status: 'ok',
        mode: DEMO_MODE,
        endpoint: pathname,
        ...(DEMO_MODE === 'slow' ? { delayMs: DEMO_SLOW_DELAY_MS } : {}),
        timestamp: new Date().toISOString(),
      });
    };

    if (DEMO_MODE === 'slow') {
      const timer = setTimeout(respond, DEMO_SLOW_DELAY_MS);
      req.on('close', () => clearTimeout(timer));
      return;
    }

    respond();
    return;
  }

  sendJson(req, res, 404, {
    service: 'tracepilot-demo-service',
    status: 'not_found',
  });
});

server.listen(DEMO_PORT, DEMO_HOST, () => {
  process.stdout.write(
    `TracePilot Demo Service listening at http://${DEMO_HOST}:${DEMO_PORT} (mode=${DEMO_MODE}${DEMO_MODE === 'slow' ? `, delayMs=${DEMO_SLOW_DELAY_MS}` : ''})\n`,
  );
});

const shutdown = (signal: string) => {
  process.stdout.write(`TracePilot Demo Service shutting down (${signal})...\n`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
