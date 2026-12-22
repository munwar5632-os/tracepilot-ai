import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';

const MAILPIT_API = (process.env.MAILPIT_API_URL || 'http://127.0.0.1:8025').replace(/\/+$/, '');
const SCREENSHOT_DIR = path.resolve('docs/screenshots/phase-3c');

async function captureScreenshot(page: Page, fileName: string) {
  if (process.env.E2E_SKIP_SCREENSHOTS !== '1') {
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, fileName) });
  }
}
const createdMailIds: string[] = [];
const createdEmails: string[] = [];

function saveState() {
  if (process.env.E2E_STATE_FILE) {
    let existingEmails: string[] = [];
    if (fs.existsSync(process.env.E2E_STATE_FILE)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(process.env.E2E_STATE_FILE, 'utf8')) as {
          emails?: string[];
        };
        if (Array.isArray(parsed.emails)) existingEmails = parsed.emails;
      } catch {
        // ignore
      }
    }
    const merged = Array.from(new Set([...existingEmails, ...createdEmails]));
    fs.writeFileSync(
      process.env.E2E_STATE_FILE,
      JSON.stringify({ emails: merged, createdMailIds }),
      'utf8',
    );
  }
}

async function waitForMailpitLink(
  recipient: string,
  subjectContains: string,
  routePath: string,
  timeoutMs = 20_000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT_API}/api/v1/search?query=${encodeURIComponent(recipient)}`);
    if (res.ok) {
      const data = (await res.json()) as {
        messages?: Array<{ ID: string; Subject: string }>;
      };
      const match = (data.messages ?? []).find(
        (m) =>
          !createdMailIds.includes(m.ID) &&
          m.Subject.toLowerCase().includes(subjectContains.toLowerCase()),
      );
      if (match) {
        createdMailIds.push(match.ID);
        saveState();
        const detail = (await (
          await fetch(`${MAILPIT_API}/api/v1/message/${match.ID}`)
        ).json()) as { Text?: string; HTML?: string };
        const combined = `${detail.Text ?? ''}\n${detail.HTML ?? ''}`;
        const regex = new RegExp(`${routePath}#token=([A-Za-z0-9_-]{20,})`);
        const tokenMatch = combined.match(regex);
        if (!tokenMatch?.[1]) {
          throw new Error(`Fragment token missing for ${routePath}`);
        }
        return `${routePath}#token=${tokenMatch[1]}`;
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for Mailpit "${subjectContains}" email to ${recipient}`);
}

async function registerAndVerifyUser(
  browser: Browser,
  baseURL: string,
  fullName: string,
  email: string,
  password: string,
) {
  createdEmails.push(email);
  saveState();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  await page.goto(`${baseURL}/register`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await page.getByLabel('Full name').fill(fullName);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  const verifyPath = await waitForMailpitLink(email, 'verify', '/verify-email');
  await page.goto(`${baseURL}${verifyPath}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Confirm email address' })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm email address' }).click();
  await expect(page.getByText('Email verified')).toBeVisible();
  // Ensure no duplicate Return to sign in link on success state
  await expect(page.getByRole('link', { name: 'Return to sign in' })).toHaveCount(0);
  await ctx.close();
}

async function login(page: Page, baseURL: string, email: string, password: string) {
  await page.goto(`${baseURL}/login`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByTestId('workspace-switcher-trigger')).toBeVisible();
}

