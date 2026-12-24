import { build } from 'esbuild';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { icon } from './icons.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const watch = process.argv.includes('--watch');

for (const target of ['chrome', 'firefox']) {
  const out = join(root, 'dist', target);
  await rm(out, { recursive: true, force: true });
  await mkdir(join(out, 'icons'), { recursive: true });
  await build({
    entryPoints: ['main', 'content', 'background', 'popup'].map((n) => join(root, 'src', `${n}.ts`)),
    outdir: out,
    bundle: true,
    format: 'iife',
    target: target === 'chrome' ? 'chrome111' : 'firefox140',
    minify: !watch,
    legalComments: 'none',
    define: { __FIREFOX__: String(target === 'firefox') },
    // Bundle core from source so this package builds on its own from a clean checkout.
    alias: { '@beforesubmit/core': join(root, '..', 'core', 'src', 'index.ts') },
    logLevel: 'warning',
  });
  await copyFile(join(root, 'static', `manifest.${target}.json`), join(out, 'manifest.json'));
  for (const f of ['popup.html', 'popup.css']) await copyFile(join(root, 'static', f), join(out, f));
  for (const size of [16, 32, 48, 128]) await writeFile(join(out, 'icons', `icon-${size}.png`), icon(size));
}
console.log('built dist/chrome and dist/firefox');
