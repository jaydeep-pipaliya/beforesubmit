import { sha256Hex } from './hash.js';
import { extract, lookupKeys, type Extracted } from './inspect.js';
import { isThirdParty, parseUrl, vendorFor } from './site.js';
import { FIELD_TYPES, MATCH_KINDS, type FieldType, type Finding, type Hit, type Inspection, type MatchKind, type RequestLike, type Transport } from './types.js';
import { buildVariants } from './variants.js';

interface Entry {
  fieldType: FieldType;
  matchKind: MatchKind;
  token: string;
}

export function randomId(bytes = 16): string {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  let s = '';
  for (const b of buf) s += b.toString(16).padStart(2, '0');
  return s;
}

const hasLetterOrSpace = /[^\d]/;

/**
 * Holds what the user typed for one page and answers "does this request carry it?".
 * Values and their variants live only inside this object; nothing it returns
 * contains them. Kept free of DOM and extension APIs so the same engine powers the
 * extension, the CLI and the tests.
 */
export class LeakDetector {
  readonly salt: string;
  private readonly fields = new Map<unknown, { fieldType: FieldType; value: string }>();
  private index: Map<string, Entry> | null = null;
  private needles: Entry[] = [];

  constructor(salt: string = randomId()) {
    this.salt = salt;
  }

  setField(key: unknown, fieldType: FieldType | null, value: string): void {
    const prev = this.fields.get(key);
    if (!fieldType || !value.trim()) {
      if (prev) {
        this.fields.delete(key);
        this.index = null;
      }
      return;
    }
    if (prev && prev.fieldType === fieldType && prev.value === value) return;
    this.fields.set(key, { fieldType, value });
    this.index = null;
  }

  clear(): void {
    this.fields.clear();
    this.index = null;
  }

  get fieldCount(): number {
    return this.fields.size;
  }

  get fieldTypes(): FieldType[] {
    return [...new Set([...this.fields.values()].map((f) => f.fieldType))];
  }

  private build(): Map<string, Entry> {
    if (this.index) return this.index;
    const index = new Map<string, Entry>();
    const needles: Entry[] = [];
    for (const { fieldType, value } of this.fields.values()) {
      for (const v of buildVariants(value, fieldType)) {
        const key = v.matchKind.endsWith('_hex') ? v.token.toLowerCase() : v.token;
        const entry = { fieldType, matchKind: v.matchKind, token: v.token };
        if (!index.has(key)) index.set(key, entry);
        if (v.matchKind === 'plaintext' && v.token.length >= 6 && hasLetterOrSpace.test(v.token)) {
          needles.push({ ...entry, token: v.token.toLowerCase() });
        }
      }
    }
    this.needles = needles;
    this.index = index;
    return index;
  }

  digest(token: string): string {
    return sha256Hex(`${this.salt}|${token}`).slice(0, 16);
  }

  matchExtracted(ex: Extracted): Hit[] {
    if (this.fields.size === 0) return [];
    const index = this.build();
    const hits = new Map<string, Hit>();
    const add = (e: Entry) => {
      const k = `${e.fieldType}|${e.matchKind}`;
      if (!hits.has(k)) hits.set(k, { fieldType: e.fieldType, matchKind: e.matchKind, evidenceDigest: this.digest(e.token) });
    };
    for (const tok of ex.tokens) {
      for (const key of lookupKeys(tok)) {
        const e = index.get(key);
        if (e) {
          add(e);
          break;
        }
      }
    }
    for (const n of this.needles) if (ex.text.includes(n.token)) add(n);
    return [...hits.values()];
  }

  match(text: string): Hit[] {
    return this.matchExtracted(extract(null, text));
  }

  /** Full verdict for one outgoing request. First-party requests are never matched. */
  inspect(pageUrl: string, req: RequestLike): Inspection {
    const url = parseUrl(req.url, pageUrl);
    const targetHost = url?.hostname ?? '';
    const thirdParty = isThirdParty(pageUrl, req.url);
    const vendorName = targetHost ? vendorFor(targetHost) : undefined;
    const base: Inspection = { targetHost, thirdParty, hits: [], truncated: false, ...(vendorName ? { vendorName } : {}) };
    if (!thirdParty || this.fields.size === 0) return base;
    const ex = extract(url?.href ?? req.url, req.body);
    return { ...base, hits: this.matchExtracted(ex), truncated: ex.truncated };
  }

