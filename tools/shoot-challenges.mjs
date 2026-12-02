// Browser checks + preview screenshots for Monthly Challenges & Trophies.
//   PORT=4199 node tools/serve.mjs &   then   PORT=4199 OUT=/workspace/hybrd-preview/ node tools/shoot-challenges.mjs
// The preview browser's clock is set to Dec 20, 2026 6:30 PM (America/New_York) and seeded with demo workouts for
// Nov 1–30 and Dec 1–20, so the screens show a mid-month state. Trophies are awarded by the app itself.
import puppeteer from 'puppeteer-core';
const PORT = process.env.PORT || '4173';
const BASE = `http://localhost:${PORT}/hybrd/`;
const OUT = (process.env.OUT || '/workspace/hybrd-preview/').replace(/\/?$/, '/');
const FAKE_NOW = new Date('2026-12-20T18:30:00-05:00').getTime();
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const expect = (cond, msg) => { if (!cond) { errors.push(msg); console.error('FAIL', msg); } else console.log('ok', msg); };

// ---- demo workouts (local times, America/New_York) ----
function seedWorkouts() {
  const out = []; let n = 0;
  const add = (day, hour, w) => out.push({ id: `seed-${n++}`, updatedAt: 1, date: new Date(`${day}T${String(hour).padStart(2, '0')}:00:00-05:00`).toISOString(), ...w });
  const reps = (sets, r) => [{ exId: 'push-up', name: 'Push-up', sets: Array.from({ length: sets }, () => ({ reps: r, done: true })) }, { exId: 'pull-up', name: 'Pull-up', sets: Array.from({ length: sets }, () => ({ reps: Math.round(r / 2), done: true })) }, { exId: 'air-squat', name: 'Air squat', sets: Array.from({ length: sets }, () => ({ reps: r, done: true })) }];
  // December 1–20: an elite hybrid month (doubles on many days)
  for (let d = 1; d <= 20; d++) {
    const day = `2026-12-${String(d).padStart(2, '0')}`;
    if (d % 3 !== 0) add(day, 6, { type: 'run', title: d % 7 === 0 ? 'Long run' : 'Easy run', durationSec: (d % 7 === 0 ? 105 : 45) * 60, distanceM: (d % 7 === 0 ? 18000 : 8500), rpe: 5 });
    if (d % 5 !== 0) add(day, 17, { type: d % 2 ? 'calisthenics' : 'strength', title: d % 2 ? 'Calisthenics density' : 'Heavy lower', durationSec: 55 * 60, exercises: reps(5, 20), rpe: 8 });
    if (d % 2 === 0) add(day, 12, { type: d % 4 === 0 ? 'hyrox' : 'hybrid', title: d % 4 === 0 ? 'HYROX half-race block' : 'Erg-run couplets', durationSec: 60 * 60, rpe: 8 });
    if (d % 5 === 0) add(day, 9, { type: 'indoor-cycle', title: 'Zone 2 ride', durationSec: 95 * 60, distanceM: 52000, rpe: 4 });
    if (d % 6 === 1) add(day, 19, { type: 'walk', title: 'Weighted ruck', durationSec: 70 * 60, distanceM: 7000, rpe: 6 });
  }
  // November: a solid but lighter month
  for (let d = 2; d <= 30; d += 2) {
    const day = `2026-11-${String(d).padStart(2, '0')}`;
    add(day, 7, { type: 'run', title: 'Run', durationSec: 40 * 60, distanceM: 7500, rpe: 5 });
    if (d % 4 === 0) add(day, 18, { type: 'calisthenics', title: 'Pull & push', durationSec: 45 * 60, exercises: reps(4, 15), rpe: 7 });
    if (d % 6 === 0) add(day, 12, { type: 'hybrid', title: 'Hybrid brick', durationSec: 50 * 60, rpe: 8 });
    if (d % 8 === 0) add(day, 10, { type: 'cycle', title: 'Ride', durationSec: 80 * 60, distanceM: 35000, rpe: 5 });
  }
  return out;
}

