import { sanitizeFinding, siteOf, type Finding } from '@beforesubmit/core';
import { Banner } from './banner.js';
import { DEFAULT_SETTINGS, TAG, type FromPage, type Settings, type ToBackground, type ToContent, type ToPage } from './shared.js';

declare const __FIREFOX__: boolean;

// Must run synchronously at document_start: the port has to be in flight before
// any page script can post a look-alike message.
const channel = new MessageChannel();
window.postMessage({ [TAG]: 'port' }, '*', [channel.port2]);

const isTop = window === window.top;
const site = siteOf(location.hostname);
const send = (msg: ToBackground) => chrome.runtime.sendMessage(msg).catch(() => undefined);

let banner: Banner | null = null;
function showBanner(findings: Finding[]): void {
  if (!isTop) return;
  banner ??= new Banner(document, {
    onAllowlist: async () => {
      await send({ type: 'allowlist', site, allowed: true });
      return `· ${site} allowlisted, observing only`;
    },
  });
  banner.add(findings);
}

function pushSettings(s: Settings): void {
  const msg: ToPage = {
    type: 'settings',
    mode: s.mode,
    allowlisted: s.allowlist.includes(site),
    wantSalted: __FIREFOX__,
  };
  channel.port1.postMessage(msg);
}

channel.port1.onmessage = (e: MessageEvent<FromPage>) => {
  const msg = e.data;
  if (msg?.type === 'findings' && Array.isArray(msg.findings)) {
    const findings = msg.findings.map(sanitizeFinding).filter((f): f is Finding => f !== null);
    if (!findings.length) return;
    void send({ type: 'findings', findings });
    showBanner(findings);
  } else if (msg?.type === 'salted' && __FIREFOX__) {
    void send({ type: 'salted', salt: String(msg.salt), entries: msg.entries });
  }
};

void chrome.storage.local.get('settings').then((r) => pushSettings({ ...DEFAULT_SETTINGS, ...(r.settings as Partial<Settings>) }));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) pushSettings({ ...DEFAULT_SETTINGS, ...(changes.settings.newValue as Partial<Settings>) });
});

chrome.runtime.onMessage.addListener((msg: ToContent) => {
  if (msg?.type === 'show' && Array.isArray(msg.findings)) {
    showBanner(msg.findings.map(sanitizeFinding).filter((f): f is Finding => f !== null));
  }
});
