// Simulates an already-installed OLD service worker, then swaps in a NEW build whose SW
// uses skipWaiting + clientsClaim (the HYBRD fix). Confirms the page reloads onto the new build.
import http from 'node:http';
import { mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = '/tmp/hybrd-pwa-update';
const PORT = 4177;
const BASE = '/hybrd/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const OLD_SW = `const CACHE='hybrd-old';
const ASSETS=['${BASE}index.html','${BASE}app.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS))); });
self.addEventListener('message', (e) => { if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  e.respondWith((async () => {
    const hit = await caches.match(e.request);
    if (hit) return hit;
    if (e.request.mode === 'navigate') return (await caches.match('${BASE}index.html')) || fetch(e.request);
    return fetch(e.request);
  })());
});
`;

const NEW_SW = `const CACHE='hybrd-new';
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // cache-bust so the old SW cache miss falls through to the network (Workbox revision query)
    const idx = await fetch('${BASE}index.html?__rev=new', { cache: 'no-store' });
    await c.put('${BASE}index.html', idx.clone());
    await c.put('${BASE}', idx);
    const app = await fetch('${BASE}app.js?__rev=new', { cache: 'no-store' });
    await c.put('${BASE}app.js', app);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  e.respondWith((async () => {
    const url = new URL(e.request.url);
    if (e.request.mode === 'navigate' || url.pathname === '${BASE}' || url.pathname === '${BASE}index.html') {
      return (await caches.match('${BASE}index.html')) || fetch(e.request);
    }
    return (await caches.match(e.request)) || fetch(e.request);
  })());
});
`;

const OLD_APP = `navigator.serviceWorker.register('${BASE}sw.js', { scope: '${BASE}' }).then((reg) => { window.__reg = reg; });
navigator.serviceWorker.addEventListener('controllerchange', () => { window.location.reload(); });
`;
const NEW_APP = `navigator.serviceWorker.register('${BASE}sw.js', { scope: '${BASE}', updateViaCache: 'none' }).then((reg) => {
  window.__reg = reg; reg.update();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update(); });
});
navigator.serviceWorker.addEventListener('controllerchange', () => { window.location.reload(); });
`;

function page(marker) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>PWA ${marker}</title></head>
<body><div id="build">${marker}</div><script src="${BASE}app.js"></script></body></html>`;
}

function writeBuild(kind) {
  const dir = join(ROOT, 'www');
  mkdirSync(dir, { recursive: true });
  const marker = kind === 'old' ? 'OLD_BUILD_MARKER' : 'NEW_BUILD_MARKER';
  writeFileSync(join(dir, 'index.html'), page(marker));
  writeFileSync(join(dir, 'app.js'), kind === 'old' ? OLD_APP : NEW_APP);
  writeFileSync(join(dir, 'sw.js'), kind === 'old' ? OLD_SW : NEW_SW);
}

rmSync(ROOT, { recursive: true, force: true });
writeBuild('old');

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith(BASE)) { res.writeHead(404); return res.end('not found'); }
  let rel = url.pathname.slice(BASE.length) || 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  try {
    const body = readFileSync(join(ROOT, 'www', rel));
    const ext = rel.includes('.') ? rel.slice(rel.lastIndexOf('.')) : '.html';
    const cc = rel === 'sw.js' ? 'no-store' : 'max-age=600';
    res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', 'cache-control': cc });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(PORT, r));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', `--unsafely-treat-insecure-origin-as-secure=http://127.0.0.1:${PORT}`],
});
const pageH = await browser.newPage();
pageH.setDefaultTimeout(20000);
const errors = [];
let fails = 0;
const check = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
pageH.on('pageerror', (e) => errors.push(e.message));

await pageH.goto(`http://127.0.0.1:${PORT}${BASE}`, { waitUntil: 'networkidle0' });
await pageH.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration()), { timeout: 10000 });
await sleep(800);
await pageH.reload({ waitUntil: 'networkidle0' });
await sleep(800);
const first = await pageH.$eval('#build', (el) => el.textContent);
check(first === 'OLD_BUILD_MARKER', 'first load is the old build: ' + first);
const controlled = await pageH.evaluate(() => !!navigator.serviceWorker.controller);
check(controlled, 'old service worker is controlling the page');

writeBuild('new');
await pageH.setCacheEnabled(false);
const before = await pageH.evaluate(async () => {
  const r = await navigator.serviceWorker.getRegistration();
  if (r) await r.update();
  const r2 = await navigator.serviceWorker.getRegistration();
  return JSON.stringify({
    active: r2?.active?.scriptURL, waiting: !!r2?.waiting, installing: !!r2?.installing,
    controller: navigator.serviceWorker.controller?.scriptURL,
  });
});
console.log('after update()', before);
try {
  await pageH.waitForFunction(() => document.querySelector('#build')?.textContent === 'NEW_BUILD_MARKER', { timeout: 20000 });
} catch (e) { console.log('wait error:', e.message); }
const after = await pageH.$eval('#build', (el) => el.textContent).catch(() => 'missing');
check(after === 'NEW_BUILD_MARKER', 'page picked up the new build automatically: ' + after);

await browser.close();
server.close();
console.log('ERRORS:', errors.length ? errors : 'none');
console.log('FAILS:', fails);
process.exit(fails || errors.length ? 1 : 0);
