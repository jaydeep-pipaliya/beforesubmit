// Records the README hero clip: type into the demo bank form, the banner drops in.
// Output: assets/demo.webm, plus assets/demo.gif when ffmpeg is on PATH.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startDemo } from '../demo/server.mjs';

const root = join(import.meta.dirname, '..');
const ext = join(root, 'packages/extension/dist/chrome');
const videoDir = mkdtempSync(join(tmpdir(), 'bs-video-'));
const size = { width: 1280, height: 720 };

const demo = await startDemo({ quiet: true, bankPort: 0, trackerPort: 0 });
const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'bs-rec-')), {
  channel: 'chromium',
  headless: !process.env.HEADED,
  viewport: size,
  deviceScaleFactor: 1,
  recordVideo: { dir: videoDir, size },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
const page = context.pages()[0] ?? (await context.newPage());
await page.goto(demo.bankUrl);
await page.waitForTimeout(500);

const type = async (name, value) => {
  const f = page.locator(`[name="${name}"]`);
  await f.click();
  await f.pressSequentially(value, { delay: 45 });
};
await type('email', 'jane.doe@example.com');
await type('phone', '(202) 555-0143');
await type('ssn', '900-01-0001');
await page.locator('[name="fullName"]').click();
await page.waitForTimeout(2600);

await context.close();
await demo.close();

const webm = join(root, 'assets/demo.webm');
renameSync(join(videoDir, readdirSync(videoDir)[0]), webm);
rmSync(videoDir, { recursive: true, force: true });
console.log(`saved ${webm}`);

try {
  const gif = join(root, 'assets/demo.gif');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf',
    'fps=15,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4',
    gif]);
  console.log(`saved ${gif}`);
} catch {
  console.log('ffmpeg not found; convert assets/demo.webm to GIF yourself (see docs/LAUNCH.md)');
}
