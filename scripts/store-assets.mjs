// Generates the Chrome Web Store images into store/chrome/.
// Screenshots are real renders of the built extension on the hosted demo page (site/).
// Run: pnpm build && pnpm store:assets
import { chromium } from '@playwright/test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { icon } from '../packages/extension/scripts/icons.mjs';

const root = join(import.meta.dirname, '..');
const ext = join(root, 'packages/extension/dist/chrome');
const out = join(root, 'store/chrome');
const shots = join(out, 'screenshots');
mkdirSync(shots, { recursive: true });

const RED = '#d1001f';
const FONT = `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
const iconUrl = (size) => `data:image/png;base64,${icon(size).toString('base64')}`;
const jpeg = { type: 'jpeg', quality: 95 };

// Serve site/ from disk at a clean demo hostname. Its fake tracker lives on a .invalid host, so nothing leaves.
const siteUrl = 'https://www.example-federal.test/';

const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'bs-store-')), {
  channel: 'chromium',
  headless: !process.env.HEADED,
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
const extId = new URL(sw.url()).host;
await context.route('https://www.example-federal.test/**', async (route) => {
  const path = normalize(new URL(route.request().url()).pathname).replace(/^(\.\.[/\\])+/, '');
  const file = join(root, 'site', path.endsWith('/') ? `${path}index.html` : path);
  try {
    const body = await readFile(file);
    await route.fulfill({ body, contentType: extname(file) === '.js' ? 'text/javascript' : 'text/html; charset=utf-8' });
  } catch {
    await route.fulfill({ status: 404 });
  }
});

// 1. The banner on a leaking form.
const page = context.pages()[0] ?? (await context.newPage());
await page.goto(siteUrl);
await page.getByRole('button', { name: 'Fill with sample data' }).click();
await page.waitForTimeout(2500);
const bannerShot = await page.screenshot(jpeg);
writeFileSync(join(shots, '1-blocked.jpg'), bannerShot);

// 2. The Details table. The banner lives in a closed shadow root, so find the button through the AX tree.
async function clickAx(p, name) {
  const cdp = await p.context().newCDPSession(p);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const node = nodes.find((n) => n.role?.value === 'button' && n.name?.value === name);
  if (!node?.backendDOMNodeId) throw new Error(`no "${name}" button`);
  const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: node.backendDOMNodeId });
  await cdp.detach();
  const [x1, y1, , , x3, y3] = model.content;
  await p.mouse.click((x1 + x3) / 2, (y1 + y3) / 2);
}
await clickAx(page, 'Details');
await page.waitForTimeout(400);
writeFileSync(join(shots, '2-details.jpg'), await page.screenshot(jpeg));
await clickAx(page, 'Hide');
await page.waitForTimeout(300);
const pageShot = await page.screenshot({ type: 'png' });

// 3. The popup, rendered against the demo tab and laid over it.
const popup = await context.newPage();
await popup.setViewportSize({ width: 340, height: 600 });
// A toolbar click grants activeTab, which reveals the tab's URL to the popup. Headless cannot click the
// toolbar, so hand the popup exactly what that grant would: the demo tab, with its URL.
const demoTabId = await sw.evaluate(async () => {
  const tabs = (await chrome.tabs.query({})).sort((x, y) => (x.id ?? 0) - (y.id ?? 0));
  return tabs[0]?.id;
});
await popup.addInitScript(
  ([id, url]) => {
    chrome.tabs.query = async () => [{ id, url, active: true }];
  },
  [demoTabId, siteUrl],
);
await popup.goto(`chrome-extension://${extId}/popup.html`);
await popup.waitForTimeout(600);
const popupShot = await popup.locator('body').screenshot({ type: 'png' });
await popup.close();

const canvas = await context.newPage();
const render = async (html, size, file, opts = jpeg) => {
  await canvas.setViewportSize(size);
  await canvas.setContent(`<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}html,body{margin:0}body{font-family:${FONT};width:${size.width}px;height:${size.height}px;overflow:hidden}</style>${html}`);
  await canvas.waitForTimeout(150);
  writeFileSync(join(out, file), await canvas.screenshot(opts));
};
const b64 = (buf) => `data:image/png;base64,${buf.toString('base64')}`;

await render(
  `<div style="position:relative;width:1280px;height:800px;background:url(${b64(pageShot)})">
     <div style="position:absolute;inset:0;background:rgba(15,23,32,.35)"></div>
     <img src="${b64(popupShot)}" style="position:absolute;right:28px;top:66px;border-radius:12px;box-shadow:0 18px 50px rgba(0,0,0,.45)">
   </div>`,
  { width: 1280, height: 800 },
  'screenshots/3-popup.jpg',
);

// 4 + 5. Two plain explainer slides.
const slide = (title, sub, body) => `
  <div style="height:800px;padding:84px 96px;background:#fff;color:#13293d;display:grid;grid-template-columns:1fr 1.12fr;gap:64px;align-items:center">
    <div>
      <img src="${iconUrl(64)}" width="64" height="64">
      <h1 style="font-size:54px;line-height:1.08;margin:28px 0 20px;letter-spacing:-.5px">${title}</h1>
      <p style="font-size:24px;line-height:1.45;color:#5b6b7c;margin:0">${sub}</p>
    </div>
    <div>${body}</div>
  </div>`;