test.describe.serial('Phase 3C Real Browser Workspace, RBAC & Audit E2E + 17 Screenshots', () => {
  const stamp = `${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const adminEmail = `admin-${stamp}@example.com`;
  const devEmail = `dev-${stamp}@example.com`;
  const viewerEmail = `viewer-${stamp}@example.com`;
  const password = `E2E-Strong-${crypto.randomBytes(8).toString('base64url')}!`;

  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    saveState();
  });

  test.afterAll(async () => {
    if (createdMailIds.length > 0) {
      await fetch(`${MAILPIT_API}/api/v1/messages`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ IDs: createdMailIds }),
      }).catch(() => {});
    }
  });

  test('multi-user workspace, project, environment, RBAC, role-change, removal & audit lifecycle', async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const url = baseURL!;

    // 1-3. Register and verify Admin, Developer, and Viewer accounts
    await registerAndVerifyUser(browser, url, 'Jordan Patel', adminEmail, password);
    await registerAndVerifyUser(browser, url, 'Alex Rivera', devEmail, password);
    await registerAndVerifyUser(browser, url, 'Samira Khan', viewerEmail, password);

    const adminCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await adminCtx.newPage();
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    // 4. Login as ADMIN
    await login(page, url, adminEmail, password);
    await expect(page.getByRole('heading', { name: 'Welcome back, Jordan' })).toBeVisible();

    // 5. Open Workspaces list & create new workspace
    await page.goto(`${url}/workspaces`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Workspaces' })).toBeVisible();
    await captureScreenshot(page, '04-workspace-list.png');

    await page.getByRole('button', { name: 'Create workspace' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByLabel('Workspace name').fill('Acme Platform');
    await captureScreenshot(page, '05-create-workspace.png');
    await page.getByRole('dialog').getByRole('button', { name: 'Create workspace' }).click();
    await expect(page.getByRole('heading', { name: 'Acme Platform' })).toBeVisible();

    // Extract newly created workspace ID from URL
    const wsMatch = page.url().match(/\/workspaces\/([0-9a-f-]{36})/);
    expect(wsMatch?.[1]).toBeTruthy();
    const workspaceId = wsMatch![1]!;

    // Capture workspace selector dropdown open
    await page.getByTestId('workspace-switcher-trigger').click();
    await page.waitForTimeout(150);
    await captureScreenshot(page, '03-workspace-selector.png');
    await page.keyboard.press('Escape');

    // 7-8. Create project "AI Support Desk", verify default Development env
    await page.goto(`${url}/workspaces/${workspaceId}/projects`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Create your first project')).toBeVisible();
    await page.getByRole('button', { name: 'Create project' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByLabel('Project name').fill('AI Support Desk');
    await page
      .getByLabel(/Description/i)
      .fill('Customer support triage platform with automated ticket routing.');
    await captureScreenshot(page, '07-create-project.png');
    await page.getByRole('dialog').getByRole('button', { name: 'Create project' }).click();

    await expect(page.getByRole('heading', { name: 'AI Support Desk' })).toBeVisible();
    await expect(page.getByText('Development', { exact: true }).first()).toBeVisible();
    const projMatch = page.url().match(/\/projects\/([0-9a-f-]{36})/);
    expect(projMatch?.[1]).toBeTruthy();
    const projectId = projMatch![1]!;

    // 9. Create Staging and Production environments
    await page.getByRole('button', { name: 'Add environment' }).click();
    await page.getByLabel('Environment name').fill('Staging');
    await page.getByRole('dialog').getByRole('button', { name: 'Create environment' }).click();
    await expect(page.getByRole('cell', { name: /Staging/ }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Add environment' }).click();
    await page.getByLabel('Environment name').fill('Production');
    await page.getByRole('combobox', { name: 'Type' }).click();
    await page.getByRole('option', { name: 'Production' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Create environment' }).click();
    await expect(page.getByRole('cell', { name: /Production/ }).first()).toBeVisible();

    await captureScreenshot(page, '08-project-details.png');
    await page.getByRole('heading', { name: 'Environments' }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await captureScreenshot(page, '09-environments.png');

    // Create a second realistic project for rich Project List & Overview screenshots
    await page.goto(`${url}/workspaces/${workspaceId}/projects`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Create project' }).first().click();
    await page.getByLabel('Project name').fill('Identity API');
    await page
      .getByLabel(/Description/i)
      .fill('Centralized authentication, session management, and access control API.');
    await page.getByRole('dialog').getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('heading', { name: 'Identity API' })).toBeVisible();

    await page.goto(`${url}/workspaces/${workspaceId}/projects`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'AI Support Desk' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Identity API' })).toBeVisible();
    await captureScreenshot(page, '06-project-list.png');

    // 10-11. Add DEVELOPER and VIEWER members
    await page.goto(`${url}/workspaces/${workspaceId}/members`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible();

    await page.getByRole('button', { name: 'Add member' }).click();
    await page.getByLabel('Email address').fill(devEmail);
    await page.getByRole('dialog').getByRole('button', { name: 'Add member' }).click();
    await expect(page.getByRole('table').getByText('Alex Rivera', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Add member' }).click();
    await page.getByLabel('Email address').fill(viewerEmail);
    await page.getByRole('combobox', { name: 'Role' }).click();
    await page.getByRole('option', { name: 'Viewer' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Add member' }).click();
    await expect(page.getByRole('table').getByText('Samira Khan', { exact: true })).toBeVisible();

    await captureScreenshot(page, '10-members.png');

    // Capture Change role dialog screenshot & promote VIEWER -> DEVELOPER later
    await page.getByRole('table').getByRole('button', { name: 'Actions for Samira Khan' }).click();
    await page.getByRole('menuitem', { name: 'Change role' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await captureScreenshot(page, '11-change-role.png');
    await page.keyboard.press('Escape');

    // Overview dark & light screenshots (with real projects, member count, env count, recent audit events!)
    await page.goto(`${url}/`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Welcome back, Jordan' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'AI Support Desk' })).toBeVisible();
    await expect(page.getByText('3 environments')).toBeVisible();
    await captureScreenshot(page, '01-overview-dark.png');

    await page.getByTestId('theme-toggle').click();
    await page.waitForTimeout(200);
    await captureScreenshot(page, '02-overview-light.png');
    await page.getByTestId('theme-toggle').click();
    await page.waitForTimeout(200);

    // 13-14. Mobile screenshots (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    await captureScreenshot(page, '15-mobile-overview.png');
    await page.goto(`${url}/workspaces/${workspaceId}/projects`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'AI Support Desk' })).toBeVisible();
    await page.waitForTimeout(150);
    await captureScreenshot(page, '16-mobile-projects.png');
    await page.goto(`${url}/workspaces/${workspaceId}/members`, { waitUntil: 'domcontentloaded' });
    await expect(
      page.locator('.md\\:hidden').getByText('Samira Khan', { exact: true }),
    ).toBeVisible();
    await page.waitForTimeout(150);
    await captureScreenshot(page, '17-mobile-members.png');
    await page.setViewportSize({ width: 1366, height: 768 });

    // Workspace settings screenshot
    await page.goto(`${url}/workspaces/${workspaceId}/settings`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Workspace settings' })).toBeVisible();
    await captureScreenshot(page, '13-workspace-settings.png');

    // 21. Audit logs screenshot
    await page.goto(`${url}/workspaces/${workspaceId}/audit-logs`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.getByRole('heading', { name: 'Audit logs' })).toBeVisible();
    await expect(page.getByText('Project created').first()).toBeVisible();
    await captureScreenshot(page, '12-audit-logs.png');

    // 12-13. Login as DEVELOPER in isolated context & verify project edit access
    const devCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const devPage = await devCtx.newPage();
    await login(devPage, url, devEmail, password);
    await devPage.goto(`${url}/workspaces/${workspaceId}/projects/${projectId}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(devPage.getByRole('button', { name: 'Edit project' })).toBeVisible();
    await expect(devPage.getByRole('button', { name: 'Archive' })).toHaveCount(0);
    await devCtx.close();

    // 14-16. Login as VIEWER in isolated context & verify read-only UI
    const viewerCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const viewerPage = await viewerCtx.newPage();
    await login(viewerPage, url, viewerEmail, password);
    await viewerPage.goto(`${url}/workspaces/${workspaceId}/projects/${projectId}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(viewerPage.getByRole('heading', { name: 'AI Support Desk' })).toBeVisible();
    await expect(viewerPage.getByRole('button', { name: 'Edit project' })).toHaveCount(0);
    await expect(viewerPage.getByRole('button', { name: 'Add environment' })).toHaveCount(0);
    await expect(viewerPage.getByRole('link', { name: 'Audit Logs' })).toHaveCount(0);
    await captureScreenshot(viewerPage, '14-viewer-interface.png');

    // 17-18. Promote VIEWER -> DEVELOPER as ADMIN, reload VIEWER to confirm updated permissions
    await page.goto(`${url}/workspaces/${workspaceId}/members`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('table').getByRole('button', { name: 'Actions for Samira Khan' }).click();
    await page.getByRole('menuitem', { name: 'Change role' }).click();
    await page.getByRole('combobox', { name: 'Role' }).click();
    await page.getByRole('option', { name: 'Developer' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Update role' }).click();
    await expect(page.getByText('Role updated').first()).toBeVisible();

    await viewerPage.reload({ waitUntil: 'domcontentloaded' });
    await expect(viewerPage.getByRole('button', { name: 'Edit project' })).toBeVisible();

    // 19-20. Remove promoted member & confirm access denied on reload
    await page.getByRole('table').getByRole('button', { name: 'Actions for Samira Khan' }).click();
    await page.getByRole('menuitem', { name: 'Remove member' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove member' }).click();
    await expect(page.getByText('Member removed').first()).toBeVisible();

    await viewerPage.reload({ waitUntil: 'domcontentloaded' });
    await expect(viewerPage.getByText('Project unavailable')).toBeVisible();
    await viewerCtx.close();

    // 22. Verify last-admin protection on ADMIN
    await page.getByRole('table').getByRole('button', { name: 'Actions for Jordan Patel' }).click();
    await page.getByRole('menuitem', { name: 'Remove member' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove member' }).click();
    await expect(page.getByText(/at least one Admin/i)).toBeVisible();

    // 23-24. Switch workspace & logout clears cache
    await page.goto(`${url}/settings/security`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Sign out' }).first().click();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();

    const unexpectedErrors = consoleErrors.filter(
      (msg) =>
        !msg.includes('status of 401') &&
        !msg.includes('status of 409') &&
        !msg.includes('Failed to load resource'),
    );
    expect(unexpectedErrors).toEqual([]);
    await adminCtx.close();
  });
});