  /** PII written into document.title or the address bar, where every third-party script can read it. */
  inspectExposure(pageUrl: string, text: string, transport: 'title' | 'url'): Inspection {
    const host = parseUrl(pageUrl)?.hostname ?? '';
    const ex = transport === 'url' ? extract(text) : extract(null, text);
    return { targetHost: host, thirdParty: false, hits: this.matchExtracted(ex), truncated: ex.truncated };
  }

  /** Salted digests of every variant, for matchers that must not hold raw values or raw hashes. */
  saltedIndex(salt: string): Array<[string, FieldType, MatchKind]> {
    const out: Array<[string, FieldType, MatchKind]> = [];
    for (const [key, e] of this.build()) out.push([saltedKey(salt, key), e.fieldType, e.matchKind]);
    return out;
  }
}

export const saltedKey = (salt: string, token: string): string => sha256Hex(`${salt}\u0000${token}`).slice(0, 32);

/**
 * Matches against a salted index only. Used by the Firefox network listener, which
 * lives outside the page and is never given raw input or unsalted hashes.
 */
export class SaltedMatcher {
  private readonly index: Map<string, { fieldType: FieldType; matchKind: MatchKind }>;

  constructor(private readonly salt: string, entries: Array<[string, FieldType, MatchKind]>) {
    this.index = new Map(entries.map(([k, fieldType, matchKind]) => [k, { fieldType, matchKind }]));
  }

  get size(): number {
    return this.index.size;
  }

  inspect(pageUrl: string, req: RequestLike, maxTokens = 4000): Inspection {
    const url = parseUrl(req.url, pageUrl);
    const targetHost = url?.hostname ?? '';
    const vendorName = targetHost ? vendorFor(targetHost) : undefined;
    const thirdParty = isThirdParty(pageUrl, req.url);
    const base: Inspection = { targetHost, thirdParty, hits: [], truncated: false, ...(vendorName ? { vendorName } : {}) };
    if (!thirdParty || this.index.size === 0) return base;
    const ex = extract(url?.href ?? req.url, req.body);
    const hits = new Map<string, Hit>();
    let n = 0;
    for (const tok of ex.tokens) {
      if (++n > maxTokens) break;
      for (const key of lookupKeys(tok)) {
        const salted = saltedKey(this.salt, key);
        const e = this.index.get(salted);
        if (e) {
          hits.set(`${e.fieldType}|${e.matchKind}`, { ...e, evidenceDigest: salted.slice(0, 16) });
          break;
        }
      }
    }
    return { ...base, hits: [...hits.values()], truncated: ex.truncated || n > maxTokens };
  }
}

export function toFindings(
  inspection: Inspection,
  ctx: { pageOrigin: string; transport: Transport; blocked: boolean; now?: number },
): Finding[] {
  const timestamp = ctx.now ?? Date.now();
  return inspection.hits.map((h) => ({
    id: randomId(8),
    timestamp,
    pageOrigin: ctx.pageOrigin,
    targetHost: inspection.targetHost,
    ...(inspection.vendorName ? { vendorName: inspection.vendorName } : {}),
    fieldType: h.fieldType,
    matchKind: h.matchKind,
    transport: ctx.transport,
    blocked: ctx.blocked,
    evidenceDigest: h.evidenceDigest,
  }));
}

const TRANSPORTS = new Set<string>(['fetch', 'xhr', 'beacon', 'image', 'script', 'iframe', 'websocket', 'webrequest', 'request', 'title', 'url']);

/** Rebuilds a Finding from known fields only, so a buggy or hostile caller cannot smuggle extra data into storage. */
export function sanitizeFinding(f: Finding): Finding | null {
  if (!f || !(FIELD_TYPES as readonly string[]).includes(f.fieldType)) return null;
  if (!(MATCH_KINDS as readonly string[]).includes(f.matchKind) || !TRANSPORTS.has(f.transport)) return null;
  return {
    id: String(f.id),
    timestamp: Number(f.timestamp),
    pageOrigin: String(f.pageOrigin),
    targetHost: String(f.targetHost),
    ...(f.vendorName ? { vendorName: String(f.vendorName) } : {}),
    fieldType: f.fieldType,
    matchKind: f.matchKind,
    transport: f.transport,
    blocked: Boolean(f.blocked),
    evidenceDigest: String(f.evidenceDigest).replace(/[^0-9a-f]/g, '').slice(0, 32),
  };
}
