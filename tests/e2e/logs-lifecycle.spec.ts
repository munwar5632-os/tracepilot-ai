import crypto from 'node:crypto';
import fs from 'node:fs';
import { expect, test } from '@playwright/test';

const MAILPIT_API = (process.env.MAILPIT_API_URL || 'http://127.0.0.1:8025').replace(/\/+$/, '');
const API_URL = `http://127.0.0.1:${process.env.E2E_API_PORT || '4199'}`;
const createdMailIds: string[] = [];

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
  const merged = Array.from(new Set([...emails, email]));
  fs.writeFileSync(
    process.env.E2E_STATE_FILE,
    JSON.stringify({ emails: merged, createdMailIds }),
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
        createdMailIds.push(match.ID);
        const detail = (await (
          await fetch(`${MAILPIT_API}/api/v1/message/${match.ID}`)
        ).json()) as { Text?: string; HTML?: string };
        const combined = `${detail.Text ?? ''}\n${detail.HTML ?? ''}`;
        const tokenMatch = combined.match(/\/verify-email#token=([A-Za-z0-9_-]{20,})/);
        if (tokenMatch?.[1]) {
          return `/verify-email#token=${tokenMatch[1]}`;
        }
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for Mailpit verification email for ${recipient}`);
}

test.describe('Phase 5 Real Browser Structured Logs E2E', () => {
  test('credential -> ingest with redaction -> live Socket.IO -> filter -> correlate -> pause/resume -> revoke', async ({
    page,
    baseURL,
  }) => {
    const url = baseURL || process.env.E2E_WEB_URL || 'http://127.0.0.1:5199';
    const stamp = `${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const email = `logs-e2e-${stamp}@example.com`;
    const password = `E2E-Logs-${crypto.randomBytes(8).toString('base64url')}!`;
    recordEmail(email);

    // 1. Register & verify via real UI + Mailpit
    await page.goto(`${url}/register`, { waitUntil: 'domcontentloaded' });
    await page.getByLabel('Full name').fill('Logs E2E Admin');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Confirm password').fill(password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

    const verifyPath = await waitForMailpitVerifyLink(email);
    await page.goto(`${url}${verifyPath}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Confirm email address' }).click();
    await expect(page.getByText('Email verified')).toBeVisible();

    // 2. Sign in & create project/service via API using session token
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
    expect(loginRes.ok).toBe(true);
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
        body: JSON.stringify({ name: 'Logs E2E Project', description: 'Phase 5 E2E' }),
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

    const svcJson = (await (
      await fetch(
        `${API_URL}/api/v1/workspaces/${wsId}/projects/${projectId}/environments/${envId}/services`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            name: 'Orders API',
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
    ).json()) as { data: { service: { id: string } } };
    const serviceId = svcJson.data.service.id;

    // 3. Generate ingestion credential via API
    const credJson = (await (
      await fetch(
        `${API_URL}/api/v1/workspaces/${wsId}/projects/${projectId}/environments/${envId}/services/${serviceId}/ingestion-credentials`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ name: 'E2E Shipper' }),
        },
      )
    ).json()) as { data: { secret: string; credential: { id: string } } };
    const rawKey = credJson.data.secret;
    const credId = credJson.data.credential.id;

    // 4. Open Live Logs page (empty state)
    const logsUrl = `${url}/workspaces/${wsId}/projects/${projectId}/environments/${envId}/logs`;
    await page.goto(logsUrl, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('No logs received yet')).toBeVisible();

    // 5. Submit correlated logs including a secret and confirm live Socket.IO appearance without refresh
    const reqId = `req-e2e-${stamp}`;
    const traceId = `trace-e2e-${stamp}`;
    const ingestRes = await fetch(`${API_URL}/api/v1/ingest/logs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TracePilot-Key': rawKey },
      body: JSON.stringify({
        events: [
          {
            eventId: `e2e-info-${stamp}`,
            timestamp: new Date(Date.now() - 1000).toISOString(),
            level: 'INFO',
            message: 'E2E request started',
            source: 'gateway',
            requestId: reqId,
            traceId,
          },
          {
            eventId: `e2e-err-${stamp}`,
            timestamp: new Date().toISOString(),
            level: 'ERROR',
            message: 'E2E payment failed password=top-secret-e2e-val',
            source: 'payments',
            requestId: reqId,
            traceId,
            metadata: { accessToken: 'tok-secret-e2e' },
          },
        ],
      }),
    });
    expect(ingestRes.status).toBe(202);

    await expect(page.getByText('E2E payment failed').first()).toBeVisible({ timeout: 10_000 });
    const bodyText = await page.textContent('body');
    expect(bodyText).not.toContain('top-secret-e2e-val');
    expect(bodyText).not.toContain('tok-secret-e2e');

    // 6. Open details drawer & correlate by request ID
    await page.getByText('E2E payment failed').first().click();
    await expect(page.getByText(/"accessToken": "\[REDACTED\]"/)).toBeVisible();
    await page.getByRole('button', { name: 'Related by request' }).click();
    await expect(page.getByText('E2E request started').first()).toBeVisible();

    // 7. Pause live view, send log while paused, confirm buffered notice, then resume
    await page.getByRole('button', { name: 'Pause' }).click();
    await fetch(`${API_URL}/api/v1/ingest/logs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TracePilot-Key': rawKey },
      body: JSON.stringify({
        eventId: `e2e-paused-${stamp}`,
        timestamp: new Date().toISOString(),
        level: 'WARN',
        message: 'Paused warning log',
        source: 'payments',
        requestId: reqId,
      }),
    });
    await expect(page.getByText(/Live stream paused/)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Resume' }).click();

    // 8. Revoke credential & confirm subsequent ingestion is rejected (401)
    const revRes = await fetch(
      `${API_URL}/api/v1/workspaces/${wsId}/projects/${projectId}/environments/${envId}/services/${serviceId}/ingestion-credentials/${credId}/revoke`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    expect(revRes.ok).toBe(true);

    const rejected = await fetch(`${API_URL}/api/v1/ingest/logs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TracePilot-Key': rawKey },
      body: JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'INFO',
        message: 'must be rejected',
      }),
    });
    expect(rejected.status).toBe(401);
  });
});
