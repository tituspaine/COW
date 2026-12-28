import { build } from 'esbuild';
await build({
  entryPoints: ['src/app.mjs'],
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['es2022', 'safari16'],
  outfile: 'public/app.js',
  legalComments: 'eof',
});
await build({
  entryPoints: ['src/worker.mjs'],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  mainFields: ['module', 'main'],
  external: ['cloudflare:workers'],
  target: 'es2022',
  outfile: 'dist/worker.mjs',
});
await build({
  entryPoints: ['src/offline.mjs'],
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['es2022', 'safari16'],
  outfile: 'public/offline.js',
});
await build({
  entryPoints: ['src/pair.mjs'],
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['es2022', 'safari16'],
  outfile: 'public/pair.js',
});
