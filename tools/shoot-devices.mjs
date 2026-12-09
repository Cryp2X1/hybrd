// Headless checks for Devices & sync: fake Web Bluetooth HR strap, watch-file import (GPX/TCX/FIT samples),
// and the Devices page has no Strava card (the integration was removed in build 2026.12.09-nostrava).
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:4173/hybrd/';
const OUT = new URL('../screenshots/', import.meta.url).pathname;
const errors = [];
const thirdParty = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOME = [30.2672, -97.7431];
const check = (kind, cond, msg) => { if (!cond) errors.push(`[${kind}] FAIL ${msg}`); else console.log(kind, 'ok:', msg); };


async function run(kind) {
  const phone = kind === 'phone';
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await browser.createBrowserContext();
  await ctx.overridePermissions('http://127.0.0.1:4173', ['geolocation']);
  const page = await ctx.newPage();
  await page.emulateTimezone('America/Chicago');
  await page.setGeolocation({ latitude: HOME[0], longitude: HOME[1], accuracy: 10 });
  await page.setViewport(phone ? { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { width: 1440, height: 900, deviceScaleFactor: 1 });
  if (phone) await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36');
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${kind}] console.${m.type()}: ${m.text()} @ ${page.url()}`); });
  page.on('pageerror', (e) => errors.push(`[${kind}] pageerror: ${e.message} @ ${page.url()}`));
  page.on('response', (r) => { const u = r.url(); if (r.status() >= 400 && u.startsWith('http://127.0.0.1')) errors.push(`[${kind}] HTTP ${r.status()}: ${u}`); });
  page.on('requestfailed', (r) => { const u = r.url(); if (u.includes('openstreetmap')) return; if (r.frame() && r.frame() !== page.mainFrame() && !u.startsWith('http://127.0.0.1')) { thirdParty.push(`[${kind}] inside third-party iframe: ${u} ${r.failure()?.errorText}`); return; } errors.push(`[${kind}] requestfailed: ${u} ${r.failure()?.errorText}`); });
  page.on('dialog', (d) => d.accept());
  await page.evaluateOnNewDocument(() => {
    // ---- fake Web Bluetooth heart-rate strap (0x180D / 0x2A37) ----
    const bt = { connects: 0, bpm: 118 };
    window.__bt = bt;
    const mkVal = (bpm, u16) => { const b = new DataView(new ArrayBuffer(u16 ? 7 : 6)); if (u16) { b.setUint8(0, 0x17); b.setUint16(1, bpm, true); b.setUint16(3, 820, true); b.setUint16(5, 830, true); } else { b.setUint8(0, 0x16); b.setUint8(1, bpm); b.setUint16(2, 820, true); b.setUint16(4, 830, true); } return b; };
    class Char extends EventTarget { constructor() { super(); this.value = null; } async startNotifications() { clearInterval(bt.timer); let i = 0; bt.timer = setInterval(() => { if (!dev.gatt.connected) return; i++; bt.bpm = Math.min(168, bt.bpm + (i % 3 === 0 ? 2 : 1)); this.value = mkVal(bt.bpm, i % 5 === 0); this.dispatchEvent(new Event('characteristicvaluechanged')); }, 1000); return this; } async readValue() { const v = new DataView(new ArrayBuffer(1)); v.setUint8(0, 87); return v; } }
    const ch = new Char();
    const server = { async getPrimaryService(s) { if (s === 'heart_rate') return { async getCharacteristic() { return ch; } }; if (s === 'battery_service') return { async getCharacteristic() { return ch; } }; throw new DOMException('no service', 'NotFoundError'); } };
    const dev = Object.assign(new EventTarget(), { name: 'Polar H10 TEST', gatt: { connected: false, async connect() { bt.connects++; if (bt.failNext) { bt.failNext--; throw new DOMException('fail', 'NetworkError'); } this.connected = true; return server; }, disconnect() { this.connected = false; dev.dispatchEvent(new Event('gattserverdisconnected')); } } });
    bt.drop = () => { dev.gatt.connected = false; dev.dispatchEvent(new Event('gattserverdisconnected')); };
    if (!window.__noBt) Object.defineProperty(Navigator.prototype, 'bluetooth', { configurable: true, get: () => ({ async requestDevice(o) { bt.req = o; return dev; } }) });
  });
  const clickText = async (txt, sel = 'button, a, summary, label') => {
    const ok = await page.evaluate((t, s) => { const el = [...document.querySelectorAll(s)].find((e) => e.textContent.trim().includes(t) && e.offsetParent !== null); if (el) { el.click(); return true; } return false; }, txt, sel);
    if (!ok) throw new Error(`[${kind}] no element with text ${txt} @ ${page.url()}`);
    await sleep(400);
  };
  const go = async (p, w = 900) => { await page.evaluate((x) => { history.pushState({}, '', x); dispatchEvent(new PopStateEvent('popstate')); }, '/hybrd' + p); await sleep(w); };
  const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent || '', sel);
  const all = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent), sel);
  const has = (t) => page.evaluate((t) => document.body.textContent.includes(t), t);
  const shot = async (name) => { await sleep(600); await page.screenshot({ path: `${OUT}${kind}-${name}.png` }); console.log('shot', kind, name); };
  const scrollTo = (sel) => page.evaluate((s) => { const el = document.querySelector(s); if (el) { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -12); } return !!el; }, sel);

  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await page.evaluate((() => ['agree-terms', 'consent-location', 'consent-health'].forEach((t) => { const el = document.querySelector(`[data-testid="${t}"]`); if (el && !el.checked) el.click(); }))); await clickText('Get started'); for (let i = 0; i < 4; i++) await clickText('Continue');
  await clickText('Start training'); await sleep(600);

  // ---------- Me: Devices link + Max HR ----------
  await go('/me');
  check(kind, await has('Devices & sync'), 'Me has “Devices & sync” row');
  check(kind, !!(await page.$('input[aria-label="Max heart rate"]')), 'Me has Max HR field');

  // ---------- Devices: HR strap ----------
  await go('/me/devices');
  check(kind, !(await has('Strava')) && !(await page.$('.strava-card')), 'Devices page has no Strava card or wording');
  await clickText('Connect heart-rate sensor');
  await sleep(3500);
  const req = await page.evaluate(() => window.__bt.req);
  check(kind, JSON.stringify(req) === JSON.stringify({ filters: [{ services: ['heart_rate'] }], optionalServices: ['battery_service'] }), `requestDevice filters ${JSON.stringify(req)}`);
  const bpm1 = parseInt(await text('[data-testid="hr-bpm"]'), 10);
  check(kind, bpm1 >= 118 && bpm1 <= 130, `live BPM shown (${bpm1})`);
  check(kind, /battery 87%/.test(await text('[data-testid="hr-status"]')), 'battery level read (87%)');
  check(kind, await has('Zone '), 'zone shown');
  // drop the connection: auto-reconnect (first retry fails, second succeeds)
  await page.evaluate(() => { window.__bt.failNext = 1; window.__bt.drop(); });
  await sleep(300);
  const st1 = await text('[data-testid="hr-status"]');
  check(kind, /reconnect/i.test(st1), `shows reconnecting after drop (“${st1}”)`);
  await sleep(4500);
  const st2 = await text('[data-testid="hr-status"]'); const conns = await page.evaluate(() => window.__bt.connects);
  check(kind, !/reconnect/i.test(st2) && conns >= 3 && parseInt(await text('[data-testid="hr-bpm"]'), 10) > 0, `auto-reconnected after a failed retry (connects=${conns}, “${st2}”)`);
  if (phone) { await page.evaluate(() => window.scrollTo(0, 0)); await shot('devices'); }

  // ---------- HR on Timers + Logger ----------
  for (const p of ['/timers', '/train/log']) {
    await go(p, 1200);
    const b = await text('[data-testid="hr-btn"]');
    check(kind, /\d{2,3}/.test(b), `HR button with live BPM on ${p} (“${b}”)`);
    check(kind, !!(await page.$('[data-testid="hr-live"]')), `live HR tile on ${p}`);
  }
  await page.evaluate(() => localStorage.removeItem('hybrd:draft'));

  // ---------- Record with HR → saved with chart, avg/max, HR calories ----------
  await go('/record', 1000);
  check(kind, !!(await page.$('[data-testid="hr-panel"]')), 'Record idle shows heart-rate card');
  const cdp = await page.createCDPSession();
  let lat = HOME[0] + 0.004, lng = HOME[1] - 0.003;
  await cdp.send('Emulation.setGeolocationOverride', { latitude: lat, longitude: lng, accuracy: 6 });
  await clickText('Start Run');
  for (let i = 0; i < 44; i++) { lat += 0.00003; lng += 0.000015; await cdp.send('Emulation.setGeolocationOverride', { latitude: lat, longitude: lng, accuracy: 6 }); await sleep(500); }
  check(kind, !!(await page.$('[data-testid="hr-live"]')), 'Record live shows HR tile');
  check(kind, await has('kcal est. · HR'), 'live kcal uses HR');
  const lk = await page.evaluate(() => [...document.querySelectorAll('.stat')].find((e) => /kcal/.test(e.textContent))?.querySelector('.stat-v')?.textContent || '');
  check(kind, /^~\d+$/.test(lk) && parseInt(lk.slice(1), 10) > 0, `live HR kcal positive (${lk})`);
  const el = await page.evaluate(() => document.body.innerText.match(/\d+:\d\d/)?.[0]);
  check(kind, el && el !== '0:00', `run clock moving (${el})`);
  if (phone) await shot('record-hr');
  await page.$eval('button[aria-label="Hold to finish"]', (b) => b.scrollIntoView({ block: 'center' })); await sleep(300);
  const box = await (await page.$('button[aria-label="Hold to finish"]')).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await sleep(1300); await page.mouse.up(); await sleep(500);
  await clickText('Save activity'); await sleep(1500);
  check(kind, !!(await page.$('[data-testid="hr-summary"]')), 'saved run shows HR summary + chart');
  const sum = await text('[data-testid="hr-summary"]');
  console.log(kind, 'HR summary:', sum.slice(0, 120));
  check(kind, await has('Calories estimated from heart rate'), 'saved run uses HR (Keytel) calories');
  check(kind, !!(await page.$('[data-testid="hr-summary"] svg')), 'HR chart rendered');
  await go('/me/devices'); await clickText('Disconnect'); await sleep(300);

  // ---------- Watch-file import ----------
  await go('/me/import', 900);
  await clickText('GPX · 5 km run'); await sleep(1500);
  // FIT via the file input
  const input = await page.$('[data-testid="file-input"]');
  await input.uploadFile(new URL('../public/samples/hybrd-sample-ride.fit', import.meta.url).pathname); await sleep(2500);
  // TCX via drag & drop
  await page.evaluate(async () => { const b = await (await fetch('/hybrd/samples/hybrd-sample-intervals.tcx')).blob(); const dt = new DataTransfer(); dt.items.add(new File([b], 'hybrd-sample-intervals.tcx')); window.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, cancelable: true })); window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, cancelable: true })); });
  await sleep(1500);
  // same file again → ignored; a broken file → error card
  await clickText('GPX · 5 km run'); await sleep(1000);
  await page.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File(['hello, not a track'], 'notes.gpx')); window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, cancelable: true })); });
  await sleep(800);
  const cards = await all('[data-testid="imp-card"]');
  check(kind, cards.length === 3, `3 previews, same file not added twice (${cards.length})`);
  check(kind, (await all('[data-testid="imp-error"]')).length === 1, 'broken file shows an error card');
  for (const c of cards) console.log(kind, 'preview:', c.replace(/\s+/g, ' ').slice(0, 220));
  const gpx = cards.find((c) => c.includes('GPX')) || '', fit = cards.find((c) => c.includes('FIT')) || '', tcx = cards.find((c) => c.includes('TCX')) || '';
  check(kind, /27:30/.test(gpx) && /(3\.1\d mi|5\.0\d km)/.test(gpx) && /\d{3} \/ \d{3}/.test(gpx), 'GPX parsed: 27:30, 5 km, HR avg/max');
  check(kind, /612/.test(fit) && /(12\.\d+ mi|20\.\d+ km)/.test(fit) && /HYBRD sample generator/.test(fit), 'FIT parsed: 612 kcal, ~20 km, device name');
  check(kind, /10 laps/.test(tcx) && /37:00/.test(tcx) && /\d{3}kcal \(device\)/.test(tcx), 'TCX parsed: 10 laps, 37:00, device kcal');
  // expand the GPX card (map + HR chart) for the screenshot
  await page.evaluate(() => { const c = [...document.querySelectorAll('[data-testid="imp-card"]')].find((x) => x.textContent.includes('GPX')); const b = [...c.querySelectorAll('button')].find((x) => /Details|Hide/.test(x.textContent)); if (!/Hide/.test(b.textContent)) b.click(); c.scrollIntoView({ block: 'start' }); window.scrollBy(0, -70); });
  await sleep(2500);
  check(kind, await page.evaluate(() => !!document.querySelector('[data-testid="imp-card"] .leaflet-container') && !!document.querySelector('[data-testid="imp-card"] .hr-chart, [data-testid="imp-card"] svg')), 'expanded preview shows map + HR chart');
  if (phone) await shot('import-preview');
  await clickText('Save 3', 'button'); await sleep(1500);
  const hist = await all('a.row-link');
  check(kind, hist.filter((h) => h.includes('Imported')).length === 3, `history shows 3 “Imported” badges`);
  // dedupe on re-import
  await go('/me/import'); await clickText('FIT · 20 km ride'); await sleep(2500);
  check(kind, !!(await page.$('[data-testid="imp-dup"]')) && !(await page.$eval('[data-testid="imp-card"] input[type=checkbox]', (e) => e.checked)), 're-import flagged as duplicate and unticked');
  await page.evaluate(async () => { const b = await (await fetch('/hybrd/samples/hybrd-sample-ride.fit')).arrayBuffer(); const dt = new DataTransfer(); dt.items.add(new File([b.slice(0, Math.floor(b.byteLength * 0.6))], 'cut-short.fit')); window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, cancelable: true })); });
  await sleep(2500);
  const cut = await page.evaluate(() => [...document.querySelectorAll('[data-testid="imp-card"], [data-testid="imp-error"]')].map((e) => e.textContent).find((t) => t.includes('cut-short') || /checksum|Couldn’t read/.test(t)) || '');
  console.log(kind, 'truncated FIT:', cut.replace(/\s+/g, ' ').slice(0, 200));
  check(kind, /checksum|Couldn’t read/.test(cut), 'truncated FIT handled (warning or clear error)');
  await clickText('Clear');
  // detail page of the imported FIT
  await go('/train?tab=history'); await page.evaluate(() => [...document.querySelectorAll('a.row-link')].find((a) => a.textContent.includes('Imported') && /ride|Ride|Cycl/.test(a.textContent))?.click()); await sleep(1500);
  check(kind, !!(await page.$('[data-testid="hr-summary"]')) && !!(await page.$('[data-testid="laps"]')) && await has('Calories as reported by'), 'imported FIT detail: HR summary, laps, device calories');

  // ---------- legacy Strava data is cleared on load ----------
  await page.evaluate(() => { localStorage.setItem('hybrd:strava-tok', '{}'); localStorage.setItem('hybrd:strava-meta', '{}'); });
  await page.goto(BASE + 'me/devices', { waitUntil: 'networkidle0' }); await sleep(800);
  const left = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hybrd:strava')));
  check(kind, left.length === 0, 'old Strava keys removed from this device (' + left + ')');
  await browser.close();
}

async function ios() {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1');
  page.on('pageerror', (e) => errors.push(`[ios] pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[ios] console.error: ${m.text()}`); });
  await page.evaluateOnNewDocument(() => { delete Navigator.prototype.bluetooth; });
  await page.goto(BASE, { waitUntil: 'networkidle0' });
  const ct = async (t) => { await page.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(t))?.click(), t); await sleep(400); };
  await page.evaluate((() => ['agree-terms', 'consent-location', 'consent-health'].forEach((t) => { const el = document.querySelector(`[data-testid="${t}"]`); if (el && !el.checked) el.click(); }))); await ct('Get started'); for (let i = 0; i < 4; i++) await ct('Continue'); await ct('Start training'); await sleep(600);
  await page.evaluate(() => { history.pushState({}, '', '/hybrd/me/devices'); dispatchEvent(new PopStateEvent('popstate')); }); await sleep(1000);
  const t = await page.$eval('[data-testid="hr-panel"]', (e) => e.textContent);
  check('ios', /iPhone and iPad browsers/.test(t) && /import/.test(t), 'iOS: explains no Web Bluetooth + alternatives');
  await page.screenshot({ path: `${OUT}phone-devices-ios.png` }); console.log('shot ios devices');
  await browser.close();
}

for (const k of ['phone', 'desktop']) { try { await run(k); } catch (e) { errors.push(`[${k}] crashed: ${e.stack}`); } }
try { await ios(); } catch (e) { errors.push(`[ios] crashed: ${e.stack}`); }
if (thirdParty.length) console.log(`\nthird-party iframe requests (not HYBRD code, not counted):\n${thirdParty.join('\n')}`);
console.log(errors.length ? `\n${errors.length} ERRORS:\n${errors.join('\n')}` : '\nDEVICES CHECKS: 0 errors');
process.exit(errors.length ? 1 : 0);
