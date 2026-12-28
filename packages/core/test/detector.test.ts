import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  LeakDetector,
  MATCH_KINDS,
  MAX_BODY_BYTES,
  SaltedMatcher,
  buildVariants,
  headline,
  isThirdParty,
  normalizations,
  sanitizeFinding,
  toFindings,
  vendorFor,
  type FieldType,
  type MatchKind,
} from '../src/index.js';

const PAGE = 'https://apply.bank.example/open-account';
const TRACKER = 'https://ads-api.x.com/i/adsct';

const EMAIL = 'Jane.Doe@Example.com';
const SSN = '900-01-0001';
const PHONE = '(202) 555-0143';
const PASSWORD = 'correct horse battery staple';

const hex = (algo: string, s: string) => createHash(algo).update(s).digest('hex');
const b64 = (algo: string, s: string) => createHash(algo).update(s).digest('base64');

function detector(fields: Array<[FieldType, string]> = [['email', EMAIL], ['ssn', SSN], ['phone', PHONE]]) {
  const d = new LeakDetector('test-salt');
  fields.forEach(([t, v], i) => d.setField(i, t, v));
  return d;
}

const kinds = (d: LeakDetector, body: unknown, url = TRACKER) =>
  d.inspect(PAGE, { url, body }).hits.map((h) => `${h.fieldType}:${h.matchKind}`).sort();

describe('every encoding variant is caught', () => {
  const email = EMAIL.toLowerCase();
  const cases: Array<[MatchKind, string]> = [
    ['plaintext', email],
    ['url_encoded', encodeURIComponent(email)],
    ['base64', Buffer.from(email).toString('base64')],
    ['sha256_hex', hex('sha256', email)],
    ['sha256_b64', b64('sha256', email)],
    ['sha1_hex', hex('sha1', email)],
    ['sha1_b64', b64('sha1', email)],
    ['md5_hex', hex('md5', email)],
    ['md5_b64', b64('md5', email)],
  ];
  it('covers all match kinds', () => {
    expect(cases.map(([k]) => k).sort()).toEqual([...MATCH_KINDS].sort());
  });
  for (const [kind, token] of cases) {
    it(`${kind} in a JSON body`, () => {
      expect(kinds(detector(), JSON.stringify({ ud: { em: token } }))).toContain(`email:${kind}`);
    });
  }
  it('uppercase hex and url-safe unpadded base64', () => {
    const d = detector();
    expect(kinds(d, `h=${hex('sha256', email).toUpperCase()}`)).toContain('email:sha256_hex');
    const urlsafe = createHash('sha256').update(email).digest('base64url');
    expect(kinds(d, `h=${urlsafe}`)).toContain('email:sha256_b64');
  });
});

describe('normalizations', () => {
  it('phone E.164 and digits-only, the way ad pixels normalize', () => {
    const d = detector();
    expect(kinds(d, { ph: hex('sha256', '12025550143') })).toEqual(['phone:sha256_hex']);
    expect(kinds(d, { ph: hex('sha256', '+12025550143') })).toEqual(['phone:sha256_hex']);
    expect(kinds(d, { ph: '2025550143' })).toEqual(['phone:plaintext']);
  });
  it('SSN with dashes stripped and spaces', () => {
    const d = detector();
    expect(kinds(d, { s: hex('sha256', '900010001') })).toEqual(['ssn:sha256_hex']);
    expect(kinds(d, { s: hex('sha256', SSN) })).toEqual(['ssn:sha256_hex']);
    expect(kinds(d, `x=${SSN}`)).toContain('ssn:plaintext');
  });
  it('trimmed and lowercased email', () => {
    const d = detector([['email', '  Jane.Doe@Example.com ']]);
    expect(kinds(d, { em: hex('sha256', 'jane.doe@example.com') })).toEqual(['email:sha256_hex']);
  });
  it('US-format date of birth to yyyymmdd', () => {
    const d = detector([['dob', '04/05/1923']]);
    expect(kinds(d, { db: hex('sha256', '19230405') })).toEqual(['dob:sha256_hex']);
  });
  it('day-first date of birth to yyyymmdd', () => {
    for (const dob of ['25.04.1923', '25/04/1923']) {
      const d = detector([['dob', dob]]);
      expect(kinds(d, { db: hex('sha256', '19230425') })).toEqual(['dob:sha256_hex']);
      expect(kinds(d, { db: hex('sha256', '1923-04-25') })).toEqual(['dob:sha256_hex']);
    }
  });
  it('dotted date of birth is only read day first', () => {
    const forms = normalizations('03.04.1990', 'dob');
    expect(forms).toContain('19900403');
    expect(forms).not.toContain('19900304');
  });
  it('ambiguous slash date of birth is read both ways', () => {
    const forms = normalizations('03/04/1990', 'dob');
    expect(forms).toEqual(expect.arrayContaining(['19900304', '1990-03-04', '19900403', '1990-04-03']));
  });
  it('slash date of birth never yields a month above 12', () => {
    expect(normalizations('25/04/1923', 'dob')).not.toContain('19232504');
    expect(normalizations('04/25/1923', 'dob')).not.toContain('19232504');
  });
  it('variants are deduplicated', () => {
    const tokens = buildVariants(EMAIL, 'email').map((v) => v.token);
    expect(new Set(tokens).size).toBe(tokens.length);
  });
});

