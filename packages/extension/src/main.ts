import {
  LeakDetector,
  classifyField,
  classifyValue,
  randomId,
  toFindings,
  type FieldType,
  type Finding,
  type Inspection,
  type Transport,
} from '@beforesubmit/core';
import { TAG, type FromPage, type ToPage } from './shared.js';

// Runs in the page's MAIN world at document_start, before any page script.
// Everything lives in this closure: no globals, no DOM attributes, no eval,
// no innerHTML, so pages cannot read the index and strict CSP/Trusted Types pages work.
(() => {
  const w = window;
  const native = {
    fetch: w.fetch,
    xhrOpen: XMLHttpRequest.prototype.open,
    xhrSend: XMLHttpRequest.prototype.send,
    beacon: Navigator.prototype.sendBeacon,
    setAttribute: Element.prototype.setAttribute,
    wsSend: WebSocket.prototype.send,
    pushState: History.prototype.pushState,
    replaceState: History.prototype.replaceState,
    titleDesc: Object.getOwnPropertyDescriptor(Document.prototype, 'title'),
    srcDesc: {
      image: Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src'),
      script: Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src'),
      iframe: Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src'),
    },
    Response: w.Response,
    setTimeout: w.setTimeout.bind(w),
  };

  // Wrappers must look native: anti-bot and fingerprinting scripts compare
  // Function.prototype.toString() and .length, and throw or misbehave when they differ.
  const natives = new WeakMap<object, object>();
  const nativeToString = Function.prototype.toString;
  const disguise = <T extends object>(fake: T, real: object | undefined): T => {
    if (!real) return fake;
    natives.set(fake, real);
    try {
      Object.defineProperty(fake, 'length', { value: (real as { length: number }).length, configurable: true });
      Object.defineProperty(fake, 'name', { value: (real as { name: string }).name, configurable: true });
    } catch {
      /* keep defaults */
    }
    return fake;
  };
  Function.prototype.toString = disguise({ toString(this: unknown) {
    return nativeToString.call((typeof this === 'function' && natives.get(this)) || this);
  } }.toString, nativeToString);

  const detector = new LeakDetector();
  const kinds = new WeakMap<Element, FieldType | null>();
  const seen = new Set<string>();
  const settings: Omit<ToPage, 'type'> = { mode: 'block', allowlisted: false, wantSalted: false };
  let port: MessagePort | null = null;
  let queue: Finding[] = [];

  const pageUrl = (): string => {
    if (/^https?:$/.test(location.protocol)) return location.href;
    const ancestors = (location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins;
    return ancestors?.[0] ?? document.referrer ?? location.href;
  };

  const resolve = (url: unknown): string => {
    try {
      return new URL(String(url), document.baseURI).href;
    } catch {
      return String(url);
    }
  };

  function post(msg: FromPage): void {
    if (port) port.postMessage(msg);
    else if (msg.type === 'findings') queue.push(...msg.findings);
  }

  function report(findings: Finding[]): void {
    const fresh = findings.filter((f) => {
      const k = `${f.targetHost}|${f.fieldType}|${f.matchKind}|${f.transport}|${f.evidenceDigest}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (fresh.length) post({ type: 'findings', findings: fresh });
  }

  /** Returns true when the request must not leave the browser. Must stay synchronous. */
  function verdict(url: string, body: unknown, transport: Transport): boolean {
    if (detector.fieldCount === 0) return false;
    let ins: Inspection;
    try {
      ins = detector.inspect(pageUrl(), { url, body });
    } catch {
      return false;
    }
    if (!ins.thirdParty || ins.hits.length === 0) return false;
    const blocked = settings.mode === 'block' && !settings.allowlisted;
    report(toFindings(ins, { pageOrigin: location.origin, transport, blocked }));
    return blocked;
  }

  const thirdPartyWithFields = (url: string): boolean =>
    detector.fieldCount > 0 && detector.inspect(pageUrl(), { url }).thirdParty;

  // ---- field tracking -------------------------------------------------------

  function labelOf(el: HTMLInputElement | HTMLTextAreaElement): string | undefined {
    const byFor = el.labels?.[0]?.textContent;
    if (byFor) return byFor;
    const ids = el.getAttribute('aria-labelledby');
    if (!ids) return undefined;
    return ids
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
  }

  function classify(el: HTMLInputElement | HTMLTextAreaElement): FieldType | null {
    let t = kinds.get(el);
    if (t === undefined) {
      const label = labelOf(el);
      t = classifyField({
        type: el instanceof HTMLInputElement ? el.type : 'text',
        name: el.name,
        id: el.id,
        autocomplete: el.getAttribute('autocomplete') ?? '',
        placeholder: el.placeholder,
        ariaLabel: el.getAttribute('aria-label') ?? '',
        ...(label ? { label } : {}),
      });
      kinds.set(el, t);
    }
    return t ?? classifyValue(el.value);
  }

  // Capture listeners on window run before any page or tracker listener, so the
  // index already holds the new value when a blur/input handler tries to send it.
  function track(e: Event): void {
    const el = (e.composedPath?.()[0] ?? e.target) as EventTarget | null;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
    detector.setField(el, classify(el), el.value);
    scheduleSideChecks();
  }
  for (const type of ['input', 'change', 'focusout', 'keyup']) w.addEventListener(type, track, true);

  let sideTimer = 0;
  function scheduleSideChecks(): void {
    if (sideTimer) return;
    sideTimer = native.setTimeout(() => {
      sideTimer = 0;
      checkExposure();
      if (settings.wantSalted && port) post({ type: 'salted', salt: saltedSecret, entries: detector.saltedIndex(saltedSecret) });
    }, 250);
  }
  const saltedSecret = randomId();

  function checkExposure(): void {
    if (detector.fieldCount === 0) return;
    const page = pageUrl();
    for (const [text, transport] of [[document.title, 'title'], [location.href, 'url']] as const) {
      const ins = detector.inspectExposure(page, text, transport);
      if (ins.hits.length) report(toFindings(ins, { pageOrigin: location.origin, transport, blocked: false }));
    }
  }

  // ---- interception ---------------------------------------------------------

  const blockedResponse = () => new native.Response(null, { status: 204, statusText: 'Blocked by beforesubmit' });

  w.fetch = disguise({ fetch(this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    try {
      const isRequest = input instanceof Request;
      const url = resolve(isRequest ? input.url : input instanceof URL ? input.href : input);
      const body = init?.body;
      if (body == null && isRequest && input.body && thirdPartyWithFields(url)) {
        return input
          .clone()
          .text()
          .then((text) => (verdict(url, text, 'fetch') ? blockedResponse() : native.fetch.call(this, input, init)));
      }
      if (body instanceof Blob && thirdPartyWithFields(url)) {
        return body.text().then((text) => (verdict(url, text, 'fetch') ? blockedResponse() : native.fetch.call(this, input, init)));
      }
      if (verdict(url, body, 'fetch')) return Promise.resolve(blockedResponse());
    } catch {
      /* never break the page */
    }
    return native.fetch.call(this, input, init);
  } }.fetch as typeof w.fetch, native.fetch);

  const xhrUrls = new WeakMap<XMLHttpRequest, string>();
  XMLHttpRequest.prototype.open = disguise({ open(this: XMLHttpRequest, ...args: unknown[]) {
    xhrUrls.set(this, resolve(args[1]));
    return (native.xhrOpen as (...a: unknown[]) => void).apply(this, args);
  } }.open as typeof XMLHttpRequest.prototype.open, native.xhrOpen);

  XMLHttpRequest.prototype.send = disguise({ send(this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const url = xhrUrls.get(this);
    if (url && verdict(url, body, 'xhr')) {
      // Answer with an empty 204 instead of an error: error paths make pages throw and
      // make error trackers record the blocked URL (with the PII in it) as a breadcrumb.
      native.setTimeout(() => {
        const empty = this.responseType === '' || this.responseType === 'text' ? '' : null;
        for (const [k, v] of [['readyState', 4], ['status', 204], ['statusText', 'No Content'], ['response', empty], ['responseText', ''], ['responseURL', url]] as const) {
          try {
            Object.defineProperty(this, k, { configurable: true, get: () => v });
          } catch {
            /* non-configurable in this engine; events still fire */
          }
        }
        for (const type of ['readystatechange', 'load', 'loadend']) {
          this.dispatchEvent(type === 'readystatechange' ? new Event(type) : new ProgressEvent(type));
        }
      }, 0);
      return;
    }
    return native.xhrSend.call(this, body);
  } }.send, native.xhrSend);

  Navigator.prototype.sendBeacon = disguise({ sendBeacon(this: Navigator, url: string | URL, data?: BodyInit | null) {
    const abs = resolve(url);
    try {
      // Blob bodies cannot be read synchronously. Report success to the page, read
      // the blob, and only forward it if it is clean.
      if (data instanceof Blob && thirdPartyWithFields(abs)) {
        void data.text().then((text) => {
          if (!verdict(abs, text, 'beacon')) native.beacon.call(this, url, data);
        });
        return true;
      }
      if (verdict(abs, data, 'beacon')) return true;
    } catch {
      /* fall through */
    }
    return native.beacon.call(this, url, data);
  } }.sendBeacon, native.beacon);

  const srcHooks: Array<[typeof HTMLElement, PropertyDescriptor | undefined, Transport]> = [
    [HTMLImageElement, native.srcDesc.image, 'image'],
    [HTMLScriptElement, native.srcDesc.script, 'script'],
    [HTMLIFrameElement, native.srcDesc.iframe, 'iframe'],
  ];
  for (const [Ctor, desc, transport] of srcHooks) {
    if (!desc?.set) continue;
    const set_ = desc.set;
    Object.defineProperty(Ctor.prototype, 'src', {
      ...desc,
      set: disguise({ set(this: HTMLElement, v: unknown) {
        if (verdict(resolve(v), undefined, transport)) return;
        set_.call(this, v);
      } }.set, set_),
    });
  }

  const transportOf = (el: Element): Transport | null =>
    el instanceof HTMLImageElement ? 'image' : el instanceof HTMLScriptElement ? 'script' : el instanceof HTMLIFrameElement ? 'iframe' : null;

  Element.prototype.setAttribute = disguise({ setAttribute(this: Element, name: string, value: string) {
    if (typeof name === 'string' && name.toLowerCase() === 'src') {
      const t = transportOf(this);
      if (t && verdict(resolve(value), undefined, t)) return;
    }
    return native.setAttribute.call(this, name, value);
  } }.setAttribute, native.setAttribute);

  WebSocket.prototype.send = disguise({ send(this: WebSocket, data: string | ArrayBufferLike | Blob | ArrayBufferView) {
    if (typeof data === 'string' || data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
      if (verdict(this.url, data, 'websocket')) return;
    }
    return native.wsSend.call(this, data);
  } }.send, native.wsSend);

  History.prototype.pushState = disguise({ pushState(this: History, ...args: Parameters<History['pushState']>) {
    const r = native.pushState.apply(this, args);
    scheduleSideChecks();
    return r;
  } }.pushState, native.pushState);
  History.prototype.replaceState = disguise({ replaceState(this: History, ...args: Parameters<History['replaceState']>) {
    const r = native.replaceState.apply(this, args);
    scheduleSideChecks();
    return r;
  } }.replaceState, native.replaceState);
  if (native.titleDesc?.set) {
    const setTitle = native.titleDesc.set;
    Object.defineProperty(Document.prototype, 'title', {
      ...native.titleDesc,
      set: disguise({ set(this: Document, v: string) {
        setTitle.call(this, v);
        scheduleSideChecks();
      } }.set, setTitle),
    });
  }

  // ---- private channel to the ISOLATED content script -----------------------
  // The content script transfers a MessagePort with its first message. Our capture
  // listener is registered before any page script, so we see it first, stop it from
  // reaching page listeners, and ignore every later look-alike (first one wins).
  const onMessage = (e: MessageEvent) => {
    const data = e.data as Record<string, unknown> | null;
    if (!data || typeof data !== 'object' || data[TAG] !== 'port' || !e.ports[0]) return;
    e.stopImmediatePropagation();
    w.removeEventListener('message', onMessage, true);
    port = e.ports[0];
    port.onmessage = (m: MessageEvent<ToPage>) => {
      if (m.data?.type !== 'settings') return;
      settings.mode = m.data.mode === 'observe' ? 'observe' : 'block';
      settings.allowlisted = m.data.allowlisted === true;
      settings.wantSalted = m.data.wantSalted === true;
    };
    if (queue.length) {
      port.postMessage({ type: 'findings', findings: queue } satisfies FromPage);
      queue = [];
    }
  };
  w.addEventListener('message', onMessage, true);
})();
