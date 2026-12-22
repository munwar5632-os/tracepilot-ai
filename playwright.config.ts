import fs from 'node:fs';
import { defineConfig } from '@playwright/test';

const SYSTEM_BROWSERS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

const executablePath =
  process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)
    ? process.env.CHROME_PATH
    : SYSTEM_BROWSERS.find((p) => fs.existsSync(p));

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: process.env.E2E_WEB_URL || 'http://127.0.0.1:5174',
    headless: true,
    viewport: { width: 1366, height: 768 },
    // Do not retain traces or videos containing sensitive tokens.
    trace: 'off',
    video: 'off',
    launchOptions: executablePath ? { executablePath } : undefined,
  },
});
