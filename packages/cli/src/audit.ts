import {
  LeakDetector,
  classifyField,
  isThirdParty,
  parseUrl,
  siteOf,
  type FieldDescriptor,
  type FieldType,
  type MatchKind,
  type Transport,
} from '@beforesubmit/core';
import type { Browser, ElementHandle, Page, Request, Route } from 'playwright-core';
import { syntheticValue } from './synthetic.js';

// HARD INVARIANT: an audit never submits anything. This module must never click,
// tap, press a key, call form.submit()/requestSubmit(), or select options.
// Fields are filled with Playwright's fill() (no key events, so no implicit Enter
// submission), and a guard script neutralizes any submission the page itself attempts.
// test/invariant.test.ts fails the build if a forbidden call appears here.
const NO_SUBMIT_GUARD = `(() => {
  const noop = function () {};
  HTMLFormElement.prototype.submit = noop;
  HTMLFormElement.prototype.requestSubmit = noop;
  window.addEventListener('submit', (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, true);
})();`;

export interface Leak {
  targetHost: string;
  vendorName?: string;
  fieldType: FieldType;
  matchKind: MatchKind;
  transport: Transport;
  blocked: boolean;
}

export interface AuditResult {
  url: string;
  finalUrl: string;
  site: string;
  ok: boolean;
  error?: string;
  /** Set when the site refused the automated browser (bot protection). We never try to get around it. */
  blockedBy?: string;
  fieldsTested: FieldType[];
  /** Attributes/labels of visible inputs the classifier did not recognize. Never values. */
  unrecognizedFields?: string[];
  leaks: Leak[];
  thirdPartyHosts: string[];
  requests: number;
  durationMs: number;
}

export interface AuditOptions {
  waitMs: number;
  maxWaitMs: number;
  fieldWaitMs: number;
  timeoutMs: number;
  block: boolean;
  userAgentSuffix?: string;
}

const TRANSPORT_BY_TYPE: Record<string, Transport> = {
  fetch: 'fetch',
  xhr: 'xhr',
  ping: 'beacon',
  image: 'image',
  script: 'script',
  document: 'iframe',
  websocket: 'websocket',
};

interface Probe extends FieldDescriptor {
  visible: boolean;
  editable: boolean;
  maxLength: number;
}