const stored = await sw.evaluate(async () => (await chrome.storage.local.get('findings')).findings ?? []);
const raw = stored.find((f) => f.fieldType === 'ssn' && f.transport === 'fetch') ?? stored[0];
const ORDER = ['id', 'timestamp', 'pageOrigin', 'targetHost', 'vendorName', 'fieldType', 'matchKind', 'transport', 'blocked', 'evidenceDigest'];
const finding = Object.fromEntries(ORDER.filter((k) => k in raw).map((k) => [k, raw[k]]));
const json = JSON.stringify(finding, null, 2)
  .replace(/</g, '&lt;')
  .replace(/"evidenceDigest": "(.{14}).*"/, '"evidenceDigest": "$1…"')
  .replace(/"(\w+)":/g, '<span style="color:#9ecbff">"$1"</span>:');
await render(
  slide(
    'Stores nothing you type.',
    'Matching happens in memory, on your device. Only a redacted record is kept: which site, which field type, which tracker. Never the value. No account, no servers, no analytics. Open source.',
    `<pre style="margin:0;background:#0f1720;color:#e6edf3;border-radius:16px;padding:32px 30px;font:16px/1.65 ui-monospace,Menlo,monospace;white-space:pre">${json}</pre>`,
  ),
  { width: 1280, height: 800 },
  'screenshots/4-privacy.jpg',
);

const chip = (t) => `<span style="display:inline-block;margin:0 8px 10px 0;padding:8px 14px;border-radius:99px;background:#f1f4f8;font-size:19px;font-weight:600">${t}</span>`;
const group = (label, items) =>
  `<div style="margin-bottom:26px"><div style="font-size:15px;font-weight:800;letter-spacing:.08em;color:${RED};margin-bottom:12px">${label}</div>${items.map(chip).join('')}</div>`;
await render(
  slide(
    'Catches it however it is sent.',
    'Plain, encoded or hashed, over any request a page can make. Traffic to the site you are on is never flagged, so your bank can still save your draft.',
    group('FIELDS', ['Email', 'Phone', 'SSN', 'Tax ID', 'Card number', 'Account number', "Driver's license", 'Passport', 'Date of birth', 'Name']) +
      group('ENCODINGS', ['Plain text', 'URL-encoded', 'Base64', 'SHA-256', 'SHA-1', 'MD5']) +
      group('CHANNELS', ['fetch', 'XHR', 'sendBeacon', 'Image pixels', 'Script and iframe URLs', 'WebSocket']),
  ),
  { width: 1280, height: 800 },
  'screenshots/5-coverage.jpg',
);

// Promo tiles.
const bannerCrop = `<div style="width:100%;height:100%;background:url(data:image/jpeg;base64,${bannerShot.toString('base64')}) 0 0/1280px 800px no-repeat"></div>`;
await render(
  `<div style="height:280px;background:${RED};color:#fff;padding:34px 34px;display:flex;flex-direction:column;justify-content:space-between">
     <div style="display:flex;align-items:center;gap:14px"><img src="${iconUrl(64)}" width="56" height="56" style="background:#fff;border-radius:50%;padding:3px"><span style="font-size:36px;font-weight:800;letter-spacing:-.5px">beforesubmit</span></div>
     <div style="font-size:24px;line-height:1.25;font-weight:700">Blocks forms that send what you type to ad trackers before you hit Submit.</div>
   </div>`,
  { width: 440, height: 280 },
  'promo-small-440x280.jpg',
);
await render(
  `<div style="height:560px;background:${RED};color:#fff;display:grid;grid-template-columns:560px 1fr;gap:40px;padding:0 0 0 72px;align-items:center">
     <div>
       <div style="display:flex;align-items:center;gap:16px"><img src="${iconUrl(64)}" width="64" height="64" style="background:#fff;border-radius:50%;padding:3px"><span style="font-size:44px;font-weight:800;letter-spacing:-.5px">beforesubmit</span></div>
       <div style="font-size:38px;line-height:1.18;font-weight:800;margin-top:30px">Your SSN, hashed and sent to an ad network. Before you clicked Submit.</div>
       <div style="font-size:21px;margin-top:18px;opacity:.92">This extension blocks it and tells you who tried.</div>
     </div>
     <div style="height:440px;border-radius:16px 0 0 16px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.35)">${bannerCrop}</div>
   </div>`,
  { width: 1400, height: 560 },
  'promo-marquee-1400x560.jpg',
);

// Store icon: 96px artwork inside 128px with transparent padding, per the store's icon guidance.
await render(
  `<div style="width:128px;height:128px;display:grid;place-items:center"><img src="${iconUrl(96)}" width="96" height="96"></div>`,
  { width: 128, height: 128 },
  'icon-128.png',
  { type: 'png', omitBackground: true },
);

await context.close();
console.log(`store assets written to ${out}`);
