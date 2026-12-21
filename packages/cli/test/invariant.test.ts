import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '..', 'src');

// The audit must never submit a form. These are every Playwright and DOM call that
// can click, press a key or submit. If one is ever needed, it belongs outside src/.
const FORBIDDEN = [
  /\.click\s*\(/,
  /\.dblclick\s*\(/,
  /\.tap\s*\(/,
  /\.press\s*\(/,
  /\.pressSequentially\s*\(/,
  /\.type\s*\(/,
  /\bkeyboard\b/,
  /\bmouse\b/,
  /\btouchscreen\b/,
  /\.check\s*\(/,
  /\.setChecked\s*\(/,
  /\.selectOption\s*\(/,
  /\.dispatchEvent\s*\(\s*['"](click|submit|keydown|keypress|keyup)/,
  /KeyboardEvent/,
  /['"`]Enter['"`]/,
  /\.submit\s*\(/,
  /requestSubmit\s*\(/,
];

describe('no-submit invariant', () => {
  for (const file of readdirSync(SRC).filter((f) => f.endsWith('.ts'))) {
    it(file, () => {
      const code = readFileSync(join(SRC, file), 'utf8')
        .replace(/const NO_SUBMIT_GUARD = `[\s\S]*?`;/, '')
        .replace(/export const METHODOLOGY = \[[\s\S]*?\];/, '')
        .replace(/\/\/.*$/gm, '')
        .replace(/\/\*[\s\S]*?\*\//g, '');
      const text = file === 'cli.ts' ? code.replace(/const HELP = `[\s\S]*?`;/, '') : code;
      for (const re of FORBIDDEN) expect(text, `${file} matches ${re}`).not.toMatch(re);
    });
  }

  it('the guard disables programmatic submission', () => {
    const audit = readFileSync(join(SRC, 'audit.ts'), 'utf8');
    expect(audit).toMatch(/HTMLFormElement\.prototype\.submit = noop/);
    expect(audit).toMatch(/HTMLFormElement\.prototype\.requestSubmit = noop/);
    expect(audit).toMatch(/addInitScript\(NO_SUBMIT_GUARD\)/);
  });
});