describe('payload shapes', () => {
  const d = detector();
  const ssnHash = hex('sha256', '900010001');

  it('URL query string', () => {
    expect(kinds(d, undefined, `${TRACKER}?txn=1&p_user_id=${ssnHash}`)).toEqual(['ssn:sha256_hex']);
  });
  it('URL path segment', () => {
    expect(kinds(d, undefined, `https://pixel.tracker.example/u/${ssnHash}/px.gif`)).toEqual(['ssn:sha256_hex']);
  });
  it('deeply nested JSON', () => {
    const body = JSON.stringify({ a: [{ b: { c: [{ d: { user_data: { ssn: ssnHash } } }] } }] });
    expect(kinds(d, body)).toEqual(['ssn:sha256_hex']);
  });
  it('JSON string inside a JSON string', () => {
    expect(kinds(d, JSON.stringify({ payload: JSON.stringify({ ssn: ssnHash }) }))).toEqual(['ssn:sha256_hex']);
  });
  it('application/x-www-form-urlencoded', () => {
    expect(kinds(d, `ev=Lead&ud%5Bem%5D=${encodeURIComponent(EMAIL.toLowerCase())}`)).toContain('email:plaintext');
  });
  it('URLSearchParams', () => {
    expect(kinds(d, new URLSearchParams({ ph: '+12025550143' }))).toContain('phone:plaintext');
  });
  it('FormData', () => {
    const fd = new FormData();
    fd.append('payload', JSON.stringify({ em: hex('md5', EMAIL.toLowerCase()) }));
    expect(kinds(d, fd)).toEqual(['email:md5_hex']);
  });
  it('base64-wrapped JSON in a query param', () => {
    const packed = Buffer.from(JSON.stringify({ e: EMAIL.toLowerCase(), s: ssnHash })).toString('base64');
    expect(kinds(d, undefined, `${TRACKER}?d=${encodeURIComponent(packed)}`)).toEqual(['email:plaintext', 'ssn:sha256_hex']);
  });
  it('raw ArrayBuffer and typed array bodies', () => {
    const bytes = new TextEncoder().encode(`{"x":"${ssnHash}"}`);
    expect(kinds(d, bytes.buffer)).toEqual(['ssn:sha256_hex']);
    expect(kinds(d, bytes)).toEqual(['ssn:sha256_hex']);
  });
  it('hash glued to a prefix', () => {
    expect(kinds(d, `ssn_${ssnHash}`)).toEqual(['ssn:sha256_hex']);
  });
  it('multi-word plaintext name', () => {
    const n = detector([['full_name', 'Jane Q Doe']]);
    expect(kinds(n, 'name=Jane+Q+Doe&x=1')).toEqual(['full_name:plaintext']);
  });
  it('error-tracker breadcrumbs: hash inside URL-encoded JSON inside a URL inside deep JSON', () => {
    const blockedUrl = `https://ct.pinterest.com/user/?pd=${encodeURIComponent(JSON.stringify({ aem: hex('sha256', EMAIL.toLowerCase()) }))}&cb=1`;
    const body = JSON.stringify({
      apiKey: 'k',
      events: [{ exceptions: [{ message: 'x' }], breadcrumbs: [{ type: 'request', name: 'XMLHttpRequest error', metaData: { request: `GET ${blockedUrl}` } }] }],
    });
    expect(kinds(d, body, 'https://notify.bugsnag.com/')).toEqual(['email:sha256_hex']);
    expect(d.inspect(PAGE, { url: 'https://notify.bugsnag.com/', body }).vendorName).toBe('Bugsnag');
  });
  it('nesting depth alone never hides a value', () => {
    let v: unknown = { ssn: ssnHash };
    for (let i = 0; i < 40; i++) v = { level: [v] };
    expect(kinds(d, JSON.stringify(v))).toEqual(['ssn:sha256_hex']);
  });
  it('ignores unrelated payloads', () => {
    expect(kinds(d, JSON.stringify({ event: 'PageView', ts: Date.now(), id: hex('sha256', 'someone-else@x.com') }))).toEqual([]);
  });
});