async function run() {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.emulateTimezone('America/New_York');
  await page.evaluateOnNewDocument((fake) => {
    const Real = Date; const off = fake - Real.now();
    class FakeDate extends Real { constructor(...a) { if (a.length === 0) super(Real.now() + off); else super(...a); } static now() { return Real.now() + off; } }
    window.Date = FakeDate;
  }, FAKE_NOW);
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()} @ ${page.url()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith('http://localhost')) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
  const shot = async (name, full = false) => { await sleep(700); await page.screenshot({ path: `${OUT}${name}.png`, fullPage: full }); console.log('shot', `${OUT}${name}.png`); };
  const clickText = async (txt, sel = 'button, a') => {
    const ok = await page.evaluate((t, s) => { const el = [...document.querySelectorAll(s)].find((e) => e.textContent.trim().includes(t)); if (el) { el.click(); return true; } return false; }, txt, sel);
    if (!ok) throw new Error(`no element with text ${txt}`);
    await sleep(400);
  };
  const go = async (path, wait = 900) => { await page.evaluate((p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }, '/hybrd' + path); await sleep(wait); };
  const text = () => page.evaluate(() => document.body.innerText);
  const overflow = () => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
  const desktop = () => page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1.5 });
  const phone = () => page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const setTheme = async (t) => { await go('/settings/appearance', 700); await page.click(`[data-testid="theme-${t}"]`); await sleep(500); };

  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await page.evaluate((() => ['agree-terms', 'consent-location', 'consent-health'].forEach((t) => { const el = document.querySelector(`[data-testid="${t}"]`); if (el && !el.checked) el.click(); }))); await clickText('Get started');
  await page.type('input[autocomplete="given-name"]', 'Alex');
  await clickText('Continue'); await clickText('Continue'); await clickText('Continue');
  await clickText('HYROX'); await clickText('Continue');
  await clickText('Start training');
  await page.waitForFunction(() => !document.body.innerText.includes('Your daily targets'), { timeout: 15000 });
  await sleep(800);
  await setTheme('dark');

  // Seed demo workouts + "joined all of November" straight into the app's IndexedDB, then reload.
  const workouts = seedWorkouts();
  await page.evaluate(async (ws) => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('keyval-store'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const get = (k) => new Promise((res) => { const q = db.transaction('keyval').objectStore('keyval').get(k); q.onsuccess = () => res(q.result); });
    const put = (k, v) => new Promise((res) => { const tx = db.transaction('keyval', 'readwrite'); tx.objectStore('keyval').put(v, k); tx.oncomplete = res; });
    const data = await get('hybrd:local:data'); const prof = await get('hybrd:local:profile');
    data.workouts = [...(data.workouts || []), ...ws];
    await put('hybrd:local:data', data);
    window.__prof = prof;
  }, workouts);
  // November lineup ids from the page's own bundle aren't reachable; join November via the lib copy loaded in Node.
  const { monthlyLineup } = await import('../src/lib/challenges.ts');
  const novIds = monthlyLineup('2026-11').challenges.map((c) => c.id);
  await page.evaluate(async (ids) => {
    const db = await new Promise((res) => { const r = indexedDB.open('keyval-store'); r.onsuccess = () => res(r.result); });
    const get = (k) => new Promise((res) => { const q = db.transaction('keyval').objectStore('keyval').get(k); q.onsuccess = () => res(q.result); });
    const put = (k, v) => new Promise((res) => { const tx = db.transaction('keyval', 'readwrite'); tx.objectStore('keyval').put(v, k); tx.oncomplete = res; });
    const prof = await get('hybrd:local:profile');
    prof.challenges = { v: 1, joined: { '2026-11': ids }, trophies: [] };
    await put('hybrd:local:profile', prof);
  }, novIds);
  await page.goto(BASE, { waitUntil: 'networkidle0' }); await sleep(1200);
  expect(await page.$('[data-testid="trophy-unlock"]') !== null, 'unlock banner shows for November trophies (previous-month grace)');

  // Bottom nav unchanged (5 tabs)
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.bottom-nav a')].map((a) => a.textContent.trim()));
  expect(JSON.stringify(tabs) === JSON.stringify(['Home', 'Social', 'Record', 'Train', 'Fuel']), `bottom nav untouched (${tabs.join(', ')})`);
  expect(/Monthly challenges/i.test(await text()), 'Home shows the Challenges entry card');

  // This Month — join all (real UI path), trophies auto-unlock
  await go('/challenges', 1000);
  let t = await text();
  expect(/December 2026/i.test(t) && /Winter Forge/i.test(t), 'December lineup with Winter Forge theme');
  expect(/11\s*days/i.test(t) || /\b11\b/.test(await page.$eval('[data-testid="chal-countdown"]', (e) => e.textContent)), 'countdown shows 11 days left on Dec 20');
  await page.click('[data-testid="chal-join-all"]'); await sleep(1200);
  expect(await page.$('[data-testid="trophy-unlock"]') !== null, 'unlock banner after joining December challenges');
  const joined = await page.$eval('[data-testid="chal-joined"]', (e) => e.textContent);
  expect(/^11\s*\/\s*11/.test(joined), `all 11 challenges joined (${joined})`);

  // Phone screenshot + header/overflow checks
  const bannerTxt = await page.$eval('[data-testid="trophy-unlock"]', (e) => e.textContent);
  expect(/trophies unlocked/i.test(bannerTxt), `several unlocks at once → one combined banner (${bannerTxt})`);
  for (let i = 0; i < 10 && await page.$('[data-testid="trophy-unlock"]'); i++) { await page.click('[data-testid="trophy-unlock"] .icon-btn'); await sleep(250); }
  expect(!(await page.$('[data-testid="trophy-unlock"]')), 'unlock banner dismisses');
  await page.evaluate(() => window.scrollTo(0, 0));
  const ov = await overflow();
  expect(ov <= 0, `phone 390: no horizontal overflow (${ov}px)`);
  const hdr = await page.evaluate(() => { const b = document.querySelector('.topbar .brand')?.getBoundingClientRect(); const m = document.querySelector('.topbar .dm-link, .topbar [data-testid="top-messages"], .topbar a[href*="messages"]')?.getBoundingClientRect(); return b && m ? m.left - b.right : null; });
  expect(hdr == null || hdr >= 8, `phone 390: header brand ↔ Messages gap ${hdr}px`);
  await shot('challenges-phone-390-dark');
  await shot('challenges-phone-390-dark-full', true);

  // Desktop dark — This Month
  await desktop(); await sleep(600);
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await page.evaluate(() => !!document.querySelector('.side-nav a[href$="/challenges"]')), 'desktop sidebar has Challenges');
  await shot('challenges-desktop-dark');
  await shot('challenges-desktop-dark-full', true);

  // Trophy Case
  await go('/challenges?tab=trophies', 1000);
  t = await text();
  const earned = await page.$$eval('[data-testid="trophy-earned"] .trophy-tile', (els) => els.map((e) => e.className));
  expect(earned.some((c) => /r-rare/.test(c)) && earned.some((c) => /r-epic/.test(c)) && earned.some((c) => /r-legendary/.test(c)), `Trophy Case shows Rare + Epic + Legendary (${earned.length} earned)`);
  expect(await page.$('[data-testid="trophy-locked"]') !== null, 'locked silhouettes shown');
  await shot('challenges-trophies-desktop-dark');
  await shot('challenges-trophies-desktop-dark-full', true);
  // Rarity filter
  await clickText('Legendary', '[data-testid="rarity-filter"] button'); await sleep(500);
  const leg = await page.$$eval('[data-testid="trophy-earned"] .trophy-tile', (els) => els.every((e) => e.classList.contains('r-legendary')) && els.length > 0);
  expect(leg, 'Legendary filter shows only Legendary');
  // Detail modal
  await page.click('[data-testid="trophy-earned"] .trophy-tile'); await sleep(600);
  t = await text();
  expect(await page.$('[data-testid="trophy-detail"]') !== null && /Qualifying stats/i.test(t) && /Earned in/i.test(t), 'trophy detail modal opens with stats + month');
  await shot('challenges-trophy-detail-desktop-dark');
  await page.keyboard.press('Escape'); await sleep(300);
  await clickText('Mythic', '[data-testid="rarity-filter"] button'); await sleep(400);
  await page.click('[data-testid="trophy-locked"] .trophy-tile'); await sleep(500);
  t = await text();
  expect(/Requirement:/i.test(t), 'locked trophy detail shows exact requirement');
  await shot('challenges-locked-mythic-desktop-dark');
  await page.keyboard.press('Escape'); await sleep(300);

  // Me shelf
  await go('/me', 900);
  expect(await page.$('.trophy-shelf .shelf-item') !== null, 'Me shows Trophy Case shelf');
  await page.evaluate(() => document.querySelector('.trophy-shelf')?.scrollIntoView({ block: 'center' }));
  await shot('challenges-me-shelf-desktop-dark');
  // Train entry
  await go('/train', 900);
  expect(await page.$('.chal-entry.train') !== null, 'Train shows the Challenges entry card');
  await go('/', 900);
  await shot('challenges-home-desktop-dark');

  // Light mode
  await setTheme('light');
  await go('/challenges', 1000); await page.evaluate(() => window.scrollTo(0, 0));
  await shot('challenges-desktop-light');
  await go('/challenges?tab=trophies', 900);
  await shot('challenges-trophies-desktop-light');
  await phone(); await sleep(500);
  await go('/challenges', 900); await page.evaluate(() => window.scrollTo(0, 0));
  const ov2 = await overflow(); expect(ov2 <= 0, `phone 390 light: no horizontal overflow (${ov2}px)`);
  await shot('challenges-phone-390-light');
  for (const w of [360, 375, 414, 430]) { await page.setViewport({ width: w, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); await sleep(400); const o = await overflow(); expect(o <= 0, `phone ${w}: no horizontal overflow (${o}px)`); }
  await setTheme('dark');

  await browser.close();
  const real = errors.filter((e) => !/^FAIL/.test(e));
  console.log(errors.length ? `\n${errors.length} problem(s):\n` + errors.join('\n') : '\nall checks passed, 0 console errors');
  process.exit(errors.length ? 1 : 0);
}
run().catch((e) => { console.error(e); process.exit(1); });
