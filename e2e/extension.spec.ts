import type { Finding } from '@beforesubmit/core';
import type { Page } from '@playwright/test';
import { INPUT, LEAK_TOKENS, expect, test } from './fixtures.js';

async function fillForm(page: Page) {
  for (const [name, value] of Object.entries(INPUT)) {
    const field = page.locator(`[name="${name}"]`);
    await field.click();
    await field.pressSequentially(value, { delay: 5 });
    await field.press('Tab');
  }
}

async function bannerText(page: Page): Promise<string> {
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = (await cdp.send('Accessibility.getFullAXTree')) as { nodes: Array<{ name?: { value?: string } }> };
  await cdp.detach();
  return nodes.map((n) => n.name?.value ?? '').join(' | ');
}

const readFindings = async (ext: { sw: { evaluate: <T>(fn: () => Promise<T>) => Promise<T> } }, bankUrl: string) => {
  const all = await ext.sw.evaluate(async () => ((await chrome.storage.local.get('findings')).findings ?? []) as Finding[]);
  return all.filter((f) => f.pageOrigin === new URL(bankUrl).origin);
};

test.beforeEach(async ({ ext }) => {
  await ext.sw.evaluate(() => chrome.storage.local.clear());
});

test('blocks third-party pre-submit leaks and lets first-party traffic through', async ({ ext, demo }) => {
  const page = await ext.context.newPage();
  await page.goto(demo.bankUrl);
  await expect.poll(() => demo.hits.tracker.some((h) => h.query?.includes('PageView'))).toBe(true);

  await fillForm(page);
  await page.waitForTimeout(1500);

  const trackerTraffic = JSON.stringify(demo.hits.tracker).toLowerCase();
  for (const token of LEAK_TOKENS) expect(trackerTraffic).not.toContain(token.toLowerCase());
  expect(demo.hits.tracker.filter((h) => ['/events', '/xhr', '/collect'].includes(h.path))).toEqual([]);

  const firstParty = demo.hits.firstParty.map((h) => `${h.host}${h.path}`);
  expect(firstParty.some((p) => p.endsWith('/api/autosave'))).toBe(true);
  expect(firstParty.some((p) => p.startsWith('api.bank.localhost') && p.endsWith('/v1/draft'))).toBe(true);
  expect(JSON.stringify(demo.hits.firstParty)).toContain(INPUT.email);

  await expect.poll(() => bannerText(page)).toContain('tried to read your SSN (SHA-256) before you clicked Submit.');
  await page.screenshot({ path: 'test-results/banner.png' });

  const findings = await readFindings(ext, demo.bankUrl);
  const kinds = new Set(findings.map((f) => `${f.fieldType}:${f.transport}`));
  expect(kinds).toContain('ssn:fetch');
  expect(kinds).toContain('email:xhr');
  expect(kinds).toContain('phone:beacon');
  expect(kinds).toContain('ssn:image');
  expect(findings.every((f) => f.blocked)).toBe(true);
  expect(findings.every((f) => f.targetHost.endsWith('tracker.localhost'))).toBe(true);
  expect(findings.some((f) => f.targetHost.includes('bank.localhost'))).toBe(false);

  const stored = JSON.stringify(await ext.sw.evaluate(() => chrome.storage.local.get(null))).toLowerCase();
  for (const token of [...LEAK_TOKENS, INPUT.fullName.toLowerCase(), '2025550143']) expect(stored).not.toContain(token.toLowerCase());

  await page.close();
});

test('observe-only mode reports without blocking', async ({ ext, demo }) => {
  await ext.sw.evaluate(() => chrome.storage.local.set({ settings: { mode: 'observe', allowlist: [] } }));
  const page = await ext.context.newPage();
  await page.goto(demo.bankUrl);
  await fillForm(page);
  await expect.poll(() => demo.hits.tracker.filter((h) => h.path === '/events').length).toBeGreaterThan(0);
  await expect.poll(() => bannerText(page)).toContain('LEAKED');
  const findings = await readFindings(ext, demo.bankUrl);
  expect(findings.length).toBeGreaterThan(0);
  expect(findings.every((f) => !f.blocked)).toBe(true);
  await page.close();
});

test('a clean page stays silent', async ({ ext, demo }) => {
  const page = await ext.context.newPage();
  await page.goto(demo.bankUrl);
  await page.locator('[name="fullName"]').fill('Somebody');
  await page.waitForTimeout(800);
  expect(await readFindings(ext, demo.bankUrl)).toEqual([]);
  expect(await bannerText(page)).not.toContain('BLOCKED');
  await page.close();
});