describe('first-party vs third-party (eTLD+1)', () => {
  const d = detector();
  const body = JSON.stringify({ email: EMAIL });
  it('same host and same-site subdomains never trigger', () => {
    expect(d.inspect(PAGE, { url: '/api/autosave', body }).hits).toEqual([]);
    expect(d.inspect(PAGE, { url: 'https://api.bank.example/v1/save', body }).hits).toEqual([]);
    expect(d.inspect(PAGE, { url: 'https://bank.example/save', body }).hits).toEqual([]);
    expect(isThirdParty('https://www.bank.co.uk/', 'https://cdn.bank.co.uk/x')).toBe(false);
  });
  it('local demo hosts', () => {
    expect(isThirdParty('http://bank.localhost:4173/', 'http://api.bank.localhost:4173/save')).toBe(false);
    expect(isThirdParty('http://bank.localhost:4173/', 'http://ads.tracker.localhost:4174/px')).toBe(true);
  });
  it('different registrable domains do', () => {
    expect(d.inspect(PAGE, { url: TRACKER, body }).thirdParty).toBe(true);
    expect(isThirdParty('https://www.bank.co.uk/', 'https://bank.co.uk.evil.com/')).toBe(true);
    expect(isThirdParty('https://alice.github.io/', 'https://bob.github.io/')).toBe(true);
  });
  it('non-network schemes are never third-party', () => {
    expect(isThirdParty(PAGE, 'data:image/gif;base64,R0lGOD')).toBe(false);
    expect(isThirdParty(PAGE, 'blob:https://apply.bank.example/123')).toBe(false);
  });
  it('labels known vendors and still flags unknown hosts', () => {
    expect(vendorFor('ads-api.x.com')).toBe('X / Twitter Pixel');
    expect(vendorFor('www.facebook.com')).toBe('Meta Pixel');
    expect(vendorFor('alb.reddit.com')).toBe('Reddit Pixel');
    expect(vendorFor('analytics.tiktok.com')).toBe('TikTok Pixel');
    expect(vendorFor('x.com.evil.net')).toBeUndefined();
    expect(vendorFor('bzr.openai.com')).toBe('OpenAI Ads Pixel');
    expect(vendorFor('api.openai.com')).toBeUndefined();
    const unknown = d.inspect(PAGE, { url: 'https://collector.unknown-tracker.io/c', body });
    expect(unknown.vendorName).toBeUndefined();
    expect(unknown.hits.length).toBeGreaterThan(0);
  });
});

