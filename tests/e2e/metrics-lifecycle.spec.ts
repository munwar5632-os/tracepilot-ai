import crypto from 'node:crypto';
import fs from 'node:fs';
import { expect, test } from '@playwright/test';

const MAILPIT_API = (process.env.MAILPIT_API_URL || 'http://127.0.0.1:8025').replace(/\/+$/, '');
const API_URL = `http://127.0.0.1:${process.env.E2E_API_PORT || '4199'}`;
const DEFAULT_BOUNDS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000];

function recordEmail(email: string) {
  if (!process.env.E2E_STATE_FILE) return;
  let emails: string[] = [];
  if (fs.existsSync(process.env.E2E_STATE_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(process.env.E2E_STATE_FILE, 'utf8')) as {
        emails?: string[];
      };
      if (Array.isArray(parsed.emails)) emails = parsed.emails;
    } catch {
      // ignore
    }
  }
  fs.writeFileSync(
    process.env.E2E_STATE_FILE,
    JSON.stringify({ emails: Array.from(new Set([...emails, email])), createdMailIds: [] }),
    'utf8',
  );
}

async function waitForMailpitVerifyLink(recipient: string, timeoutMs = 20_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT_API}/api/v1/search?query=${encodeURIComponent(recipient)}`);
    if (res.ok) {
      const data = (await res.json()) as {
        messages?: Array<{ ID: string; Subject: string }>;
      };
      const match = (data.messages ?? []).find((m) => m.Subject.toLowerCase().includes('verify'));
      if (match) {
        const detail = (await (
          await fetch(`${MAILPIT_API}/api/v1/message/${match.ID}`)
        ).json()) as { Text?: string; HTML?: string };
        const combined = `${detail.Text ?? ''}\n${detail.HTML ?? ''}`;
        const m = combined.match(/\/verify-email#token=([A-Za-z0-9_-]{20,})/);
        if (m?.[1]) return `/verify-email#token=${m[1]}`;
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for Mailpit verification email for ${recipient}`);
}

test.describe('Phase 6 Desktop Metrics E2E', () => {
  test('credential with metrics:write -> ingest real intervals -> charts -> pause/resume -> related logs -> revoke', async ({
    page,
    baseURL,
  }) => {
    const url = baseURL || process.env.E2E_WEB_URL || 'http://127.0.0.1:5199';
    const stamp = `${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const email = `metrics-e2e-${stamp}@example.com`;
    const password = `E2E-Met-${crypto.randomBytes(8).toString('base64url')}!`;
    recordEmail(email);

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(`${url}/register`, { waitUntil: 'domcontentloaded' });
    await page.getByLabel('Full name').fill('Metrics E2E Admin');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Confirm password').fill(password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

    const verifyPath = await waitForMailpitVerifyLink(email);
    await page.goto(`${url}${verifyPath}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Confirm email address' }).click();
    await expect(page.getByText('Email verified')).toBeVisible();

    await page.goto(`${url}/login`, { waitUntil: 'domcontentloaded' });
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByTestId('workspace-switcher-trigger')).toBeVisible();

    const loginRes = await fetch(`${API_URL}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: url, 'X-TracePilot-CSRF': '1' },
      body: JSON.stringify({ email, password }),
    });
    const token = ((await loginRes.json()) as { data: { accessToken: string } }).data.accessToken;
    const wsId = (
      (await (
        await fetch(`${API_URL}/api/v1/workspaces?limit=10`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).json()) as { data: Array<{ id: string }> }
    ).data[0]!.id;
    const projJson = (await (
      await fetch(`${API_URL}/api/v1/workspaces/${wsId}/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Metrics E2E Project' }),
      })
    ).json()) as { data: { id?: string; project?: { id: string } } };
    const projectId = projJson.data.project?.id ?? projJson.data.id!;
    const envId = (
      (await (
        await fetch(`${API_URL}/api/v1/workspaces/${wsId}/projects/${projectId}/environments`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).json()) as { data: Array<{ id: string }> }
    ).data[0]!.id;
    const serviceId = (
      (await (
        await fetch(
          `${API_URL}/api/v1/workspaces/${wsId}/projects/${projectId}/environments/${envId}/services`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
              name: 'Checkout API',
              serviceType: 'HTTP_API',
              targetUrl: 'http://127.0.0.1:4200/health',
              httpMethod: 'GET',
              expectedStatusCode: 200,
              checkIntervalSeconds: 30,
              timeoutMs: 3000,
              failureThreshold: 2,
              recoveryThreshold: 2,
            }),
          },
        )
      ).json()) as { data: { service: { id: string } } }
    ).data.service.id;

    const credData = (
      (await (
        await fetch(
          `${API_URL}/api/v1/workspaces/${wsId}/projects/${projectId}/environments/${envId}/services/${serviceId}/ingestion-credentials`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
              name: 'Metrics Reporter',
              scopes: ['logs:write', 'metrics:write'],
            }),
          },
        )
      ).json()) as { data: { secret: string; credential: { id: string } } }
    ).data;

    // 1. Open empty Metrics dashboard
    const metricsUrl = `${url}/workspaces/${wsId}/projects/${projectId}/environments/${envId}/metrics`;
    await page.goto(metricsUrl, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('No application metrics reported yet')).toBeVisible();

    // 2. Submit real metric interval & verify live dashboard update
    const end = new Date();
    const start = new Date(end.getTime() - 10_000);
    const counts = new Array<number>(DEFAULT_BOUNDS.length + 1).fill(0);
    counts[2] = 18;
    counts[6] = 2;
    const ingRes = await fetch(`${API_URL}/api/v1/ingest/metrics`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TracePilot-Key': credData.secret },
      body: JSON.stringify({
        eventId: `e2e-met-${stamp}`,
        instanceId: 'checkout-1',
        intervalStart: start.toISOString(),
        intervalEnd: end.toISOString(),
        totalRequests: 20,
        successfulRequests: 18,
        failedRequests: 2,
        status1xx: 0,
        status2xx: 18,
        status3xx: 0,
        status4xx: 1,
        status5xx: 1,
        durationSumMs: 920,
        durationCount: 20,
        durationMinMs: 12,
        durationMaxMs: 410,
        histogramBoundsMs: DEFAULT_BOUNDS,
        histogramCounts: counts,
        cpuPercent: 14.5,
        cpuCoreCount: 4,
        memoryRssBytes: 112_000_000,
        memoryHeapUsedBytes: 48_000_000,
        memoryHeapTotalBytes: 72_000_000,
        processUptimeSeconds: 180,
      }),
    });
    expect(ingRes.status).toBe(202);

    await expect(page.getByText('Request throughput')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('5%').first()).toBeVisible();

    // 3. Pause / Resume & navigate to related logs
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
    await page.getByRole('button', { name: 'Resume' }).click();
    await page.getByRole('link', { name: 'Related logs' }).click();
    await expect(page.getByRole('heading', { name: 'Live Logs' })).toBeVisible();

    // 4. Revoke credential & confirm subsequent ingestion rejected (401)
    await fetch(
      `${API_URL}/api/v1/workspaces/${wsId}/projects/${projectId}/environments/${envId}/services/${serviceId}/ingestion-credentials/${credData.credential.id}/revoke`,
      { method: 'POST', headers: { Authorization: `Bearer ${token}` } },
    );
    const rej = await fetch(`${API_URL}/api/v1/ingest/metrics`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TracePilot-Key': credData.secret },
      body: JSON.stringify({
        eventId: `e2e-met-rej-${stamp}`,
        instanceId: 'checkout-1',
        intervalStart: start.toISOString(),
        intervalEnd: end.toISOString(),
        totalRequests: 0,
        successfulRequests: 0,
        failedRequests: 0,
        durationSumMs: 0,
        durationCount: 0,
        histogramBoundsMs: DEFAULT_BOUNDS,
        histogramCounts: new Array<number>(DEFAULT_BOUNDS.length + 1).fill(0),
      }),
    });
    expect(rej.status).toBe(401);
  });
});
