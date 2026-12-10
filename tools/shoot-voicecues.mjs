// Headless checks + previews for Build 2026.12.10-voicecues: voice countdown (last 10 s) and distance announcements.
//   rm -rf /tmp/hybrd-demo-dist && cp -r dist /tmp/hybrd-demo-dist && sed -i "s#supabaseUrl: '[^']*'#supabaseUrl: ''#; s#supabaseAnonKey: '[^']*'#supabaseAnonKey: ''#; s#betaGateEnabled: true#betaGateEnabled: false#" /tmp/hybrd-demo-dist/config.js
//   DIST=/tmp/hybrd-demo-dist PORT=4182 node tools/serve.mjs &   then   PORT=4182 node tools/shoot-voicecues.mjs
// speechSynthesis is replaced by a recorder (every utterance + what the clock showed at that moment). GPS is a fake
// navigator.geolocation driven from the test, with Date.now() skewed forward so a 3-mile route takes seconds.
import puppeteer from 'puppeteer-core';
const PORT = process.env.PORT || '4182';
const BASE = 'http://localhost:' + PORT + '/hybrd/';
const OUT = (process.env.OUT || '/workspace/hybrd-previews/').replace(/\/?$/, '/');
const ONLY = process.env.ONLY || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const expect = (c, m) => { if (!c) { fails++; console.error('FAIL', m); } else console.log('ok', m); };
const iphone = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const android = { width: 412, height: 915, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true };
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const errs = [];
const WORDS = { ten: 10, nine: 9, eight: 8, seven: 7, six: 6, five: 5, four: 4, three: 3, two: 2, one: 1 };

async function openPage(viewport, theme, ua) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  if (ua) await page.setUserAgent(ua);
  await page.setViewport(viewport);
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.evaluateOnNewDocument((t) => {
    if (t) localStorage.setItem('hybrd:theme', t);
    // speech recorder
    window.__said = []; window.__cancels = 0;
    const stub = {
      speaking: false, pending: false, paused: false,
      speak(u) { if ((u.text || '').trim()) window.__said.push({ text: u.text, shown: (document.querySelector('.session .big-num') || {}).textContent || '', at: Date.now(), vol: u.volume, rate: u.rate }); },
      cancel() { window.__cancels++; }, pause() {}, resume() {}, getVoices() { return []; }, addEventListener() {}, removeEventListener() {},
    };
    Object.defineProperty(window, 'speechSynthesis', { value: stub, configurable: true });
    // fake GPS + skewable clock
    window.__skew = 0; const rn = Date.now.bind(Date); Date.now = () => rn() + window.__skew;
    const cbs = new Map(); let id = 0;
    const mk = (lat, lng, acc) => ({ coords: { latitude: lat, longitude: lng, accuracy: acc ?? 5, altitude: null, altitudeAccuracy: null, speed: null, heading: null }, timestamp: Date.now() });
    const geo = { watchPosition(ok) { id++; cbs.set(id, ok); setTimeout(() => ok(mk(window.__lat || 40.7, -74)), 10); return id; }, clearWatch(i) { cbs.delete(i); }, getCurrentPosition(ok) { setTimeout(() => ok(mk(window.__lat || 40.7, -74)), 10); } };
    Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true });
    window.__emit = (lat, lng, acc) => { window.__lat = lat; const p = mk(lat, lng, acc); cbs.forEach((cb) => cb(p)); };
    window.__route = async (steps, stepM, dtMs) => {
      let lat = window.__lat || 40.7;
      for (let i = 0; i < steps; i++) {
        window.__skew += dtMs; lat += stepM / 111195; window.__emit(lat, -74, 5);
        if (i % 4 === 0) { window.__skew += 300; window.__emit(lat + 0.4 / 111195, -74, 5); } // GPS jitter (< min move)
        if (i % 7 === 0) { window.__skew += 200; window.__emit(lat, -74, 5); } // same spot reported again
        await new Promise((r) => setTimeout(r, 3));
      }
    };
  }, theme || null);
  await page.goto(BASE, { waitUntil: 'networkidle0' });
  const clickText = async (t) => { await page.evaluate((t) => { const el = [...document.querySelectorAll('button, a')].find((e) => e.textContent.trim().includes(t)); el?.click(); }, t); await sleep(450); };
  await page.evaluate(() => ['agree-terms', 'consent-location', 'consent-health'].forEach((t) => { const el = document.querySelector('[data-testid="' + t + '"]'); if (el && !el.checked) el.click(); }));
  await clickText('Get started');
  await page.type('input[autocomplete="given-name"]', 'José');
  await clickText('Continue'); await clickText('Continue'); await clickText('Continue');
  await clickText('HYROX'); await clickText('Running');
  await clickText('Continue');
  await clickText('Explore with sample data first');
  await sleep(1200); await page.keyboard.press('Escape'); await sleep(200);
  return page;
}
const helpers = (page, prefix) => ({
  go: async (p, wait = 900) => { await page.evaluate((x) => { history.pushState({}, '', x); dispatchEvent(new PopStateEvent('popstate')); }, '/hybrd' + p); await sleep(wait); },
  tid: (t) => page.$('[data-testid="' + t + '"]'),
  click: async (t, wait = 500) => { const ok = await page.evaluate((t) => { const el = document.querySelector('[data-testid="' + t + '"]'); if (el) { el.click(); return true; } return false; }, t); await sleep(wait); return ok; },
  clickText: async (t, wait = 450) => { await page.evaluate((t) => { const el = [...document.querySelectorAll('button, a')].find((e) => e.textContent.trim() === t || e.getAttribute('aria-label') === t); el?.click(); }, t); await sleep(wait); },
  text: (t) => page.evaluate((t) => document.querySelector('[data-testid="' + t + '"]')?.textContent || '', t),
  said: () => page.evaluate(() => window.__said.splice(0)),
  cancels: () => page.evaluate(() => window.__cancels),
  shot: async (n) => {
    await sleep(500);
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(ov <= 1, prefix + n + ': no sideways overflow (' + ov + ')');
    await page.screenshot({ path: OUT + 'voicecues-' + prefix + n + '.png' }); console.log('shot', 'voicecues-' + prefix + n + '.png');
  },
});
const secsOf = (s) => { const m = (s || '').match(/(\d+):(\d\d)/); return m ? +m[1] * 60 + +m[2] : NaN; };
const nums = (said) => said.map((x) => WORDS[x.text]).filter((x) => x != null);
const TEN = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1];

