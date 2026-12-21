import { test as base, chromium, type BrowserContext, type Worker } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startDemo, type Demo } from '../demo/server.mjs';

export const EXT = join(import.meta.dirname, '..', 'packages', 'extension', 'dist', 'chrome');

export const INPUT = {
  fullName: 'Avery Testperson',
  email: 'Avery.Test@example.invalid',
  phone: '(202) 555-0143',
  dob: '04/05/1923',
  ssn: '900-01-0001',
};

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** Every form the demo tracker could send: if any appears at the tracker, a leak escaped. */
export const LEAK_TOKENS = [
  sha('avery.test@example.invalid'),
  sha('12025550143'),
  sha('900010001'),
  'avery.test@example.invalid',
  '900-01-0001',
  '900010001',
];

export const test = base.extend<{ demo: Demo }, { ext: { context: BrowserContext; sw: Worker } }>({
  ext: [
    async ({}, use) => {
      const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'bs-e2e-')), {
        channel: 'chromium',
        headless: process.env.HEADED ? false : true,
        viewport: { width: 1280, height: 800 },
        args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
      });
      const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      await use({ context, sw });
      await context.close();
    },
    { scope: 'worker' },
  ],
  demo: async ({}, use) => {
    const demo = await startDemo({ bankPort: 0, trackerPort: 0, quiet: true });
    await use(demo);
    await demo.close();
  },
});

export { expect } from '@playwright/test';
