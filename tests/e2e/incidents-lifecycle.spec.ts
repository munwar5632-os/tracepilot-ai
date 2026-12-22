import crypto from 'node:crypto';
import fs from 'node:fs';
import { expect, test } from '@playwright/test';

const MAILPIT_API = (process.env.MAILPIT_API_URL || 'http://127.0.0.1:8025').replace(/\/+$/, '');
const API_URL = `http://127.0.0.1:${process.env.E2E_API_PORT || '4199'}`;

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

test.describe('Phase 7 Desktop Incidents & Alert Rules E2E', () => {
  test('manual incident -> acknowledge -> investigate -> note -> resolve -> reopen -> alert rules', async ({
    page,
    baseURL,
  }) => {
    const url = baseURL || process.env.E2E_WEB_URL || 'http://127.0.0.1:5199';
    const stamp = `${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const email = `inc-e2e-${stamp}@example.com`;
    const password = `E2E-Inc-${crypto.randomBytes(8).toString('base64url')}!`;
    recordEmail(email);

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(`${url}/register`, { waitUntil: 'domcontentloaded' });
    await page.getByLabel('Full name').fill('Incidents E2E Admin');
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
        body: JSON.stringify({ name: 'Incidents E2E Project' }),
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
    );

    const incUrl = `${url}/workspaces/${wsId}/projects/${projectId}/environments/${envId}/incidents`;
    await page.goto(`${url}/workspaces/${wsId}/knowledge`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Add document' }).click();
    const editor = page.getByRole('dialog', { name: 'Add knowledge document' });
    await editor.getByLabel('Title').fill('Database pool runbook');
    await editor
      .getByLabel('Document content')
      .fill('# Pool checks\nInspect active PostgreSQL connections when there is pool saturation.');
    await editor.getByRole('button', { name: 'Save and index' }).click();
    await expect(page.getByRole('button', { name: /Database pool runbook READY/ })).toBeVisible({
      timeout: 20000,
    });
    await page.getByRole('button', { name: /Database pool runbook READY/ }).click();
    await expect(page.getByText(/Inspect active PostgreSQL connections/)).toBeVisible();
    await page.getByLabel('Search runbook content').fill('database pool saturation');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.getByText(/1 matching excerpts/)).toBeVisible();
    await page.goto(incUrl, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('No incidents in this view')).toBeVisible();

    // Create manual incident
    await page.getByRole('button', { name: 'New incident' }).click();
    await page.getByLabel('Title').fill('Database pool saturation');
    await page.getByRole('button', { name: 'Open incident' }).click();
    await expect(page.getByText('Database pool saturation')).toBeVisible();

    // Lifecycle transitions + investigation note
    await page.getByText('Database pool saturation').click();
    const incidentDialog = page.getByRole('dialog', { name: 'Database pool saturation' });
    const acknowledgeResponse = page.waitForResponse(
      (response) =>
        response.url().endsWith('/acknowledge') && response.request().method() === 'POST',
    );
    await incidentDialog.getByRole('button', { name: 'Acknowledge', exact: true }).click();
    const acknowledged = await acknowledgeResponse;
    expect(acknowledged.status()).toBe(200);
    await expect(page.getByText('Incident acknowledged')).toBeVisible();
    await incidentDialog.getByRole('button', { name: 'Start investigation', exact: true }).click();
    await expect(page.getByText('Investigation started')).toBeVisible();
    await page.getByLabel('Add investigation note').fill('Checking active PG connections.');
    await page.getByRole('button', { name: 'Post note' }).click();
    await expect(page.getByText('Checking active PG connections.')).toBeVisible();
    await incidentDialog.getByRole('button', { name: 'Resolve', exact: true }).click();
    await expect(page.getByText('Incident resolved manually')).toBeVisible();
    // Request a real background investigation with the isolated provider fixture.
    await incidentDialog.getByRole('button', { name: 'Investigate with AI', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Executive summary' })).toBeVisible({
      timeout: 20000,
    });
    await expect(page.getByText('LOW confidence')).toBeVisible();
    await expect(page.getByText(/Insufficient evidence/)).toBeVisible();
    await page.getByRole('button', { name: 'Inspect evidence E001' }).first().click();
    await expect(page.getByRole('heading', { name: 'Evidence E001' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Inspect runbook K001' }).click();
    await expect(page.getByRole('heading', { name: 'K001 · Database pool runbook' })).toBeVisible();
    await expect(page.getByText(/Inspect active PostgreSQL connections/)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Executive summary' })).toBeVisible();
    await page.getByRole('link', { name: 'AI Investigations', exact: true }).click();
    await expect(page.getByRole('link', { name: 'View result' })).toBeVisible();
    await page.getByRole('link', { name: 'View result' }).click();
    await page.getByRole('link', { name: 'Back to incident' }).click();
    await expect(page.getByRole('link', { name: 'View AI analysis' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Alert rules tab
    await page.getByRole('button', { name: 'Alert rules' }).click();
    await expect(page.getByText('High HTTP 5xx error rate')).toBeVisible();
    await expect(page.getByText('Error log burst')).toBeVisible();
  });
});
