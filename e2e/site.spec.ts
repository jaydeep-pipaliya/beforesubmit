import type { Finding } from '@beforesubmit/core';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from './fixtures.js';

// The public GitHub Pages demo (site/) must work with both the extension and the CLI.

const SITE = join(import.meta.dirname, '..', 'site');
const CLI = join(import.meta.dirname, '..', 'packages', 'cli', 'dist', 'cli.js');
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript' };

let server: Server;
let siteUrl = '';

test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const path = normalize(new URL(req.url ?? '/', 'http://x').pathname).replace(/^(\.\.[/\\])+/, '');
    const file = join(SITE, path.endsWith('/') ? `${path}index.html` : path);
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  siteUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});

test.afterAll(() => new Promise<void>((r) => {
  server.closeAllConnections();
  server.close(() => r());
}));

test('the hosted demo is caught by the extension', async ({ ext }) => {
  await ext.sw.evaluate(() => chrome.storage.local.clear());
  const page = await ext.context.newPage();
  await page.goto(siteUrl);
  await page.getByRole('button', { name: 'Fill with sample data' }).click();

  await expect(page.locator('#log li')).toHaveCount(3);
  await expect(page.locator('#log')).toContainText('Your SSN (SHA-256) via fetch');

  await expect
    .poll(async () => {
      const all = await ext.sw.evaluate(async () => ((await chrome.storage.local.get('findings')).findings ?? []) as Finding[]);
      return [...new Set(all.map((f) => `${f.fieldType}:${f.transport}:${f.blocked}`))].sort();
    })
    .toEqual(expect.arrayContaining(['email:xhr:true', 'phone:beacon:true', 'ssn:fetch:true']));

  const all = await ext.sw.evaluate(async () => ((await chrome.storage.local.get('findings')).findings ?? []) as Finding[]);
  expect(all.every((f) => f.targetHost === 'ads.pixel-demo.invalid')).toBe(true);
  const stored = JSON.stringify(all).toLowerCase();
  for (const raw of ['jane.doe@example.com', '900-01-0001', '900010001', 'jane doe']) expect(stored).not.toContain(raw);
  await page.close();
});

test('the hosted demo fails a CLI audit', async () => {
  let code = 0;
  let stdout = '';
  try {
    ({ stdout } = await promisify(execFile)('node', [CLI, 'audit', siteUrl, '--wait', '1500', '--ci'], {
      env: { ...process.env, NO_COLOR: '1' },
    }));
  } catch (e) {
    ({ code, stdout } = e as { code: number; stdout: string });
  }
  expect(code).toBe(1);
  expect(stdout).toContain('LEAK');
  expect(stdout).toContain('ads.pixel-demo.invalid');
  expect(stdout).toMatch(/SSN\s+SHA-256/);
});
