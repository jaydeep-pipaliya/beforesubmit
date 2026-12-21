import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { test as base, expect } from '@playwright/test';
import { startDemo, type Demo } from '../demo/server.mjs';
import { LEAK_TOKENS } from './fixtures.js';

const CLI = join(import.meta.dirname, '..', 'packages', 'cli', 'dist', 'cli.js');
const run = promisify(execFile);

const test = base.extend<{ demo: Demo }>({
  demo: async ({}, use) => {
    const demo = await startDemo({ bankPort: 0, trackerPort: 0, quiet: true });
    await use(demo);
    await demo.close();
  },
});

async function cli(args: string[]) {
  try {
    const { stdout } = await run('node', [CLI, ...args], { env: { ...process.env, NO_COLOR: '1' } });
    return { code: 0, stdout };
  } catch (e) {
    const err = e as { code: number; stdout: string };
    return { code: err.code, stdout: err.stdout };
  }
}

test('audit catches the demo leaks without ever submitting', async ({ demo }) => {
  const dir = mkdtempSync(join(tmpdir(), 'bs-cli-'));
  const { code, stdout } = await cli(['audit', demo.bankUrl, '--wait', '1500', '--ci', '--out', join(dir, 'r.json'), '--md', join(dir, 'r.md')]);

  expect(code).toBe(1);
  expect(stdout).toContain('LEAK');
  expect(stdout).toMatch(/SSN\s+SHA-256/);
  expect(stdout).toContain('Submit never clicked');

  expect(demo.hits.firstParty.some((h) => h.path === '/api/submit')).toBe(false);
  expect(demo.hits.firstParty.some((h) => h.path === '/api/autosave')).toBe(true);
  const tracker = JSON.stringify(demo.hits.tracker).toLowerCase();
  for (const t of LEAK_TOKENS) expect(tracker).not.toContain(t.toLowerCase());

  const report = JSON.parse(readFileSync(join(dir, 'r.json'), 'utf8'));
  expect(report.summary.sitesLeaking).toBe(1);
  const fields = new Set(report.results[0].leaks.map((l: { fieldType: string }) => l.fieldType));
  expect([...fields].sort()).toEqual(['email', 'phone', 'ssn']);
  expect(report.results[0].leaks.every((l: { targetHost: string }) => !l.targetHost.includes('bank.localhost'))).toBe(true);
  expect(readFileSync(join(dir, 'r.md'), 'utf8')).toContain('Sent typed data to a third party before Submit');
});

test('--observe lets requests through and still reports', async ({ demo }) => {
  const { code, stdout } = await cli(['audit', demo.bankUrl, '--wait', '1500', '--observe']);
  expect(code).toBe(0);
  expect(stdout).toContain('LEAK');
  await expect.poll(() => demo.hits.tracker.some((h) => h.path === '/events')).toBe(true);
});