// ===================================================== iPhone, dark
{
  const page = await openPage(iphone, 'dark');
  const h = helpers(page, '');
  const voiceOn = await page.evaluate(() => { try { return JSON.stringify(localStorage).includes('"voice":true'); } catch { return false; } });
  console.log('general Voice cues on in sample profile:', voiceOn);

  // ---- Settings
  await h.go('/settings/notifications');
  for (const t of ['set-voice-countdown', 'set-voice-distance', 'set-voice-calm', 'voice-test']) expect(!!(await h.tid(t)), 'Settings › Sounds & voice cues has ' + t);
  const pressed = await page.evaluate(() => ['set-voice-countdown', 'set-voice-distance', 'set-voice-calm'].map((t) => document.querySelector('[data-testid="' + t + '"]')?.getAttribute('aria-pressed')));
  expect(pressed.join() === 'true,true,false', 'defaults: countdown on, distance on, meditation/breathwork off (' + pressed + ')');
  await page.evaluate(() => document.getElementById('voice-countdown')?.scrollIntoView({ block: 'start' })); await page.evaluate(() => window.scrollBy(0, -80));
  await h.shot('settings');
  await page.evaluate(() => document.getElementById('meditation')?.scrollIntoView({ block: 'start' })); await page.evaluate(() => window.scrollBy(0, -80));
  await h.shot('settings-meditation');
  // search
  await h.go('/settings');
  const search = async (q) => { await page.evaluate(() => { const i = document.querySelector('input[aria-label="Search settings"]'); if (i) i.value = ''; }); await page.click('input[aria-label="Search settings"]', { clickCount: 3 }); await page.keyboard.press('Backspace'); await page.type('input[aria-label="Search settings"]', q); await sleep(500); return page.evaluate(() => document.body.innerText); };
  const sres = await search('countdown');
  expect(/Voice countdown \(last 10 sec\)/.test(sres), 'settings search "countdown" finds the toggle');
  expect(/Distance announcements/.test(await search('mile announce')), 'settings search "mile" finds distance announcements');

  // ---- Timer countdown: 5 s get-ready + 15 s countdown
  const setCd = (sec) => page.evaluate((sec) => { const k = 'hybrd:t:cfg'; const c = JSON.parse(localStorage.getItem(k) || '{}'); localStorage.setItem(k, JSON.stringify({ ...c, cdMin: 0, cdSec: sec })); localStorage.removeItem('hybrd:t:countdown'); }, sec);
  await h.go('/train'); await setCd(15);
  await h.go('/timers?t=countdown');
  expect(!!(await h.tid('timer-voice-chip')), 'timer screen quick toggle');
  expect(/Voice countdown: On/.test(await h.text('timer-voice-chip')), 'timer chip shows On');
  await h.said();
  await h.clickText('Start', 100);
  await sleep(3000);
  await h.shot('timer-running');
  await sleep(18500);
  let said = await h.said();
  console.log('  countdown run:', said.map((x) => x.text + '@' + x.shown).join(', '));
  const n1 = nums(said);
  expect(JSON.stringify(n1) === JSON.stringify([4, 3, 2, 1, ...TEN]), 'get-ready 4…1 then countdown 10…1, each exactly once: ' + n1);
  expect(said.filter((x) => WORDS[x.text]).every((x) => secsOf(x.shown) === WORDS[x.text]), 'every number spoken while the clock showed that number (in sync)');
  const words = said.map((x) => x.text);
  expect(voiceOn ? words.includes('Done. Great work.') : words.includes('Go') && words[words.length - 1] === 'Time', 'end cues: "Go" after get-ready, "Time" at the end (' + words.slice(-2) + ')');

  // ---- pause cancels, resume never repeats
  await h.clickText('Hold to reset', 100);
  await page.evaluate(() => { localStorage.removeItem('hybrd:t:countdown'); });
  await h.go('/train'); await setCd(15); await h.go('/timers?t=countdown'); await h.said();
  await h.clickText('Start', 100);
  const c0 = await h.cancels();
  for (let i = 0; i < 160; i++) { const s = await page.evaluate(() => window.__said.map((x) => x.text)); if (s.includes('seven')) break; await sleep(100); }
  await page.evaluate(() => document.querySelector('[aria-label="Pause"]')?.click()); await sleep(150);
  const c1 = await h.cancels();
  expect(c1 > c0, 'Pause cancels speech (' + c0 + ' → ' + c1 + ')');
  const before = (await page.evaluate(() => window.__said.length));
  await sleep(3000);
  expect((await page.evaluate(() => window.__said.length)) === before, 'nothing spoken while paused');
  await page.evaluate(() => document.querySelector('[aria-label="Resume"]')?.click());
  await sleep(8500);
  said = await h.said();
  const n2 = nums(said);
  expect(JSON.stringify(n2) === JSON.stringify([4, 3, 2, 1, ...TEN]), 'pause at 7 + resume: 10…1 still once each, no repeat: ' + n2);

  // ---- toggle off = silence
  await page.evaluate(() => { localStorage.removeItem('hybrd:t:countdown'); });
  await h.go('/train'); await setCd(5); await h.go('/timers?t=countdown');
  await h.click('timer-voice-chip', 400);
  expect(/Off/.test(await h.text('timer-voice-chip')), 'timer chip turns Off');
  await h.said();
  await h.clickText('Start', 100);
  await sleep(11000);
  said = await h.said();
  expect(voiceOn ? nums(said).length === 0 : said.length === 0, 'countdown off: silent (' + said.map((x) => x.text) + ')');
  await h.go('/settings/notifications');
  const persisted = await page.evaluate(() => document.querySelector('[data-testid="set-voice-countdown"]')?.getAttribute('aria-pressed'));
  expect(persisted === 'false', 'timer chip and Settings share one saved setting');
  await h.click('set-voice-countdown', 400); await h.said();

  // ---- GPS: run 3.2 mi (imperial), walk 3.3 km (metric), ride 3.1 mi (speed), distance off
  const record = async (type, units, steps, stepM, dtMs, label) => {
    await page.evaluate(() => localStorage.removeItem('hybrd:rec'));
    await page.reload({ waitUntil: 'networkidle0' }); await sleep(800);
    await h.go('/record?type=' + type, 1500);
    await h.click('rm-sport', 600);
    await page.evaluate((i) => document.querySelectorAll('[data-testid="rm-sport-sheet"] button')[i]?.click(), ['run', 'walk', 'cycle'].indexOf(type)); await sleep(500);
    await page.evaluate(() => document.querySelector('[aria-label^="More options"]')?.click()); await sleep(600);
    await page.evaluate((u) => document.querySelector('[data-testid="rm-more"] [data-unit="' + u + '"]')?.click(), units); await sleep(300);
    if (label) await h.shot(label);
    await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelector('.sheet-x, [aria-label="Close"]')?.click()); await sleep(400);
    await h.said();
    await h.click('record-start', 1200);
    await page.evaluate((a) => window.__route(a[0], a[1], a[2]), [steps, stepM, dtMs]);
    await sleep(800);
    const dist = await h.text('rm-dist');
    return { said: (await h.said()).map((x) => x.text), dist };
  };
  let r = await record('run', 'mi', 740, 7, 2000, 'record-more');
  console.log('  run:', r.dist, r.said);
  let ann = r.said.filter((x) => /^\d+ miles?\./.test(x));
  expect(JSON.stringify(ann.map((x) => parseInt(x))) === '[1,2,3]', 'GPS run 3.2 mi: announces 1, 2, 3 miles once each (' + r.dist + ' on screen)');
  expect(/^1 mile\. Time \d+ minutes? \d+ seconds?\. Last mile pace \d+:\d\d per mile\.$/.test(ann[0] || ''), 'run phrase: ' + ann[0]);
  await h.shot('record-run');
  r = await record('walk', 'km', 1040, 3.2, 2000);
  console.log('  walk:', r.dist, r.said);
  ann = r.said.filter((x) => /^\d+ kilometers?\./.test(x));
  expect(JSON.stringify(ann.map((x) => parseInt(x))) === '[1,2,3]', 'GPS walk 3.3 km (metric): 1, 2, 3 km once each');
  expect(ann.every((x) => /per kilometer\.$/.test(x)), 'metric walk phrase uses kilometers');
  r = await record('cycle', 'mi', 360, 14, 2000);
  console.log('  ride:', r.dist, r.said);
  ann = r.said.filter((x) => /^\d+ miles?\./.test(x));
  const mph = ann.map((x) => +((x.match(/Average (\d+\.\d) miles per hour/) || [])[1] || 0));
  expect(ann.length === 3 && mph.every((v) => v > 14 && v < 17.5), 'bike announces average speed (mph ' + mph + '; the fake route is ≈14–15 mph on the app clock)');
  expect(ann.every((x) => !/pace/.test(x)), 'bike never says pace');
  // distance off
  await h.go('/settings/notifications'); await h.click('set-voice-distance', 400);
  r = await record('run', 'mi', 300, 7, 2000);
  expect(r.said.filter((x) => /mile/.test(x)).length === 0, 'distance announcements off: silent on a 1.3 mi run');
  await h.go('/settings/notifications'); await h.click('set-voice-distance', 400);
  await page.evaluate(() => localStorage.removeItem('hybrd:rec'));

  // ---- Help
  await page.reload({ waitUntil: 'networkidle0' }); await sleep(600);
  await h.go('/settings/help', 1200);
  await page.evaluate(() => document.getElementById('voice-cues')?.scrollIntoView({ block: 'start' })); await page.evaluate(() => window.scrollBy(0, -70));
  expect(/iOS pauses the page/.test(await page.evaluate(() => document.body.innerText)), 'Help explains lock-screen limits');
  await h.shot('help');
  await page.browserContext().close();
}

