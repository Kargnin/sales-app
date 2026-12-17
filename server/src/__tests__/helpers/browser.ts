import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, expect, onTestFinished } from 'vitest';
import { config } from '../../config.js';
import { closeDatabase } from '../../db/connection.js';
import { authorizeProvider } from './providers.js';

const web = config.PUBLIC_APP_ORIGIN;
const api = config.BETTER_AUTH_URL;
const scratch = mkdtempSync(join(tmpdir(), 'sales-admin-'));
const dist = join(scratch, 'web');
const site = express();
const server = createServer(site);
let browser: Browser;

beforeAll(async () => {
  // Build with local CLI binaries and isolated Metro caches. Do not load the
  // developer's .env, provider keys or analytics settings into the test bundle.
  execFileSync(
    'expo',
    [
      'export',
      '--platform',
      'web',
      '--max-workers',
      '2',
      '--clear',
      '--output-dir',
      dist,
    ],
    {
      cwd: '../client',
      env: {
        PATH: process.env.PATH,
        HOME: scratch,
        TMPDIR: scratch,
        CI: '1',
        EXPO_NO_DOTENV: '1',
        EXPO_NO_TELEMETRY: '1',
        EXPO_OFFLINE: '1',
        EXPO_PUBLIC_API_URL: api,
        EXPO_PUBLIC_FIREBASE_PROJECT_ID: config.GCLOUD_PROJECT,
        EXPO_PUBLIC_FIREBASE_API_KEY: 'demo-key',
        EXPO_PUBLIC_FIREBASE_APP_ID: 'demo-id',
        EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST:
          process.env.FIREBASE_AUTH_EMULATOR_HOST,
        EXPO_PUBLIC_FIRESTORE_EMULATOR_HOST:
          process.env.FIRESTORE_EMULATOR_HOST,
      },
    },
  );

  site.use(express.static(dist));
  site.get('/{*route}', (_req, res) => res.sendFile(join(dist, 'index.html')));
  server.listen(Number(new URL(web).port), '127.0.0.1');
  await once(server, 'listening');
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser?.close();
  await server[Symbol.asyncDispose]();
  await closeDatabase();
  rmSync(scratch, { recursive: true });
});

export async function openClient(
  provider: 'google' | 'apple',
  salesman?: { email: string; inviteUrl?: string },
) {
  const email = salesman?.email ?? randomUUID() + '@example.org';
  const page = await browser.newPage({
    permissions: ['clipboard-read', 'clipboard-write'],
    viewport: salesman
      ? { width: 360, height: 740 }
      : { width: 1366, height: 900 },
  });
  page.setDefaultTimeout(10_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.name));
  onTestFinished(async () => {
    await page.close();
    expect(errors).toEqual([]);
  });

  // Better Auth generates and validates the state, callback and session.
  // Only the provider authorization page and its token exchange are synthetic.
  await page.context().route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === api && url.pathname === '/api/telemetry') {
      errors.push('Unexpected reporting from a demo build');
      return route.abort();
    }
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
      return route.continue();
    if (
      url.origin === 'https://www.google.com' &&
      url.pathname === '/maps/search/'
    )
      return route.fulfill({ contentType: 'text/plain', body: '' });
    if (
      url.origin !== 'https://accounts.google.com' &&
      url.origin !== 'https://appleid.apple.com'
    ) {
      errors.push('Unexpected external request');
      return route.abort();
    }
    const { path, fields } = authorizeProvider(url, provider, email);
    if (provider === 'google')
      return route.fulfill({
        status: 302,
        headers: { location: api + path + '?' + new URLSearchParams(fields) },
      });
    return route.fulfill({
      contentType: 'text/html',
      body: `<form method="post" action="${api + path}">
        <input name="code" value="${fields.code}">
        <input name="state" value="${fields.state}">
      </form><script>document.forms[0].submit()</script>`,
    });
  });

  const button = (name: string | RegExp) =>
    page.getByRole('button', { name, exact: typeof name === 'string' });
  const click = (name: string | RegExp) => button(name).click();
  const see = (name: string | RegExp) =>
    page
      .getByText(name, { exact: typeof name === 'string' })
      .filter({ visible: true })
      .waitFor();
  const fill = (label: string, value: string) =>
    page.getByLabel(label, { exact: true }).fill(value);
  const nav = (name: string) =>
    page
      .getByRole('link', { name: 'Navigate to ' + name, exact: true })
      .click();
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await page.goto(salesman?.inviteUrl ?? web);
  return { page, button, click, see, nav, fill, clipboard };
}