const PROBE = (el: Element): Probe => {
  const input = el as HTMLInputElement;
  const r = input.getBoundingClientRect();
  const s = getComputedStyle(input);
  const labelled = input.getAttribute('aria-labelledby');
  const label =
    input.labels?.[0]?.textContent ??
    (labelled ? labelled.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : '');
  return {
    tagName: input.tagName.toLowerCase(),
    type: input.type ?? 'text',
    name: input.name ?? '',
    id: input.id ?? '',
    autocomplete: input.getAttribute('autocomplete') ?? '',
    placeholder: input.placeholder ?? '',
    ariaLabel: input.getAttribute('aria-label') ?? '',
    label: label ?? '',
    maxLength: input.maxLength ?? -1,
    visible: r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0,
    editable: !input.disabled && !input.readOnly,
  };
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const QUIET_MS = 1500;

interface Target {
  handle: ElementHandle<Node>;
  probe: Probe;
  field: FieldType;
}

const CHALLENGE = /just a moment|attention required|access denied|verify (it['’]?s|that) (you|you are human)|are you (a )?(robot|human)|security (check|verification)|captcha|pardon our interruption|request blocked|bot (detection|protection)/i;

/** Recognizes bot walls (Cloudflare, Akamai, PerimeterX, DataDome...) by status code and challenge page title. */
export function botWall(status: number, title: string): string | undefined {
  if (CHALLENGE.test(title)) return status ? `HTTP ${status}, "${title.slice(0, 40)}"` : `"${title.slice(0, 40)}"`;
  if (status === 403 || status === 429) return `HTTP ${status}`;
  return undefined;
}

const SKIP_TYPES = new Set(['hidden', 'checkbox', 'radio', 'submit', 'button', 'reset', 'image', 'file', 'range', 'color', 'search']);

/** Visible, editable inputs the classifier recognizes. Polls briefly because SPAs render forms late. */
async function findFields(page: Page, waitMs: number): Promise<{ targets: Target[]; unrecognized: string[] }> {
  const deadline = Date.now() + waitMs;
  for (;;) {
    const targets: Target[] = [];
    const unrecognized: string[] = [];
    for (const handle of await page.locator('input, textarea').elementHandles()) {
      const probe = await handle.evaluate(PROBE).catch(() => null);
      if (!probe?.visible || !probe.editable) continue;
      const field = classifyField(probe);
      if (field) targets.push({ handle, probe, field });
      else if (!SKIP_TYPES.has((probe.type ?? 'text').toLowerCase())) {
        const hint = [probe.type, probe.name, probe.id, probe.autocomplete, probe.placeholder, probe.ariaLabel, probe.label]
          .filter(Boolean)
          .join(' | ')
          .replace(/\s+/g, ' ')
          .slice(0, 120);
        unrecognized.push(hint);
      }
    }
    if (targets.length || Date.now() >= deadline) return { targets, unrecognized };
    await sleep(500);
  }
}

export async function auditUrl(browser: Browser, url: string, opts: AuditOptions): Promise<AuditResult> {
  const started = Date.now();
  const detector = new LeakDetector();
  const leaks = new Map<string, Leak>();
  const thirdPartyHosts = new Set<string>();
  const fieldsTested: FieldType[] = [];
  let pageUrl = url;
  let requests = 0;
  let lastThirdParty = 0;
  let unrecognized: string[] = [];

  const baseUa = opts.userAgentSuffix ? await defaultUserAgent(browser) : undefined;
  const context = await browser.newContext({
    serviceWorkers: 'block',
    locale: 'en-US',
    viewport: { width: 1280, height: 900 },
    ...(baseUa ? { userAgent: `${baseUa} ${opts.userAgentSuffix}` } : {}),
  });
  await context.addInitScript(NO_SUBMIT_GUARD);

  const record = (req: Request): boolean => {
    const target = req.url();
    if (!isThirdParty(pageUrl, target)) return false;
    const host = parseUrl(target)?.hostname ?? '';
    thirdPartyHosts.add(host);
    lastThirdParty = Date.now();
    if (detector.fieldCount === 0) return false;
    const body = req.postDataBuffer() ?? undefined;
    const ins = detector.inspect(pageUrl, { url: target, body });
    const transport = TRANSPORT_BY_TYPE[req.resourceType()] ?? 'request';
    for (const h of ins.hits) {
      const key = `${host}|${h.fieldType}|${h.matchKind}|${transport}`;
      if (!leaks.has(key)) {
        leaks.set(key, {
          targetHost: host,
          ...(ins.vendorName ? { vendorName: ins.vendorName } : {}),
          fieldType: h.fieldType,
          matchKind: h.matchKind,
          transport,
          blocked: opts.block,
        });
      }
    }
    return ins.hits.length > 0;
  };

  const routed = new WeakSet<Request>();
  await context.route('**/*', async (route: Route) => {
    const req = route.request();
    routed.add(req);
    requests++;
    // Leaking requests are aborted by default so the synthetic data never even reaches the vendor.
    if (record(req) && opts.block) return route.abort('blockedbyclient').catch(() => undefined);
    return route.fallback().catch(() => undefined);
  });
  context.on('request', (req) => {
    if (!routed.has(req)) {
      requests++;
      record(req);
    }
  });

  const page = await context.newPage();
  page.setDefaultTimeout(opts.timeoutMs);
  try {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: opts.timeoutMs });
    pageUrl = page.url();
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
    pageUrl = page.url();

    const status = response?.status() ?? 0;
    const title = await page.title().catch(() => '');
    const blockedBy = botWall(status, title);
    if (blockedBy || status >= 400) {
      return {
        url,
        finalUrl: page.url(),
        site: siteOf(parseUrl(page.url())?.hostname ?? ''),
        ok: false,
        error: blockedBy ? `site blocked automated browsers (${blockedBy})` : `HTTP ${status}`,
        ...(blockedBy ? { blockedBy } : {}),
        fieldsTested,
        leaks: [],
        thirdPartyHosts: [...thirdPartyHosts].sort(),
        requests,
        durationMs: Date.now() - started,
      };
    }

    const found = await findFields(page, opts.fieldWaitMs);
    unrecognized = found.unrecognized;
    for (const [i, { handle, probe, field }] of found.targets.entries()) {
      const value = syntheticValue(field, probe);
      if (!value) continue;
      // Index first, so requests fired synchronously by input handlers are already matched.
      detector.setField(i, field, value);
      const filled = await handle
        .fill(value, { timeout: 3000 })
        .then(() => true)
        .catch(() => false);
      if (!filled) {
        detector.setField(i, null, '');
        continue;
      }
      const actual = await handle.inputValue().catch(() => value);
      if (actual && actual !== value) detector.setField(i, field, actual);
      await handle
        .evaluate((el) => {
          el.dispatchEvent(new Event('change', { bubbles: true }));
          el.dispatchEvent(new FocusEvent('blur'));
          el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
          (el as HTMLElement).blur();
        })
        .catch(() => undefined);
      fieldsTested.push(field);
      await sleep(150);
    }

    // Pixels often batch or debounce. Wait at least waitMs, then until third-party
    // traffic has been quiet for QUIET_MS, capped at maxWaitMs.
    const filledAt = Date.now();
    await sleep(opts.waitMs);
    while (Date.now() - filledAt < opts.maxWaitMs && Date.now() - lastThirdParty < QUIET_MS) await sleep(250);

    for (const [text, transport] of [[await page.title().catch(() => ''), 'title'], [page.url(), 'url']] as const) {
      for (const h of detector.inspectExposure(pageUrl, text, transport).hits) {
        const host = parseUrl(pageUrl)?.hostname ?? '';
        leaks.set(`${host}|${h.fieldType}|${h.matchKind}|${transport}`, {
          targetHost: host,
          fieldType: h.fieldType,
          matchKind: h.matchKind,
          transport,
          blocked: false,
        });
      }
    }

    return {
      url,
      finalUrl: page.url(),
      site: siteOf(parseUrl(page.url())?.hostname ?? ''),
      ok: true,
      fieldsTested,
      ...(unrecognized.length ? { unrecognizedFields: unrecognized } : {}),
      leaks: [...leaks.values()],
      thirdPartyHosts: [...thirdPartyHosts].sort(),
      requests,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    return {
      url,
      finalUrl: page.url(),
      site: siteOf(parseUrl(url)?.hostname ?? ''),
      ok: false,
      error: err instanceof Error ? err.message.split('\n')[0]! : String(err),
      fieldsTested,
      leaks: [...leaks.values()],
      thirdPartyHosts: [...thirdPartyHosts].sort(),
      requests,
      durationMs: Date.now() - started,
    };
  } finally {
    await context.close().catch(() => undefined);
  }
}

let cachedUa: string | undefined;
async function defaultUserAgent(browser: Browser): Promise<string> {
  if (cachedUa) return cachedUa;
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  cachedUa = await page.evaluate(() => navigator.userAgent);
  await ctx.close();
  return cachedUa;
}

