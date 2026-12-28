import { HASHERS, toBase64, toHex, utf8, type HashAlgo } from './hash.js';
import type { FieldType, MatchKind } from './types.js';

export interface Variant {
  token: string;
  matchKind: MatchKind;
}

const MIN_LENGTH: Record<FieldType, number> = {
  email: 6,
  phone: 7,
  ssn: 9,
  tax_id: 9,
  drivers_license: 5,
  card_number: 12,
  routing_or_account: 6,
  passport: 6,
  dob: 8,
  full_name: 4,
  password: 4,
};

/** Normalized forms that trackers commonly hash (Meta/X/TikTok normalization rules included). */
export function normalizations(value: string, field: FieldType): string[] {
  const out = new Set<string>();
  const trimmed = value.trim();
  const lower = trimmed.toLowerCase();
  const digits = trimmed.replace(/\D/g, '');
  const stripped = trimmed.replace(/[\s\-./()]/g, '');
  out.add(value).add(trimmed).add(lower);

  switch (field) {
    case 'phone':
      out.add(digits);
      if (digits.length === 10) out.add(`1${digits}`).add(`+1${digits}`);
      if (digits.length === 11 && digits.startsWith('1')) out.add(`+${digits}`).add(digits.slice(1));
      if (digits.length > 11) out.add(`+${digits}`);
      break;
    case 'ssn':
    case 'tax_id':
    case 'card_number':
    case 'routing_or_account':
      out.add(digits).add(stripped);
      break;
    case 'drivers_license':
    case 'passport':
      out.add(stripped).add(stripped.toUpperCase()).add(stripped.toLowerCase());
      break;
    case 'dob': {
      out.add(digits);
      const parts = /^(\d{1,2})([/.])(\d{1,2})\2(\d{4})$/.exec(trimmed);
      if (parts) {
        const [, a, sep, b, y] = parts;
        const add = (month: string, day: string) => {
          if (Number(month) > 12) return;
          const iso = `${y}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
          out.add(iso).add(iso.replace(/-/g, ''));
        };
        // Dots are day first. Slashes can be either order, so an ambiguous date gets both readings.
        if (sep === '/') add(a!, b!);
        add(b!, a!);
      }
      break;
    }
    case 'full_name':
      out.add(lower.replace(/\s+/g, ' ')).add(lower.replace(/\s+/g, ''));
      break;
    default:
      break;
  }

  const min = MIN_LENGTH[field];
  const numeric = field === 'phone' || field === 'ssn' || field === 'tax_id' || field === 'card_number' || field === 'routing_or_account' || field === 'dob';
  return [...out].filter((s) => {
    if (s.length < min) return false;
    if (numeric && s.replace(/\D/g, '').length < min) return false;
    if (field === 'email' && !s.includes('@')) return false;
    return true;
  });
}

const ALGOS: HashAlgo[] = ['sha256', 'sha1', 'md5'];

export function encodings(base: string): Variant[] {
  const bytes = utf8(base);
  const out: Variant[] = [{ token: base, matchKind: 'plaintext' }];
  const enc = encodeURIComponent(base);
  if (enc !== base) out.push({ token: enc, matchKind: 'url_encoded' });
  out.push({ token: toBase64(bytes, false), matchKind: 'base64' });
  for (const algo of ALGOS) {
    const digest = HASHERS[algo](bytes);
    out.push({ token: toHex(digest), matchKind: `${algo}_hex` });
    out.push({ token: toBase64(digest, false), matchKind: `${algo}_b64` });
  }
  return out;
}

export function buildVariants(value: string, field: FieldType): Variant[] {
  const seen = new Set<string>();
  const out: Variant[] = [];
  for (const base of normalizations(value, field)) {
    for (const v of encodings(base)) {
      if (seen.has(v.token)) continue;
      seen.add(v.token);
      out.push(v);
    }
  }
  return out;
}
