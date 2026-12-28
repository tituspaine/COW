import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
const opts = convertV4MiniflareOptions({
  name: 'cow-mobile',
  modules: true,
  scriptPath: 'dist/worker.mjs',
  compatibilityDate: '2026-12-27',
  port: 8787,
  host: '127.0.0.1',
  durableObjects: { MATCH: { className: 'MatchRoom', useSQLite: true } },
  assets: { directory: 'public', binding: 'ASSETS', runWorkerFirst: true },
});
opts.workers[0].config.assets.runWorkerFirst = true;
opts.workers[0].config.assets.hasUserWorker = true;
const mf = new Miniflare(opts);
console.log('Dev server', String(await mf.ready));
process.on('SIGINT', async () => {
  await mf.dispose();
  process.exit();
});
