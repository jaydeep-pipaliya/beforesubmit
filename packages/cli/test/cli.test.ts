import { describe, expect, it } from 'vitest';
import type { AuditResult } from '../src/audit.js';
import { normalizeUrl, parseArgs } from '../src/cli.js';
import { renderBox, renderOneLine, visible } from '../src/render.js';
import { anonymize, summarize, toMarkdown } from '../src/report.js';
import { SYNTHETIC, syntheticValue } from '../src/synthetic.js';

const leaky: AuditResult = {
  url: 'https://bank.example/apply',
  finalUrl: 'https://bank.example/apply',
  site: 'bank.example',
  ok: true,
  fieldsTested: ['full_name', 'email', 'phone', 'ssn'],
  leaks: [
    { targetHost: 'ads-api.x.com', vendorName: 'X / Twitter Pixel', fieldType: 'ssn', matchKind: 'sha256_hex', transport: 'beacon', blocked: true },
    { targetHost: 'ads-api.x.com', vendorName: 'X / Twitter Pixel', fieldType: 'ssn', matchKind: 'sha256_hex', transport: 'image', blocked: true },
    { targetHost: 'www.facebook.com', vendorName: 'Meta Pixel', fieldType: 'email', matchKind: 'sha256_hex', transport: 'image', blocked: true },
  ],
  thirdPartyHosts: ['ads-api.x.com', 'www.facebook.com'],
  requests: 40,
  durationMs: 5000,
};
const clean: AuditResult = { ...leaky, url: 'https://shop.example', finalUrl: 'https://shop.example', site: 'shop.example', leaks: [] };

describe('args', () => {
  it('parses batch flags', () => {
    const a = parseArgs(['audit', 'a.com', '--urls', 'f.txt', '--out', 'r.json', '--md', 'r.md', '--ci', '--wait', '500', '--anonymize']);
    expect(a).toMatchObject({ command: 'audit', urls: ['a.com'], urlsFile: 'f.txt', out: 'r.json', md: 'r.md', ci: true, wait: 500, anonymize: true });
  });
  it('rejects unknown flags', () => {
    expect(() => parseArgs(['audit', '--nope'])).toThrow(/Unknown option/);
  });
  it('adds https', () => {
    expect(normalizeUrl('example.com/signup')).toBe('https://example.com/signup');
    expect(normalizeUrl('http://localhost:3000')).toBe('http://localhost:3000');
  });
});

describe('screenshot box', () => {
  it('fits 8-12 lines and a fixed width', () => {
    for (const r of [leaky, clean]) {
      const lines = renderBox(r, 78).split('\n');
      expect(lines.length).toBeGreaterThanOrEqual(8);
      expect(lines.length).toBeLessThanOrEqual(12);
      expect(new Set(lines.map(visible)).size).toBe(1);
    }
  });
  it('shows vendor, field, encoding, transport and verdict', () => {
    const box = renderBox(leaky, 78);
    expect(box).toContain('X / Twitter Pixel');
    expect(box).toMatch(/SSN\s+SHA-256\s+sendBeacon, image pixel/);
    expect(box).toContain('LEAK');
    expect(renderBox(clean, 78)).toContain('PASS');
  });
});

describe('reports', () => {
  it('summarizes per site', () => {
    const s = summarize([leaky, clean]);
    expect(s).toMatchObject({ sitesTotal: 2, sitesWithFields: 2, sitesLeaking: 1, leakRate: 0.5 });
    expect(s.byVendor).toEqual({ 'Meta Pixel': 1, 'X / Twitter Pixel': 1 });
  });
  it('anonymizes site names but keeps vendors', () => {
    const md = toMarkdown(anonymize([leaky, clean]), { version: 't', generatedAt: 'now', anonymized: true });
    expect(md).not.toContain('bank.example');
    expect(md).toContain('site-001');
    expect(md).toContain('Meta Pixel');
    expect(md).toContain('**1 (50%)**');
  });
});

describe('synthetic values', () => {
  it('are reserved or invalid', () => {
    expect(SYNTHETIC.email.endsWith('.invalid')).toBe(true);
    expect(SYNTHETIC.ssn.startsWith('9')).toBe(true);
    expect(SYNTHETIC.phone).toMatch(/555-01\d\d$/);
  });
  it('adapt to field shape', () => {
    expect(syntheticValue('full_name', { name: 'firstName' })).toBe('Auditina');
    expect(syntheticValue('full_name', { name: 'lastName' })).toBe('Testersen');
    expect(syntheticValue('ssn', { name: 'ssn', maxLength: 9 })).toBe('900010001');
    expect(syntheticValue('dob', { name: 'dob', type: 'date' })).toBe('1923-04-05');
    expect(syntheticValue('phone', { type: 'number' })).toBe('2025550143');
  });
});

describe('pages without fields', () => {
  it('are not reported as PASS', () => {
    const none: AuditResult = { ...clean, fieldsTested: [] };
    const box = renderBox(none, 78);
    expect(box).toContain('NO FIELDS');
    expect(box).not.toContain('PASS');
    expect(renderOneLine(none)).toContain('SKIP');
  });
});

describe('bot walls', () => {
  it('are recognized and never counted as tested', async () => {
    const { botWall } = await import('../src/audit.js');
    expect(botWall(403, 'Just a moment...')).toContain('HTTP 403');
    expect(botWall(200, 'Verify it’s you — Airtable')).toBeDefined();
    expect(botWall(200, "Verify it's you")).toBeDefined();
    expect(botWall(200, 'Access Denied')).toBeDefined();
    expect(botWall(429, 'Too many')).toBe('HTTP 429');
    expect(botWall(200, 'Open a checking account')).toBeUndefined();
    const blocked: AuditResult = { ...clean, ok: false, blockedBy: 'HTTP 403', fieldsTested: [] };
    expect(renderBox(blocked, 78)).toContain('BLOCKED');
    expect(renderOneLine(blocked)).toContain('BLKD');
    expect(summarize([leaky, blocked])).toMatchObject({ sitesBlocked: 1, sitesLoaded: 1, sitesWithFields: 1 });
  });
});
