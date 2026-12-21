import { fromBase64, normalizeBase64 } from './hash.js';
import { parseUrl } from './site.js';

/** Bodies beyond this are inspected only up to the cap, so huge uploads never stall the page. */
export const MAX_BODY_BYTES = 512 * 1024;
const MAX_LEAVES = 20_000;
/** Decoding layers (JSON in a string, URL-encoding, Base64, URLs in strings). Object nesting does not count. */
const MAX_DEPTH = 6;
const MAX_NESTING = 64;

export interface Extracted {
  tokens: Set<string>;
  text: string;
  truncated: boolean;
}

const decoder = new TextDecoder('utf-8', { fatal: false });
const strictDecoder = new TextDecoder('utf-8', { fatal: true });

const SPLIT = /[\s"'`,;:&?#{}[\]()<>|\\!*^$~]+/;
const BASE64_LIKE = /^[A-Za-z0-9+/_-]{8,}={0,2}$/;
const HEX_RUN = /[0-9a-f]{32,}/gi;
const PRINTABLE = /^[\x09\x0a\x0d\x20-\x7e\u00a0-\uffff]*$/;

class Collector {
  tokens = new Set<string>();
  parts: string[] = [];
  size = 0;
  leaves = 0;
  truncated = false;

  addUrl(raw: string, depth: number): void {
    const url = parseUrl(raw);
    if (!url) return this.addString(raw, depth);
    this.addString(url.pathname, depth + 1);
    for (const seg of url.pathname.split('/')) if (seg) this.addString(seg, depth + 1);
    for (const [k, v] of url.searchParams) {
      this.addString(k, depth + 1);
      this.addString(v, depth + 1);
    }
    if (url.hash.length > 1) this.addString(url.hash.slice(1), depth + 1);
  }

  addString(input: string, depth: number): void {
    if (!input || this.leaves >= MAX_LEAVES || depth > MAX_DEPTH) return;
    let s = input;
    if (this.size + s.length > MAX_BODY_BYTES * 2) {
      this.truncated = true;
      s = s.slice(0, Math.max(0, MAX_BODY_BYTES * 2 - this.size));
      if (!s) return;
    }
    this.leaves++;
    this.size += s.length;
    this.parts.push(s);
    this.tokenize(s);

    const t = s.trim();
    if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) {
      try {
        this.addValue(JSON.parse(t), depth + 1);
        return;
      } catch {
        /* not JSON */
      }
    }
    if (/^https?:\/\//i.test(t)) this.addUrl(t, depth + 1);
    else if (t.length < MAX_BODY_BYTES && /\bhttps?:\/\/\S/i.test(t)) {
      for (const m of t.match(/\bhttps?:\/\/[^\s"'<>]+/gi) ?? []) this.addUrl(m, depth + 1);
    }
    else if (t.includes('=') && /^[^\s=&]+=[^&]*(&[^\s=&]+=[^&]*)*$/.test(t)) {
      for (const [k, v] of new URLSearchParams(t)) {
        this.addString(k, depth + 1);
        this.addString(v, depth + 1);
      }
    }
    if (t.includes('%')) {
      try {
        const decoded = decodeURIComponent(t.replace(/\+/g, ' '));
        if (decoded !== t) this.addString(decoded, depth + 1);
      } catch {
        /* malformed escape */
      }
    }
    if (BASE64_LIKE.test(t) && t.length <= MAX_BODY_BYTES) {
      const bytes = fromBase64(t);
      if (bytes && bytes.length >= 4) {
        try {
          const text = strictDecoder.decode(bytes);
          if (PRINTABLE.test(text)) this.addString(text, depth + 1);
        } catch {
          /* binary, not text */
        }
      }
    }
  }

  addValue(value: unknown, depth: number, nesting = 0): void {
    if (nesting > MAX_NESTING || this.leaves >= MAX_LEAVES || value == null) return;
    if (typeof value === 'string') return this.addString(value, depth);
    if (typeof value === 'number' || typeof value === 'bigint') return this.addString(String(value), depth);
    if (typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const v of value) this.addValue(v, depth, nesting + 1);
      return;
    }
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      this.addString(k, depth);
      this.addValue(v, depth, nesting + 1);
    }
  }

  addBody(body: unknown): void {
    if (body == null) return;
    if (typeof body === 'string') return this.addString(capString(body, this), 0);
    if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
      return this.addString(capString(body.toString(), this), 0);
    }
    if (typeof FormData !== 'undefined' && body instanceof FormData) {
      for (const [k, v] of body) {
        this.addString(k, 1);
        if (typeof v === 'string') this.addString(capString(v, this), 1);
      }
      return;
    }
    if (body instanceof ArrayBuffer) return this.addBytes(new Uint8Array(body));
    if (ArrayBuffer.isView(body)) {
      return this.addBytes(new Uint8Array(body.buffer, body.byteOffset, body.byteLength));
    }
    if (typeof Blob !== 'undefined' && body instanceof Blob) return;
    if (typeof body === 'object') this.addValue(body, 0);
  }

  addBytes(bytes: Uint8Array): void {
    if (bytes.length > MAX_BODY_BYTES) this.truncated = true;
    this.addString(decoder.decode(bytes.subarray(0, MAX_BODY_BYTES)), 0);
  }

  tokenize(s: string): void {
    for (const tok of s.split(SPLIT)) {
      if (tok.length < 4) continue;
      this.tokens.add(tok);
      if (tok.includes('=')) for (const p of tok.split('=')) if (p.length >= 4) this.tokens.add(p);
      if (tok.includes('/')) for (const p of tok.split('/')) if (p.length >= 4) this.tokens.add(p);
    }
    for (const m of s.match(HEX_RUN) ?? []) {
      if (m.length === 32 || m.length === 40 || m.length === 64) this.tokens.add(m);
    }
  }
}

function capString(s: string, c: Collector): string {
  if (s.length <= MAX_BODY_BYTES) return s;
  c.truncated = true;
  return s.slice(0, MAX_BODY_BYTES);
}

export function extract(url: string | null, body?: unknown): Extracted {
  const c = new Collector();
  if (url) c.addUrl(url, 0);
  c.addBody(body);
  return { tokens: c.tokens, text: c.parts.join('\n').toLowerCase(), truncated: c.truncated };
}

/** Exact, lowercased and Base64-normalized spellings of a payload token. */
export function* lookupKeys(token: string): Generator<string> {
  yield token;
  const lower = token.toLowerCase();
  if (lower !== token) yield lower;
  const b64 = normalizeBase64(token);
  if (b64 !== token) yield b64;
}