// ===================================================== Android, dark: interval timer + Record More sheet
{
  const page = await openPage(android, 'dark', 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36');
  const h = helpers(page, 'android-');
  await h.go('/timers?t=tabata');
  expect(!!(await h.tid('timer-voice-chip')), 'android: Tabata shows the voice chip');
  await h.clickText('Start', 100);
  await sleep(25500);
  const said = await h.said();
  console.log('  tabata:', said.map((x) => x.text).join(', '));
  expect(JSON.stringify(nums(said).slice(0, 14)) === JSON.stringify([4, 3, 2, 1, ...TEN]), 'android Tabata: get-ready 4…1, first 20 s work 10…1');
  await h.shot('tabata');
  await page.browserContext().close();
}

// ===================================================== iPhone, light: settings
{
  const page = await openPage(iphone, 'light');
  const h = helpers(page, 'light-');
  await h.go('/settings/notifications');
  await page.evaluate(() => document.getElementById('voice-countdown')?.scrollIntoView({ block: 'start' })); await page.evaluate(() => window.scrollBy(0, -80));
  await h.shot('settings');
  await h.go('/timers?t=interval');
  await h.shot('timer');
  await page.browserContext().close();
}

await browser.close();
const real = errs.filter((e) => !/ResizeObserver|Failed to fetch|NetworkError|tile|maplibre|WebGL/i.test(e));
expect(real.length === 0, 'no page errors (' + real.slice(0, 3).join(' | ') + ')');
console.log(fails ? fails + ' FAILED' : 'ALL VOICE CUE CHECKS PASSED');
process.exit(fails ? 1 : 0);
