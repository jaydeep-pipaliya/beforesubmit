import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { fromBase64, md5, sha1, sha256, toBase64, toHex, utf8 } from '../src/index.js';

const SAMPLES = [
  '',
  'a',
  'abc',
  'test-audit@example.invalid',
  '900-01-0001',
  '+12025550143',
  'Zoë Ångström 🛡️',
  'x'.repeat(55),
  'x'.repeat(56),
  'x'.repeat(63),
  'x'.repeat(64),
  'x'.repeat(65),
  'y'.repeat(1000),
];

describe('synchronous hashes match node:crypto', () => {
  for (const algo of ['sha256', 'sha1', 'md5'] as const) {
    const fn = { sha256, sha1, md5 }[algo];
    it(algo, () => {
      for (const s of SAMPLES) {
        expect(toHex(fn(utf8(s)))).toBe(createHash(algo).update(s, 'utf8').digest('hex'));
        expect(toBase64(fn(utf8(s)))).toBe(createHash(algo).update(s, 'utf8').digest('base64'));
      }
    });
  }

  it('known vectors', () => {
    expect(toHex(sha256(utf8('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(toHex(sha1(utf8('abc')))).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect(toHex(md5(utf8('abc')))).toBe('900150983cd24fb0d6963f7d28e17f72');
  });
});

describe('base64', () => {
  it('encodes like Buffer and round-trips', () => {
    for (const s of SAMPLES) {
      const b = utf8(s);
      expect(toBase64(b)).toBe(Buffer.from(b).toString('base64'));
      expect(Buffer.from(fromBase64(toBase64(b))!).toString('utf8')).toBe(s);
    }
  });
  it('decodes url-safe and unpadded input', () => {
    const b = Buffer.from('subjects?_d=>~~', 'utf8');
    expect(Buffer.from(fromBase64(b.toString('base64url'))!).toString()).toBe('subjects?_d=>~~');
  });
  it('rejects invalid input', () => {
    expect(fromBase64('not base64!')).toBeNull();
  });
});
