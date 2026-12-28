// Usage: node tools/shots.mjs <folder> [view ...]
// Saves fixed-camera pictures and scene cost, to compare before and after.
// Needs Chrome and puppeteer-core (npm i --no-save puppeteer-core).
import { build } from 'esbuild';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const [out = 'shots', ...only] = process.argv.slice(2);
const { default: puppeteer } = await import('puppeteer-core');
const bundle = await build({ entryPoints: ['tools/lab.mjs'], bundle: true, write: false, format: 'esm' });
const types = { '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2' };
const page =
  '<!doctype html><style>body{margin:0}canvas{width:100vw;height:100vh;display:block}</style><canvas id="world"></canvas><script type="module" src="/lab.js"></script>';
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  if (p === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(page);
  if (p === '/lab.js')
    return res.writeHead(200, { 'content-type': 'text/javascript' }).end(bundle.outputFiles[0].text);
  const file = path.join('public', path.basename(p));
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  protocolTimeout: 600000,
});
const tab = await browser.newPage();
await tab.setViewport({ width: 1280, height: 600 });
tab.on('pageerror', (e) => console.error('page:', e.message));
const seen = new Set();
tab.on('console', (m) => {
  const text = (m.text().match(/ERROR: [^\n]*/g) || [m.text().slice(0, 300)]).slice(0, 4).join('\n');
  if (!['error', 'warn'].includes(m.type()) || /GL Driver|useProgram|404/.test(text) || seen.has(text)) return;
  seen.add(text);
  console.error('console:', text);
});
await tab.goto('http://127.0.0.1:' + server.address().port);
await tab.waitForFunction('window.ready');
fs.mkdirSync(out, { recursive: true });
const names = only.length ? only : ['street', 'planter', 'hall', 'market', 'ads', 'squad', 'wall', 'docks', 'snow'];
for (const name of names) {
  if (name === 'guns') {
    for (const id of ['VELA', 'ARK', 'TERN', 'WASP', 'MAKO', 'HERON', 'ROOK'])
      fs.writeFileSync(path.join(out, id + '.json'), JSON.stringify(await tab.evaluate((i) => window.exportGun(i), id)));
    continue;
  }
  const strip = { frag: [0.03, 0.12, 0.3, 0.7, 1.5, 2.6], fire: [0.3, 1.2] }[name];
  const reel = /^(walk|sprint|crouch|slide|strafe|back|jump|reload|death|deathrun|hurt)$/.test(name);
  if (reel) {
    const list = await tab.evaluate((n, t) => window.reel(n, t), name, name === 'reload' ? [0.4, 0.8, 1.2, 1.6, 2, 2.4] : /death|hurt/.test(name) ? [0.2, 0.35, 0.5, 0.65, 0.8, 1.2] : [1, 1.1, 1.2, 1.3, 1.4, 1.5]);
    list.forEach((d, i) => fs.writeFileSync(path.join(out, name + i + '.jpg'), Buffer.from(d.split(',')[1], 'base64')));
    continue;
  }
  if (strip) {
    const list = await tab.evaluate((n, t) => window.burst(n, t), name, strip);
    list.forEach((d, i) => fs.writeFileSync(path.join(out, name + i + '.jpg'), Buffer.from(d.split(',')[1], 'base64')));
    continue;
  }
  const r = await tab.evaluate((n) => window.shoot(n), name);
  fs.writeFileSync(path.join(out, name + '.jpg'), Buffer.from(r.image.split(',')[1], 'base64'));
  console.log(name.padEnd(8), r.calls, 'draws', r.triangles, 'triangles', r.textures, 'textures');
}
await browser.close();
server.close();
