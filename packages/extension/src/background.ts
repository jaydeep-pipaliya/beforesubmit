import { SaltedMatcher, sanitizeFinding, siteOf, toFindings, type Finding } from '@beforesubmit/core';
import { DEFAULT_SETTINGS, type PopupState, type Settings, type ToBackground, type ToContent } from './shared.js';

declare const __FIREFOX__: boolean;

const MAX_FINDINGS = 1000;

interface Stored {
  settings: Settings;
  findings: Finding[];
  tabCounts: Record<string, number>;
}

// The service worker can be killed at any moment, so every piece of state lives in
// storage.local and writes are serialized to avoid lost updates.
let chain: Promise<unknown> = Promise.resolve();
function update<T>(fn: (s: Stored) => T | Promise<T>): Promise<T> {
  const next = chain.then(async () => {
    const s = await load();
    const out = await fn(s);
    await chrome.storage.local.set(s);
    return out;
  });
  chain = next.catch(() => undefined);
  return next;
}

async function load(): Promise<Stored> {
  const r = await chrome.storage.local.get(['settings', 'findings', 'tabCounts']);
  return {
    settings: { ...DEFAULT_SETTINGS, ...(r.settings as Partial<Settings> | undefined) },
    findings: (r.findings as Finding[] | undefined) ?? [],
    tabCounts: (r.tabCounts as Record<string, number> | undefined) ?? {},
  };
}

function badge(tabId: number, count: number): void {
  void chrome.action.setBadgeBackgroundColor({ tabId, color: '#d1001f' }).catch(() => undefined);
  void chrome.action.setBadgeText({ tabId, text: count ? String(Math.min(count, 999)) : '' }).catch(() => undefined);
}

async function record(raw: Finding[], tabId: number | undefined): Promise<Finding[]> {
  const findings = raw.map(sanitizeFinding).filter((f): f is Finding => f !== null);
  if (!findings.length) return [];
  const count = await update((s) => {
    s.findings = [...s.findings, ...findings].slice(-MAX_FINDINGS);
    if (tabId === undefined || tabId < 0) return 0;
    s.tabCounts[tabId] = (s.tabCounts[tabId] ?? 0) + findings.length;
    return s.tabCounts[tabId];
  });
  if (tabId !== undefined && tabId >= 0) badge(tabId, count);
  return findings;
}

chrome.runtime.onMessage.addListener((msg: ToBackground, sender, reply) => {
  const tabId = sender.tab?.id;
  switch (msg?.type) {
    case 'findings':
      void record(msg.findings, tabId).then((findings) => {
        if (tabId !== undefined && sender.frameId && findings.length) {
          void chrome.tabs.sendMessage(tabId, { type: 'show', findings } satisfies ToContent, { frameId: 0 }).catch(() => undefined);
        }
      });
      return false;
    case 'salted':
      if (__FIREFOX__ && tabId !== undefined) setMatcher(tabId, sender.frameId ?? 0, msg.salt, msg.entries);
      return false;
    case 'state':
      void load().then((s) => {
        const tab = msg.tabId;
        const state: PopupState = {
          settings: s.settings,
          tabCount: tab === undefined ? 0 : s.tabCounts[tab] ?? 0,
          findings: s.findings,
        };
        reply(state);
      });
      return true;
    case 'set-mode':
      void update((s) => {
        s.settings.mode = msg.mode === 'observe' ? 'observe' : 'block';
      }).then(() => reply(true));
      return true;
    case 'allowlist':
      void update((s) => {
        const set = new Set(s.settings.allowlist);
        if (msg.allowed) set.add(msg.site);
        else set.delete(msg.site);
        s.settings.allowlist = [...set].sort();
      }).then(() => reply(true));
      return true;
    case 'clear':
      void update((s) => {
        s.findings = [];
        s.tabCounts = {};
      }).then(() => reply(true));
      return true;
    default:
      return false;
  }
});

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status !== 'loading') return;
  matchers.delete(tabId);
  void update((s) => {
    delete s.tabCounts[tabId];
  }).then(() => badge(tabId, 0));
});

chrome.tabs.onRemoved.addListener((tabId) => {
  matchers.delete(tabId);
  void update((s) => {
    delete s.tabCounts[tabId];
  });
});

// ---- Firefox only: network-level safety net ----------------------------------
// Catches what page hooks cannot see (workers, parser-inserted pixels, CSS).
// It only ever holds salted digests sent by the page; never raw input or raw hashes.

const matchers = new Map<number, Map<number, SaltedMatcher>>();
let cachedSettings: Settings = DEFAULT_SETTINGS;

function setMatcher(tabId: number, frameId: number, salt: string, entries: ConstructorParameters<typeof SaltedMatcher>[1]): void {
  let frames = matchers.get(tabId);
  if (!frames) matchers.set(tabId, (frames = new Map()));
  frames.set(frameId, new SaltedMatcher(salt, entries));
}

interface FirefoxRequestDetails {
  tabId: number;
  frameId: number;
  url: string;
  type: string;
  documentUrl?: string;
  originUrl?: string;
  requestBody?: { formData?: Record<string, string[]>; raw?: Array<{ bytes?: ArrayBuffer }> };
}

function bodyOf(d: FirefoxRequestDetails): unknown {
  if (d.requestBody?.formData) return d.requestBody.formData;
  const raw = d.requestBody?.raw?.map((p) => p.bytes).filter((b): b is ArrayBuffer => !!b);
  if (!raw?.length) return undefined;
  const total = new Uint8Array(raw.reduce((n, b) => n + b.byteLength, 0));
  let o = 0;
  for (const b of raw) {
    total.set(new Uint8Array(b), o);
    o += b.byteLength;
  }
  return total;
}

if (__FIREFOX__) {
  void load().then((s) => (cachedSettings = s.settings));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) cachedSettings = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue as Partial<Settings>) };
  });

  const webRequest = (globalThis as unknown as { browser: { webRequest: { onBeforeRequest: { addListener: (...a: unknown[]) => void } } } }).browser.webRequest;
  webRequest.onBeforeRequest.addListener(
    (d: FirefoxRequestDetails) => {
      const frames = matchers.get(d.tabId);
      const page = d.documentUrl ?? d.originUrl;
      if (!frames || !page || d.type === 'main_frame') return {};
      const m = frames.get(d.frameId) ?? frames.get(0);
      if (!m) return {};
      const ins = m.inspect(page, { url: d.url, body: bodyOf(d) });
      if (!ins.thirdParty || !ins.hits.length) return {};
      const blocked = cachedSettings.mode === 'block' && !cachedSettings.allowlist.includes(siteOf(new URL(page).hostname));
      const findings = toFindings(ins, { pageOrigin: new URL(page).origin, transport: 'webrequest', blocked });
      void record(findings, d.tabId).then((f) =>
        chrome.tabs.sendMessage(d.tabId, { type: 'show', findings: f } satisfies ToContent, { frameId: 0 }).catch(() => undefined),
      );
      return { cancel: blocked };
    },
    { urls: ['<all_urls>'] },
    ['blocking', 'requestBody'],
  );
}
