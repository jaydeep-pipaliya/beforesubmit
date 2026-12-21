import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  external: ['tldts'],
  outfile: 'dist/index.js',
  logLevel: 'warning',
});
