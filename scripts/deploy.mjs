// REST deployment; no secret values are written to disk or source control.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
const account = process.env.CLOUDFLARE_ACCOUNT_ID,
  token = process.env.CLOUDFLARE_API_TOKEN;
if (!account || !token) throw Error('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN securely.');
const root = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/workers',
  name = 'cow-mobile';
async function api(method, p, body, jwt = token) {
  const headers = { Authorization: 'Bearer ' + jwt };
  if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  let r = await fetch(root + p, {
    method,
    headers,
    body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined,
  });
  let v = await r.json();
  if (!r.ok || !v.success) {
    let e = Error('Cloudflare ' + method + ' ' + p + ' ' + r.status + ' ' + JSON.stringify(v.errors));
    e.status = r.status;
    throw e;
  }
  return v.result;
}
let exists = true;
try {
  await api('GET', '/scripts/' + name + '/settings');
} catch (e) {
  if (e.status !== 404) throw e;
  exists = false;
}
const mime = {
  '.mp3': 'audio/mpeg',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};
const files = fs.readdirSync('public').map((n) => {
  let b = fs.readFileSync('public/' + n),
    ext = path.extname(n);
  return {
    name: n,
    base: b.toString('base64'),
    size: b.length,
    hash: crypto
      .createHash('sha256')
      .update(b.toString('base64') + ext.slice(1))
      .digest('hex')
      .slice(0, 32),
    mime: mime[ext] || 'application/octet-stream',
  };
});
const { jwt, buckets } = await api('POST', '/scripts/' + name + '/assets-upload-session', {
  manifest: Object.fromEntries(files.map((f) => ['/' + f.name, { hash: f.hash, size: f.size }])),
});
let completion = jwt;
for (let bucket of buckets) {
  let f = new FormData();
  for (let a of files.filter((a) => bucket.includes(a.hash)))
    f.append(a.hash, new Blob([a.base], { type: a.mime }), a.name);
  let r = await api('POST', '/assets/upload?base64=true', f, jwt);
  if (r.jwt) completion = r.jwt;
}
const metadata = {
  main_module: 'worker.mjs',
  compatibility_date: '2026-12-27',
  bindings: [
    { name: 'MATCH', type: 'durable_object_namespace', class_name: 'MatchRoom' },
    { name: 'ASSETS', type: 'assets' },
    { name: 'JOIN_LIMIT', type: 'ratelimit', namespace_id: '28091', simple: { limit: 24, period: 60 } },
  ],
  assets: { jwt: completion, config: { run_worker_first: true } },
  observability: {
    enabled: true,
    head_sampling_rate: 0.1,
    logs: { enabled: true, invocation_logs: true, head_sampling_rate: 0.1 },
    traces: { enabled: true, head_sampling_rate: 0.1 },
  },
};
if (exists) metadata.keep_bindings = ['secret_text'];
else metadata.migrations = { new_tag: 'v1', new_sqlite_classes: ['MatchRoom'] };
let f = new FormData();
f.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
f.append(
  'worker.mjs',
  new Blob([fs.readFileSync('dist/worker.mjs')], { type: 'application/javascript+module' }),
  'worker.mjs',
);
await api('PUT', '/scripts/' + name, f);
await api('POST', '/scripts/' + name + '/subdomain', { enabled: true, previews_enabled: false });
console.log('COW Mobile deployed.');
