/* global document, window */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const outDir = path.resolve('docs/screenshots/phase-3a');
const webUrl = (process.env.APP_BASE_URL || 'http://127.0.0.1:5174').replace(/\/+$/, '');

const SYSTEM_BROWSERS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

async function loadPlaywright() {
  for (const pkg of ['playwright', 'playwright-core']) {
    try {
      return await import(pkg);
    } catch {
      try {
        const req = createRequire(import.meta.url);
        return req(pkg);
      } catch {
        // try next
      }
    }
  }
  return null;
}

function findSystemBrowser() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  return SYSTEM_BROWSERS.find((p) => fs.existsSync(p));
}

async function main() {
  const playwright = await loadPlaywright();
  if (!playwright) {
    console.error(
      'Playwright is not installed. Run: npm install -D playwright-core (uses local Chrome/Edge) or npm install -D playwright && npx playwright install chromium',
    );
    process.exit(1);
  }

  const executablePath = findSystemBrowser();
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await playwright.chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  const consoleErrors = [];
  const consoleWarnings = [];

  try {
    // 1. Desktop Dark Theme (1366x768)
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
      if (msg.type() === 'warning') consoleWarnings.push(msg.text());
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(err.message);
    });

    await page.goto(`${webUrl}/`, { waitUntil: 'networkidle' });
    await page.waitForSelector('h1');
    await page.screenshot({
      path: path.join(outDir, '01-desktop-dark-shell.png'),
      fullPage: false,
    });

    const overflowCheck = async (label, width, height) => {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(100);
      const overflows = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      console.log(`OVERFLOW_${label}_${width}x${height}:`, overflows);
    };

    await overflowCheck('DARK', 1920, 1080);
    await overflowCheck('DARK', 1440, 900);
    await overflowCheck('DARK', 1366, 768);
    await overflowCheck('DARK', 1024, 768);
    await overflowCheck('DARK', 768, 1024);
    await page.setViewportSize({ width: 1366, height: 768 });

    // 2. Desktop Light Theme
    await page.getByTestId('theme-toggle').click();
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(outDir, '02-desktop-light-shell.png'),
      fullPage: false,
    });

    // Toggle back to dark for remaining desktop shots
    await page.getByTestId('theme-toggle').click();
    await page.waitForTimeout(250);

    // 3. Collapsed Sidebar
    await page.getByTestId('sidebar-collapse-toggle').click();
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(outDir, '03-collapsed-sidebar.png'),
      fullPage: false,
    });
    await page.getByTestId('sidebar-collapse-toggle').click();

    // 4. Command Palette (Ctrl+K)
    await page.keyboard.press('Control+k');
    await page.waitForSelector('[role="combobox"]');
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(outDir, '07-command-palette.png'),
      fullPage: false,
    });
    await page.keyboard.press('Escape');

    // 5. System Status (real backend data)
    await page.goto(`${webUrl}/system-status`, { waitUntil: 'networkidle' });
    await page.waitForSelector('h1');
    await page.waitForTimeout(800);
    await page.screenshot({
      path: path.join(outDir, '05-system-status-live.png'),
      fullPage: true,
    });

    // 6. UI Component Preview (dev server required)
    await page.goto(`${webUrl}/dev/ui-preview`, { waitUntil: 'networkidle' });
    await page.waitForSelector('h1');
    await page.waitForTimeout(400);
    await page.screenshot({
      path: path.join(outDir, '06-ui-preview-dev.png'),
      fullPage: true,
    });

    // 7. Mobile Navigation Drawer (390x844) & small mobile overflow (360x740)
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileCtx.newPage();
    mobilePage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[mobile] ${msg.text()}`);
    });
    await mobilePage.goto(`${webUrl}/`, { waitUntil: 'networkidle' });
    await mobilePage.waitForSelector('h1');
    const overflow390 = await mobilePage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    console.log('OVERFLOW_MOBILE_390x844:', overflow390);
    await mobilePage.setViewportSize({ width: 360, height: 740 });
    await mobilePage.waitForTimeout(100);
    const overflow360 = await mobilePage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    console.log('OVERFLOW_SMALL_MOBILE_360x740:', overflow360);
    await mobilePage.setViewportSize({ width: 390, height: 844 });

    await mobilePage.getByTestId('mobile-nav-trigger').click();
    await mobilePage.waitForSelector('[role="dialog"]');
    await mobilePage.waitForTimeout(250);
    await mobilePage.screenshot({
      path: path.join(outDir, '04-mobile-nav-drawer.png'),
      fullPage: false,
    });

    console.log('BROWSER_EXECUTABLE:', executablePath || 'playwright-bundled');
    console.log('CONSOLE_ERRORS:', consoleErrors.length);
    if (consoleErrors.length > 0) console.log(consoleErrors);
    console.log('CONSOLE_WARNINGS:', consoleWarnings.length);

    await mobileCtx.close();
    await context.close();
  } finally {
    await browser.close();
  }

  console.log(`Screenshots saved to ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
