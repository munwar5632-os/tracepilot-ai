import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const MAILPIT_API = (process.env.MAILPIT_API_URL || 'http://127.0.0.1:8025').replace(/\/+$/, '');
const SCREENSHOT_DIR = path.resolve('docs/screenshots/phase-3b');

async function captureScreenshot(page: Page, fileName: string) {
  if (process.env.E2E_SKIP_SCREENSHOTS !== '1') {
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, fileName) });
  }
}
const createdMailIds: string[] = [];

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
        const detail = (await (
          await fetch(`${MAILPIT_API}/api/v1/message/${match.ID}`)
        ).json()) as {
          Text?: string;
          HTML?: string;
        };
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

test.describe.serial('Phase 3B Real Browser Auth E2E + Screenshot Capture', () => {
  const email = `e2e-${Date.now()}-${crypto.randomBytes(2).toString('hex')}@example.com`;
  const initialPassword = `E2E-Initial-${crypto.randomBytes(8).toString('base64url')}!`;
  const newPassword = `E2E-Updated-${crypto.randomBytes(8).toString('base64url')}!`;

  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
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
      fs.writeFileSync(
        process.env.E2E_STATE_FILE,
        JSON.stringify({ emails: Array.from(new Set([...existingEmails, email])), createdMailIds }),
        'utf8',
      );
    }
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

  test('full register -> Mailpit verify -> login -> reload -> cross-tab refresh -> security -> logout -> password reset', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    // Capture login dark & light screenshots
    await page.goto(`${baseURL}/login`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await captureScreenshot(page, '01-login-dark.png');

    await page.getByTestId('theme-toggle').click();
    await page.waitForTimeout(200);
    await captureScreenshot(page, '02-login-light.png');
    await page.getByTestId('theme-toggle').click();
    await page.waitForTimeout(200);

    // 1-3. Open register page, capture screenshot, register fictional user
    await page.getByRole('link', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
    await captureScreenshot(page, '03-register-dark.png');

    await page.getByLabel('Full name').fill('Jordan Patel');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(initialPassword);
    await page.getByLabel('Confirm password').fill(initialPassword);
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    await captureScreenshot(page, '04-check-email.png');

    // 4-6. Retrieve verification link from Mailpit, open /verify-email#token=..., verify hash stripped & confirm
    const verifyPath = await waitForMailpitLink(email, 'verify', '/verify-email');
    await page.goto(`${baseURL}${verifyPath}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Confirm email address' })).toBeVisible();
    expect(await page.evaluate(() => window.location.hash)).toBe('');
    await page.getByRole('button', { name: 'Confirm email address' }).click();
    await expect(page.getByText('Email verified')).toBeVisible();
    await captureScreenshot(page, '05-verify-email-success.png');

    // 7-8. Login through browser & verify authenticated overview
    await page.getByRole('link', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(initialPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('heading', { name: 'Welcome back, Jordan' })).toBeVisible();
    await captureScreenshot(page, '08-authenticated-overview.png');

    // Verify ZERO tokens in localStorage or sessionStorage
    const storageCheck = await page.evaluate(() => ({
      ls: JSON.stringify(localStorage),
      ss: JSON.stringify(sessionStorage),
    }));
    expect(storageCheck.ls).not.toContain('accessToken');
    expect(storageCheck.ss).not.toContain('accessToken');

    // 9-10. Reload page & confirm session restoration via HttpOnly refresh cookie
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Welcome back, Jordan' })).toBeVisible();

    // 11-12. Open security settings & confirm current session
    await page.goto(`${baseURL}/settings/security`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Security & Sessions' })).toBeVisible();
    await expect(page.getByText('Current device')).toBeVisible();
    await captureScreenshot(page, '09-security-sessions.png');

    // 13-14. Open a second tab simultaneously & reload both (Web Locks coordinated refresh!)
    const tab2 = await context.newPage();
    await Promise.all([
      page.reload({ waitUntil: 'domcontentloaded' }),
      tab2.goto(`${baseURL}/settings/security`, { waitUntil: 'domcontentloaded' }),
    ]);
    await expect(page.getByText('Current device')).toBeVisible();
    await expect(tab2.getByText('Current device')).toBeVisible();
    await tab2.close();

    // Mobile screenshots (390x844) while authenticated, then logged out
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    await captureScreenshot(page, '12-mobile-security.png');
    await page.setViewportSize({ width: 1366, height: 768 });

    // 15. Logout & confirm protected-route rejection
    await page.getByRole('button', { name: 'Sign out' }).first().click();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await page.goto(`${baseURL}/`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();

    // Mobile login & register screenshots
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    await captureScreenshot(page, '10-mobile-login.png');
    await page.goto(`${baseURL}/register`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
    await page.waitForTimeout(150);
    await captureScreenshot(page, '11-mobile-register.png');
    await page.setViewportSize({ width: 1366, height: 768 });

    // 16-18. Forgot password -> Mailpit -> Reset password through browser
    await page.goto(`${baseURL}/forgot-password`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
    await captureScreenshot(page, '06-forgot-password.png');
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('button', { name: 'Send reset instructions' }).click();
    await expect(page.getByText('Check your inbox')).toBeVisible();

    const resetPath = await waitForMailpitLink(email, 'reset', '/reset-password');
    await page.goto(`${baseURL}${resetPath}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible();
    expect(await page.evaluate(() => window.location.hash)).toBe('');
    await captureScreenshot(page, '07-reset-password.png');

    await page.getByLabel('New password', { exact: true }).fill(newPassword);
    await page.getByLabel('Confirm new password').fill(newPassword);
    await page.getByRole('button', { name: 'Reset password' }).click();
    await expect(
      page.getByText('Your password has been reset. Please sign in with your new password.'),
    ).toBeVisible();

    // 19-20. Confirm old password rejected & new password accepted
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(initialPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Invalid email or password.')).toBeVisible();

    await page.getByLabel('Password', { exact: true }).fill(newPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Welcome back, Jordan' })).toBeVisible();

    // Clean up browser console note (allow intentional 401/400 failed login/refresh checks)
    const unexpectedErrors = consoleErrors.filter(
      (msg) => !msg.includes('status of 401') && !msg.includes('Failed to load resource'),
    );
    expect(unexpectedErrors).toEqual([]);

    await context.close();
  });
});
