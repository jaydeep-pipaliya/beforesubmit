import { FIELD_LABELS, MATCH_LABELS, TRANSPORT_LABELS, headline, type Finding } from '@beforesubmit/core';
import { download, evidenceFile, mostSevere } from './shared.js';

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.wrap { position: fixed; top: 0; left: 0; right: 0; z-index: 2147483647; font: 500 14.5px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #fff; }
.bar { display: flex; align-items: center; gap: 12px; padding: 11px 16px; background: #d1001f; box-shadow: 0 6px 24px rgba(120, 0, 15, .35); animation: drop .22s cubic-bezier(.2,.8,.2,1); }
.bar.observe { background: #b4001b; }
.icon { flex: none; width: 26px; height: 26px; }
.msg { flex: 1; min-width: 0; letter-spacing: .1px; }
.tag { display: inline-block; margin-right: 8px; padding: 2px 8px; border-radius: 5px; background: #fff; color: #d1001f; font-weight: 800; letter-spacing: .06em; font-size: 13px; vertical-align: 1px; }
.host { font-weight: 700; }
.more { opacity: .85; font-weight: 600; margin-left: 6px; white-space: nowrap; }
.actions { display: flex; gap: 6px; flex: none; }
button { all: unset; cursor: pointer; padding: 7px 10px; border-radius: 7px; border: 1px solid rgba(255,255,255,.65); font: 600 12.5px/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #fff; white-space: nowrap; }
button:hover, button:focus-visible { background: #fff; color: #d1001f; }
button.x { border-color: transparent; font-size: 20px; padding: 4px 8px; }
.details { background: #fff; color: #1a1a1a; border-bottom: 3px solid #d1001f; max-height: 50vh; overflow: auto; padding: 12px 18px 14px; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; box-shadow: 0 10px 24px rgba(0,0,0,.18); }
.details[hidden] { display: none; }
table { border-collapse: collapse; width: 100%; }
th { text-align: left; font-weight: 700; color: #555; padding: 4px 12px 6px 0; }
td { padding: 4px 12px 4px 0; border-top: 1px solid #eee; }
td.b { color: #d1001f; font-weight: 700; }
.foot { margin-top: 8px; color: #666; font: 12px/1.4 system-ui, sans-serif; }
@keyframes drop { from { transform: translateY(-100%); } to { transform: none; } }
@media (prefers-reduced-motion: reduce) { .bar { animation: none; } }
@media (max-width: 760px) { .bar { flex-wrap: wrap; } .actions { width: 100%; } }
`;

const SVG_NS = 'http://www.w3.org/2000/svg';

function icon(doc: Document): SVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const c = doc.createElementNS(SVG_NS, 'circle');
  c.setAttribute('cx', '12');
  c.setAttribute('cy', '12');
  c.setAttribute('r', '11');
  c.setAttribute('fill', '#fff');
  const r = doc.createElementNS(SVG_NS, 'rect');
  r.setAttribute('x', '5');
  r.setAttribute('y', '10');
  r.setAttribute('width', '14');
  r.setAttribute('height', '4');
  r.setAttribute('rx', '1');
  r.setAttribute('fill', '#d1001f');
  svg.append(c, r);
  return svg;
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: Array<Node | string>) {
  const e = Object.assign(doc.createElement(tag), props);
  e.append(...kids);
  return e;
}

export interface BannerActions {
  onAllowlist: () => Promise<string>;
}

/** Red alert rendered in a closed shadow root so page CSS and scripts cannot restyle or read it. */
export class Banner {
  private host: HTMLElement | null = null;
  private root: ShadowRoot | null = null;
  private findings: Finding[] = [];
  private detailsOpen = false;
  private dismissed = false;
  private status = '';

  constructor(private readonly doc: Document, private readonly actions: BannerActions) {}

  add(findings: Finding[]): void {
    const known = new Set(this.findings.map((f) => f.id));
    const fresh = findings.filter((f) => !known.has(f.id));
    if (!fresh.length) return;
    this.findings.push(...fresh);
    this.dismissed = false;
    this.render();
  }

  private mount(): ShadowRoot {
    if (this.root && this.host?.isConnected) return this.root;
    const host = this.doc.createElement('beforesubmit-alert');
    for (const [k, v] of [['position', 'fixed'], ['top', '0'], ['left', '0'], ['right', '0'], ['z-index', '2147483647'], ['display', 'block']]) {
      host.style.setProperty(k!, v!, 'important');
    }
    this.root = host.attachShadow({ mode: 'closed' });
    const style = this.doc.createElement('style');
    style.textContent = CSS;
    this.root.append(style);
    (this.doc.body ?? this.doc.documentElement).appendChild(host);
    this.host = host;
    return this.root;
  }

  private render(): void {
    const top = mostSevere(this.findings);
    if (!top || this.dismissed) return;
    const root = this.mount();
    root.querySelector('.wrap')?.remove();
    const doc = this.doc;

    const text = headline(top);
    const cut = text.indexOf(' · ');
    const tag = text.slice(0, cut);
    const rest = text.slice(cut + 3);
    const msg = el(doc, 'div', { className: 'msg' }, el(doc, 'span', { className: 'tag' }, tag));
    if (rest.startsWith(top.targetHost)) {
      msg.append(el(doc, 'span', { className: 'host' }, top.targetHost), rest.slice(top.targetHost.length));
    } else {
      msg.append(rest);
    }
    const others = this.findings.length - 1;
    if (others > 0) msg.append(el(doc, 'span', { className: 'more' }, `+${others} more`));
    if (this.status) msg.append(el(doc, 'span', { className: 'more' }, this.status));

    const details = el(doc, 'div', { className: 'details', hidden: !this.detailsOpen }, this.table());
    const btn = (label: string, onClick: () => void, cls = '') => {
      const b = el(doc, 'button', { type: 'button', className: cls }, label);
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
      });
      return b;
    };
    const actions = el(
      doc,
      'div',
      { className: 'actions' },
      btn(this.detailsOpen ? 'Hide' : 'Details', () => {
        this.detailsOpen = !this.detailsOpen;
        this.render();
      }),
      btn('Export Evidence (JSON)', () => {
        download(evidenceFile(this.findings, location.origin), `beforesubmit-${location.hostname}-${Date.now()}.json`, doc, root);
      }),
      btn('Allowlist Site', () => {
        void this.actions.onAllowlist().then((s) => {
          this.status = s;
          this.render();
        });
      }),
      btn('×', () => {
        this.dismissed = true;
        root.querySelector('.wrap')?.remove();
      }, 'x'),
    );
    actions.lastElementChild?.setAttribute('aria-label', 'Dismiss');

    const bar = el(doc, 'div', { className: `bar${top.blocked ? '' : ' observe'}` }, icon(doc), msg, actions);
    bar.setAttribute('role', 'alert');
    root.append(el(doc, 'div', { className: 'wrap' }, bar, details));
  }

  private table(): Node {
    const doc = this.doc;
    const head = el(doc, 'tr', {}, ...['Time', 'Sent to', 'Vendor', 'Field', 'Encoding', 'Via', 'Result'].map((h) => el(doc, 'th', {}, h)));
    const rows = [...this.findings]
      .sort((a, b) => a.timestamp - b.timestamp)
      .map((f) =>
        el(
          doc,
          'tr',
          {},
          el(doc, 'td', {}, new Date(f.timestamp).toLocaleTimeString()),
          el(doc, 'td', {}, f.targetHost),
          el(doc, 'td', {}, f.vendorName ?? 'unknown third party'),
          el(doc, 'td', {}, FIELD_LABELS[f.fieldType]),
          el(doc, 'td', {}, MATCH_LABELS[f.matchKind]),
          el(doc, 'td', {}, TRANSPORT_LABELS[f.transport]),
          el(doc, 'td', { className: f.blocked ? 'b' : '' }, f.blocked ? 'blocked' : f.transport === 'title' || f.transport === 'url' ? 'exposed' : 'sent'),
        ),
      );
    const frag = doc.createDocumentFragment();
    frag.append(
      el(doc, 'table', {}, el(doc, 'thead', {}, head), el(doc, 'tbody', {}, ...rows)),
      el(doc, 'div', { className: 'foot' }, 'beforesubmit never stores what you typed. Server-side sharing (e.g. Conversions API) happens off-browser and cannot be seen here.'),
    );
    return frag;
  }
}
