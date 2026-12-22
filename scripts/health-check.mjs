import { loadRootEnv } from './load-env.mjs';

loadRootEnv();

const apiUrl = (
  process.env.API_BASE_URL || `http://127.0.0.1:${process.env.API_PORT || 4100}`
).replace(/\/+$/, '');
const aiUrl = (
  process.env.AI_SERVICE_URL || `http://127.0.0.1:${process.env.AI_SERVICE_PORT || 8100}`
).replace(/\/+$/, '');
const webUrl = (
  process.env.APP_BASE_URL || `http://127.0.0.1:${process.env.WEB_PORT || 5174}`
).replace(/\/+$/, '');
const timeoutMs = 4000;

async function fetchWithTimeout(url) {
  const start = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    const latencyMs = Math.round(performance.now() - start);
    const contentType = res.headers.get('content-type') || '';
    const body = contentType.includes('application/json') ? await res.json() : null;
    return { ok: res.ok, status: res.status, latencyMs, body, error: null };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Math.round(performance.now() - start),
      body: null,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function formatRow(name, required, status, detail, latencyMs) {
  const reqTag = required ? 'required' : 'optional';
  const timeText = typeof latencyMs === 'number' ? `${latencyMs}ms` : latencyMs;
  return `${name.padEnd(22)} ${reqTag.padEnd(10)} ${status.padEnd(12)} ${timeText.padEnd(8)} ${detail}`;
}

async function main() {
  console.log('\nTracePilot AI — Health Verification Summary');
  console.log('--------------------------------------------------------------------------------');
  console.log(
    `${'CHECK'.padEnd(22)} ${'TYPE'.padEnd(10)} ${'STATUS'.padEnd(12)} ${'TIME'.padEnd(8)} DETAIL`,
  );
  console.log('--------------------------------------------------------------------------------');

  let requiredFailed = false;

  // 1. API Liveness
  const apiLive = await fetchWithTimeout(`${apiUrl}/healthz`);
  if (apiLive.ok) {
    console.log(formatRow('API /healthz', true, 'UP', apiUrl, apiLive.latencyMs));
  } else {
    requiredFailed = true;
    console.log(
      formatRow(
        'API /healthz',
        true,
        'DOWN',
        apiLive.error || `HTTP ${apiLive.status}`,
        apiLive.latencyMs,
      ),
    );
  }

  // 2. API Readiness (Postgres, pgvector, Redis, optional AI)
  const apiReady = await fetchWithTimeout(`${apiUrl}/readyz`);
  if (apiReady.body && apiReady.body.dependencies) {
    const d = apiReady.body.dependencies;
    for (const [key, label] of [
      ['postgresql', 'PostgreSQL'],
      ['pgvector', 'pgvector'],
      ['redis', 'Redis'],
      ['aiService', 'AI (via API)'],
    ]) {
      const check = d[key];
      if (!check) continue;
      const isUp = check.status === 'up';
      if (check.required && !isUp) requiredFailed = true;
      const detail = check.version ? `v${check.version}` : check.message || '';
      console.log(
        formatRow(
          label,
          Boolean(check.required),
          String(check.status).toUpperCase(),
          detail,
          check.latencyMs ?? 0,
        ),
      );
    }
    if (!apiReady.ok) {
      requiredFailed = true;
    }
  } else {
    requiredFailed = true;
    console.log(
      formatRow(
        'API /readyz',
        true,
        'DOWN',
        apiReady.error || `HTTP ${apiReady.status}`,
        apiReady.latencyMs,
      ),
    );
  }

  // 3. Direct FastAPI Liveness (Optional)
  const aiLive = await fetchWithTimeout(`${aiUrl}/healthz`);
  console.log(
    formatRow(
      'FastAPI /healthz',
      false,
      aiLive.ok ? 'UP' : 'UNAVAILABLE',
      aiLive.ok ? aiUrl : aiLive.error || `HTTP ${aiLive.status}`,
      aiLive.latencyMs,
    ),
  );

  // 4. Frontend Accessibility
  const webCheck = await fetchWithTimeout(webUrl);
  if (!webCheck.ok) {
    requiredFailed = true;
  }
  console.log(
    formatRow(
      'Web Frontend',
      true,
      webCheck.ok ? 'UP' : 'DOWN',
      webCheck.ok ? webUrl : webCheck.error || `HTTP ${webCheck.status}`,
      webCheck.latencyMs,
    ),
  );

  console.log('--------------------------------------------------------------------------------');
  if (requiredFailed) {
    console.log('RESULT: FAIL — One or more required services are unavailable.\n');
    process.exit(1);
  }
  console.log('RESULT: PASS — All required services are healthy.\n');
}

main().catch((err) => {
  console.error(`Health script error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
