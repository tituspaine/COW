// Packs a build as text parts plus a manifest, for a deploy through an
// authorized Cloudflare session that cannot read local files.
// Usage: node scripts/pack-release.mjs <empty folder>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });
const PART = 300000;
const pack = (base, id) => {
  const parts = Math.ceil(base.length / PART);
  for (let i = 0; i < parts; i++) fs.writeFileSync(path.join(out, id + '.' + i + '.txt'), base.slice(i * PART, (i + 1) * PART));
  return parts;
};
const files = fs.readdirSync('public').map((name) => {
  const raw = fs.readFileSync('public/' + name),
    base = raw.toString('base64'),
    hash = crypto.createHash('sha256').update(base + path.extname(name).slice(1)).digest('hex').slice(0, 32);
  return { name, hash, size: raw.length, parts: pack(base, hash) };
});
const raw = fs.readFileSync('dist/worker.mjs');
const worker = { sha: crypto.createHash('sha256').update(raw).digest('hex'), parts: pack(raw.toString('base64'), 'worker') };
fs.writeFileSync(path.join(out, 'manifest.txt'), JSON.stringify({ files, worker }));
