import { MATCH_LABELS, SHORT_FIELD_LABELS, TRANSPORT_LABELS, siteOf, type Finding } from '@beforesubmit/core';
import { REPORT_LINKS, download, evidenceFile, type Mode, type PopupState, type ToBackground } from './shared.js';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const send = <T>(msg: ToBackground) => chrome.runtime.sendMessage(msg) as Promise<T>;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: Array<Node | string>) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}

async function render(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url ? new URL(tab.url) : null;
  const site = url && /^https?:$/.test(url.protocol) ? siteOf(url.hostname) : null;
  const state = await send<PopupState>({ type: 'state', ...(tab?.id !== undefined ? { tabId: tab.id } : {}) });
  const { settings } = state;
  const allowlisted = !!site && settings.allowlist.includes(site);

  $('count').textContent = String(state.tabCount);
  $('count-label').textContent = state.tabCount === 1 ? 'leak caught on this tab' : 'leaks caught on this tab';
  $('site').textContent = site ?? 'No website in this tab';

  for (const mode of ['block', 'observe'] as Mode[]) {
    const b = $(`mode-${mode}`);
    b.setAttribute('aria-pressed', String(settings.mode === mode));
    b.onclick = () => void send({ type: 'set-mode', mode }).then(render);
  }

  const allow = $<HTMLInputElement>('allow');
  allow.checked = allowlisted;
  allow.disabled = !site;
  allow.onchange = () => site && void send({ type: 'allowlist', site, allowed: allow.checked }).then(render);

  const origin = url?.origin;
  const recent = state.findings.filter((f) => f.pageOrigin === origin).slice(-8).reverse();
  const list = $('findings');
  list.replaceChildren(
    ...(recent.length
      ? recent.map((f: Finding) =>
          h(
            'li',
            f.blocked ? 'blocked' : '',
            h('b', '', f.vendorName ?? f.targetHost),
            ` · ${SHORT_FIELD_LABELS[f.fieldType]} · ${MATCH_LABELS[f.matchKind]} · ${TRANSPORT_LABELS[f.transport]}`,
          ),
        )
      : [h('li', 'empty', 'Nothing caught on this page yet.')]),
  );

  $('export').onclick = () => download(evidenceFile(state.findings, 'all sites'), `beforesubmit-evidence-${Date.now()}.json`);
  $('clear').onclick = () => void send({ type: 'clear' }).then(render);

  $('links').replaceChildren(
    ...REPORT_LINKS.map((l) => {
      const a = h('a', '', l.label);
      a.href = l.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      return a;
    }),
  );
}

void render();
