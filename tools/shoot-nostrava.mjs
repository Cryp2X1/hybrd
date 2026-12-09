// Checks + preview screenshots for the Strava removal (Build 2026.12.09-nostrava).
//   rm -rf /tmp/hybrd-demo-dist && cp -r dist /tmp/hybrd-demo-dist && sed -i "s#supabaseUrl: '[^']*'#supabaseUrl: ''#; s#supabaseAnonKey: '[^']*'#supabaseAnonKey: ''#; s#betaGateEnabled: true#betaGateEnabled: false#" /tmp/hybrd-demo-dist/config.js
//   DIST=/tmp/hybrd-demo-dist PORT=4182 node tools/serve.mjs &   then   PORT=4182 node tools/shoot-nostrava.mjs
import puppeteer from 'puppeteer-core';
const PORT = process.env.PORT || '4182';
const ORIGIN = 'http://localhost:' + PORT;
const BASE = ORIGIN + '/hybrd/';
const OUT = (process.env.OUT || '/workspace/hybrd-previews/').replace(/\/?$/, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const expect = (c, m) => { if (!c) { fails++; console.error('FAIL', m); } else console.log('ok', m); };
const iphone = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const ctx = await browser.createBrowserContext();
await ctx.overridePermissions(ORIGIN, ['geolocation']);
const page = await ctx.newPage();
await page.setGeolocation({ latitude: 40.7128, longitude: -74.006, accuracy: 15 });
await page.setViewport(iphone);
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('dialog', (d) => d.accept());
// Simulate a device that had Strava connected before this build: old keys in localStorage and the IndexedDB cache.
await page.goto(BASE, { waitUntil: 'networkidle0' });
await page.evaluate(async () => {
  localStorage.setItem('hybrd:strava-cid', '123456'); localStorage.setItem('hybrd:strava-url', 'https://x.example/fn');
  localStorage.setItem('hybrd:strava-tok', JSON.stringify({ access: 'a', refresh: 'r', exp: 1, scope: 'read', athlete: { id: 4242, name: 'Old' } }));
  localStorage.setItem('hybrd:strava-meta', JSON.stringify({ windowDays: 30, hidden: [] })); localStorage.setItem('hybrd:strava-state', '{"state":"zz"}');
  const r = indexedDB.open('keyval-store'); const db = await new Promise((res, rej) => { r.onupgradeneeded = () => r.result.createObjectStore('keyval'); r.onsuccess = () => res(r.result); r.onerror = rej; });
  await new Promise((res) => { const tx = db.transaction('keyval', 'readwrite'); tx.objectStore('keyval').put({ 'strava-9002': { w: { id: 'strava-9002' }, cachedAt: Date.now() } }, 'hybrd:strava-cache:4242'); tx.oncomplete = res; });
});
await page.goto(BASE, { waitUntil: 'networkidle0' }); await sleep(800);
const legacy = await page.evaluate(async () => {
  const ls = Object.keys(localStorage).filter((k) => k.startsWith('hybrd:strava'));
  const r = indexedDB.open('keyval-store'); const db = await new Promise((res) => { r.onsuccess = () => res(r.result); });
  const keys = await new Promise((res) => { const q = db.transaction('keyval').objectStore('keyval').getAllKeys(); q.onsuccess = () => res(q.result); });
  return { ls, idb: keys.filter((k) => String(k).startsWith('hybrd:strava')) };
});
expect(legacy.ls.length === 0 && legacy.idb.length === 0, 'stale Strava localStorage + IndexedDB cache cleared on load ' + JSON.stringify(legacy));
const clickText = async (t) => { const ok = await page.evaluate((t) => { const el = [...document.querySelectorAll('button, a')].find((e) => e.textContent.trim().includes(t)); if (el) { el.click(); return true; } return false; }, t); await sleep(500); return ok; };
await page.evaluate(() => ['agree-terms', 'consent-location', 'consent-health'].forEach((t) => { const el = document.querySelector('[data-testid="' + t + '"]'); if (el && !el.checked) el.click(); }));
await clickText('Get started');
await page.type('input[autocomplete="given-name"]', 'José');
await clickText('Continue'); await clickText('Continue'); await clickText('Continue');
await clickText('HYROX'); await clickText('Running');
await clickText('Continue');
await clickText('Explore with sample data first');
await sleep(1200); await page.keyboard.press('Escape'); await sleep(200);
const go = async (p, wait = 900) => { await page.evaluate((x) => { history.pushState({}, '', x); dispatchEvent(new PopStateEvent('popstate')); }, '/hybrd' + p); await sleep(wait); };
const body = () => page.evaluate(() => document.body.innerText);
const shot = async (n) => { await sleep(500); await page.screenshot({ path: OUT + 'nostrava-' + n + '.png' }); console.log('shot', n); };
const noStrava = async (label) => { const t = await body(); const i = t.replace(/nostrava/g, '').search(/strava/i); expect(i < 0, label + ': no "Strava" anywhere on screen' + (i < 0 ? '' : ' … ' + t.slice(Math.max(0, i - 80), i + 80).replace(/\s+/g, ' '))); };

await go('/settings/devices'); await noStrava('Devices & integrations');
expect(!!(await page.$('[data-testid="go-import"]')), 'Devices still offers watch-file import');
expect(!!(await page.$('[data-testid="hr-panel"]')), 'Devices still has Bluetooth heart rate');
await shot('devices');
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await shot('devices-bottom');

await go('/settings'); await noStrava('Settings');
await shot('settings');
// settings search for the old feature finds nothing; Spotify still found
const inp = await page.$('input[type="search"], input[placeholder*="earch"]');
if (inp) {
  await inp.click(); await page.keyboard.type('strava'); await sleep(600);
  const t = await body(); expect(/No settings match|no match|nothing/i.test(t) || !/Devices & integrations/.test(t.split('strava')[1] || ''), 'search "strava" has no Strava result');
  await shot('settings-search-strava');
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control'); await page.keyboard.type('spotify'); await sleep(500);
  expect(/Spotify/i.test(await body()), 'search "spotify" still works');
} else console.log('no search box found (skipped)');

await go('/me/import'); await noStrava('Import files');
await shot('import');

await go('/train?tab=history'); await noStrava('Train history');
await shot('history');
const opened = await page.evaluate(() => { const a = [...document.querySelectorAll('a.row-link')].find((x) => /run|ride|walk/i.test(x.textContent)) || document.querySelector('a.row-link'); if (a) { a.click(); return true; } return false; });
await sleep(1200);
if (opened) {
  await noStrava('Activity detail'); await shot('activity');
  const shared = await page.evaluate(() => { const b = document.querySelector('[data-testid="act-share"]'); if (b) { b.click(); return true; } return false; });
  await sleep(1500);
  if (shared) { await noStrava('Share sheet'); expect(!!(await page.$('[data-testid="share-preview"]')), 'share sheet shows the normal share preview'); await shot('share'); }
  await page.keyboard.press('Escape');
}
await go('/settings/help'); await noStrava('Help');
await page.evaluate(() => document.getElementById('devices')?.scrollIntoView()); await shot('help-devices');
await go('/record'); await noStrava('Record'); await shot('record');
await go('/me'); await noStrava('Me'); await shot('me');
expect(errs.length === 0, 'no page errors ' + errs.join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
process.exit(fails ? 1 : 0);