describe('512 KB cap', () => {
  const d = detector();
  const ssnHash = hex('sha256', '900010001');
  it('finds a match inside the cap', () => {
    const body = `${'a'.repeat(MAX_BODY_BYTES - 200)} ${ssnHash}`;
    expect(kinds(d, body)).toEqual(['ssn:sha256_hex']);
  });
  it('stops at the cap and reports truncation', () => {
    const body = `${'a '.repeat(MAX_BODY_BYTES)} ${ssnHash}`;
    const r = d.inspect(PAGE, { url: TRACKER, body });
    expect(r.truncated).toBe(true);
    expect(r.hits).toEqual([]);
  });
  it('stays fast on a large body', () => {
    const body = JSON.stringify(Array.from({ length: 8000 }, (_, i) => ({ id: i, v: `value-${i}`, h: hex('md5', String(i)) })));
    const t = performance.now();
    d.inspect(PAGE, { url: TRACKER, body });
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe('redaction', () => {
  const all: Array<[FieldType, string]> = [
    ['email', EMAIL],
    ['ssn', SSN],
    ['phone', PHONE],
    ['password', PASSWORD],
    ['card_number', '4242 4242 4242 4242'],
    ['full_name', 'Jane Doe'],
  ];

  it('findings never contain raw values or any variant token', () => {
    const d = detector(all);
    const payload = JSON.stringify(
      Object.fromEntries(all.flatMap(([t, v]) => buildVariants(v, t).map((x, i) => [`${t}${i}`, x.token]))),
    );
    const inspection = d.inspect(PAGE, { url: TRACKER, body: payload });
    expect(new Set(inspection.hits.map((h) => h.fieldType))).toEqual(new Set(all.map(([t]) => t)));
    const json = JSON.stringify(toFindings(inspection, { pageOrigin: 'https://apply.bank.example', transport: 'fetch', blocked: true }));
    for (const [t, v] of all) {
      for (const variant of buildVariants(v, t)) {
        expect(json.toLowerCase()).not.toContain(variant.token.toLowerCase());
      }
    }
  });

  it('password leaks are reported without the password', () => {
    const d = detector([['password', PASSWORD]]);
    const r = d.inspect(PAGE, { url: TRACKER, body: { pw: hex('sha1', PASSWORD) } });
    const [f] = toFindings(r, { pageOrigin: 'x', transport: 'xhr', blocked: true });
    expect(f?.fieldType).toBe('password');
    expect(JSON.stringify(f)).not.toContain(PASSWORD);
    expect(JSON.stringify(f)).not.toContain(hex('sha1', PASSWORD));
    expect(headline(f!)).not.toContain(PASSWORD);
  });

  it('evidence digest is salted and cannot be recomputed without the salt', () => {
    const a = new LeakDetector('salt-a');
    const b = new LeakDetector('salt-b');
    a.setField(1, 'ssn', SSN);
    b.setField(1, 'ssn', SSN);
    const body = { s: hex('sha256', '900010001') };
    const da = a.inspect(PAGE, { url: TRACKER, body }).hits[0]!.evidenceDigest;
    const db = b.inspect(PAGE, { url: TRACKER, body }).hits[0]!.evidenceDigest;
    expect(da).not.toBe(db);
    expect(da).toMatch(/^[0-9a-f]{16}$/);
  });

  it('sanitizeFinding drops unknown keys and bad enums', () => {
    const f = toFindings(detector().inspect(PAGE, { url: TRACKER, body: { s: SSN } }), { pageOrigin: 'o', transport: 'beacon', blocked: true })[0]!;
    const dirty = { ...f, rawValue: SSN, body: 'secret' } as unknown as typeof f;
    expect(Object.keys(sanitizeFinding(dirty)!)).not.toContain('rawValue');
    expect(sanitizeFinding({ ...f, fieldType: 'nope' as FieldType })).toBeNull();
  });
});

describe('field lifecycle', () => {
  it('clearing a field stops matching it', () => {
    const d = new LeakDetector();
    d.setField('el', 'email', EMAIL);
    expect(d.inspect(PAGE, { url: TRACKER, body: EMAIL }).hits).toHaveLength(1);
    d.setField('el', 'email', '');
    expect(d.inspect(PAGE, { url: TRACKER, body: EMAIL }).hits).toHaveLength(0);
  });
  it('short values are not indexed', () => {
    const d = detector([['full_name', 'Al'], ['phone', '12']]);
    expect(d.inspect(PAGE, { url: TRACKER, body: 'al 12 Al' }).hits).toEqual([]);
  });
});

describe('title and URL exposure', () => {
  it('detects PII written into the title or URL', () => {
    const d = detector();
    expect(d.inspectExposure(PAGE, `Welcome ${EMAIL} | Bank`, 'title').hits.map((h) => h.fieldType)).toEqual(['email']);
    expect(d.inspectExposure(PAGE, `${PAGE}?email=${encodeURIComponent(EMAIL)}`, 'url').hits.map((h) => h.fieldType)).toEqual(['email']);
  });
});

describe('SaltedMatcher (Firefox network layer)', () => {
  it('matches the same payloads without holding raw tokens', () => {
    const d = detector();
    const entries = d.saltedIndex('tab-salt');
    const m = new SaltedMatcher('tab-salt', entries);
    const serialized = JSON.stringify(entries);
    expect(serialized).not.toContain(hex('sha256', '900010001'));
    expect(serialized.toLowerCase()).not.toContain(EMAIL.toLowerCase());
    const body = JSON.stringify({ s: hex('sha256', '900010001'), e: b64('sha256', EMAIL.toLowerCase()) });
    expect(m.inspect(PAGE, { url: TRACKER, body }).hits.map((h) => `${h.fieldType}:${h.matchKind}`).sort()).toEqual([
      'email:sha256_b64',
      'ssn:sha256_hex',
    ]);
    expect(m.inspect(PAGE, { url: '/autosave', body }).hits).toEqual([]);
  });
});

describe('copy', () => {
  it('matches the banner format', () => {
    const r = detector().inspect(PAGE, { url: TRACKER, body: { s: hex('sha256', '900010001') } });
    const [f] = toFindings(r, { pageOrigin: 'https://apply.bank.example', transport: 'beacon', blocked: true });
    expect(headline(f!)).toBe('BLOCKED · ads-api.x.com tried to read your SSN (SHA-256) before you clicked Submit.');
  });
});
