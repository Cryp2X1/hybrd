// Checks + preview screenshots for Train › Meditation (Build 2026.12.10-meditate).
//   rm -rf /tmp/hybrd-demo-dist && cp -r dist /tmp/hybrd-demo-dist && sed -i "s#supabaseUrl: '[^']*'#supabaseUrl: ''#; s#supabaseAnonKey: '[^']*'#supabaseAnonKey: ''#; s#betaGateEnabled: true#betaGateEnabled: false#" /tmp/hybrd-demo-dist/config.js
//   DIST=/tmp/hybrd-demo-dist PORT=4182 node tools/serve.mjs &   then   PORT=4182 node tools/shoot-meditation.mjs
// The session clock is fast-forwarded by scaling performance.now() (window.__speed) — no test hooks in the app.
import puppeteer from 'puppeteer-core';
const PORT = process.env.PORT || '4182';
const ORIGIN = 'http://localhost:' + PORT;
const BASE = ORIGIN + '/hybrd/';
const OUT = (process.env.OUT || '/workspace/hybrd-previews/').replace(/\/?$/, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const expect = (c, m) => { if (!c) { fails++; console.error('FAIL', m); } else console.log('ok', m); };
const iphone = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const android = { width: 412, height: 915, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true };
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const errs = [];

async function openPage(viewport, theme) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport(viewport);
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.evaluateOnNewDocument((t) => {
    const real = performance.now.bind(performance); let last = real(), virt = last; window.__speed = 1;
    performance.now = () => { const r = real(); virt += (r - last) * (window.__speed || 1); last = r; return virt; };
    if (t) localStorage.setItem('hybrd:theme', t);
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
  body: () => page.evaluate(() => document.body.innerText),
  tid: (t) => page.$('[data-testid="' + t + '"]'),
  click: async (t, wait = 500) => { const ok = await page.evaluate((t) => { const el = document.querySelector('[data-testid="' + t + '"]'); if (el) { el.click(); return true; } return false; }, t); await sleep(wait); return ok; },
  text: (t) => page.evaluate((t) => document.querySelector('[data-testid="' + t + '"]')?.textContent || '', t),
  shot: async (n) => {
    await sleep(500);
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(ov <= 1, prefix + n + ': no sideways overflow (' + ov + ')');
    await page.screenshot({ path: OUT + 'meditate-' + prefix + n + '.png' }); console.log('shot', prefix + n);
  },
  secs: async (t) => { const s = await page.evaluate((t) => document.querySelector('[data-testid="' + t + '"]')?.textContent || '', t); const m = s.match(/(\d+):(\d\d)/); return m ? +m[1] * 60 + +m[2] : NaN; },
});

// ===================================================== iPhone, dark (default)
{
  const page = await openPage(iphone, 'dark');
  const h = helpers(page, '');
  await h.go('/train');
  expect(!!(await h.tid('train-meditate-entry')), 'Train › Programs shows the Meditation entry card');
  await page.evaluate(() => document.querySelector('[data-testid="train-meditate-entry"]')?.scrollIntoView({ block: 'center' })); await h.shot('train-entry');
  // Meditate tab
  await page.evaluate(() => { const b = [...document.querySelectorAll('.seg button')].find((x) => x.textContent.trim() === 'Meditate'); b?.click(); }); await sleep(700);
  expect(/tab=meditate/.test(page.url()), 'Meditate tab opens /train?tab=meditate');
  expect(!!(await h.tid('meditate-hub')), 'hub renders');
  const stats = await h.text('meditate-stats');
  expect(/day streak/.test(stats) && /min this week/.test(stats), 'hub shows streak + weekly minutes: ' + stats);
  await page.evaluate(() => window.scrollTo(0, 0)); await h.shot('hub');
  for (const lv of ['beginner', 'intermediate', 'expert']) {
    await page.evaluate((lv) => { const b = [...document.querySelectorAll('[data-testid="meditate-level-filter"] button')].find((x) => x.textContent.trim().toLowerCase() === lv); b?.click(); }, lv); await sleep(500);
    const n = await page.$$eval('[data-testid="meditate-level-' + lv + '"] .med-tile', (x) => x.length);
    const others = await page.$$eval('.med-level', (x) => x.length);
    expect(n >= 5 && others === 1, lv + ' list: ' + n + ' sessions, only that level shown');
    await page.evaluate(() => document.querySelector('.med-level')?.scrollIntoView({ block: 'start' })); await page.evaluate(() => window.scrollBy(0, -70));
    await h.shot('level-' + lv);
  }
  // sections
  await h.go('/train?tab=meditate&m=start');
  const pct = await h.text('meditate-path-pct');
  expect(/^3\/7/.test(pct), 'Start here shows sample progress 3/7: ' + pct);
  await h.shot('start-here');
  await h.go('/train?tab=meditate&m=learn');
  const nLessons = await page.$$eval('[data-testid^="meditate-lesson-"]', (x) => x.length);
  expect(nLessons === 11, '11 Learn lessons listed (' + nLessons + ')');
  await h.shot('learn');
  await h.click('meditate-lesson-wandering', 900);
  expect(/When your mind wanders/i.test(await h.body()) && /47%/.test(await h.body()), 'lesson opens with its content');
  await h.shot('lesson');
  for (const id of ['what-is', 'safety']) { await h.go('/train/meditate/learn/' + id, 700); expect(!!(await h.tid('meditate-lesson')), 'lesson ' + id + ' opens'); }
  expect(/988/.test(await h.body()) && /water/.test(await h.body()), 'safety lesson has crisis line + breathwork caution');
  await page.evaluate(() => window.scrollTo(0, 0)); await h.shot('lesson-safety');
  await h.go('/train/meditate/learn/wandering', 700);
  await h.click('meditate-lesson-try', 900);
  expect(/\/train\/meditate\/counting/.test(page.url()), 'lesson “Try it” opens its session');
  await h.go('/train?tab=meditate&m=progress');
  const before = await page.$$eval('[data-testid="meditate-recent"] li', (x) => x.length);
  expect(before === 4, 'progress lists the 4 sample sessions (' + before + ')');
  await h.shot('progress');

  // ---- player: First Breath, 3 min
  await h.go('/train/meditate/first-breath', 900);
  await h.shot('detail');
  await h.click('meditate-start', 400);
  expect(!!(await h.tid('meditate-player')), 'player opens full-screen');
  await sleep(3200);
  const e1 = await h.secs('meditate-elapsed');
  expect(e1 >= 2 && e1 <= 5, 'timer advances (' + e1 + ' s after ~3 s)');
  const cue1 = await h.text('meditate-cue');
  expect(/Sit comfortably/.test(cue1), 'opening cue shows: ' + cue1.slice(0, 50));
  await page.evaluate(() => { window.__speed = 8; }); await sleep(1700); await page.evaluate(() => { window.__speed = 1; });
  const cue2 = await h.text('meditate-cue');
  expect(cue2 !== cue1 && cue2.length > 10, 'later cue appears on time: ' + cue2.slice(0, 50));
  await h.shot('player');
  await h.click('meditate-pause', 300);
  const p1 = await h.secs('meditate-elapsed'); await sleep(2000); const p2 = await h.secs('meditate-elapsed');
  expect(!!(await h.tid('meditate-paused')) && p1 === p2, 'pause freezes the clock (' + p1 + ' → ' + p2 + ')');
  await h.shot('paused');
  await h.click('meditate-resume', 1200);
  const p3 = await h.secs('meditate-elapsed');
  expect(p3 > p2, 'resume continues (' + p3 + ')');
  await page.evaluate(() => { window.__speed = 80; });
  for (let i = 0; i < 30 && !(await h.tid('meditate-done')); i++) await sleep(250);
  await page.evaluate(() => { window.__speed = 1; });
  expect(!!(await h.tid('meditate-done')), 'session completes');
  expect(/3 min logged/.test(await h.text('meditate-logged')), 'completion logs 3 min: ' + (await h.text('meditate-logged')));
  await h.shot('done');

  // ---- breathing pacer: Box Breath Reset (orb + phase labels)
  await h.go('/train/meditate/box-reset', 900);
  await h.click('meditate-start', 300);
  await page.evaluate(() => { window.__speed = 20; }); await sleep(1000); await page.evaluate(() => { window.__speed = 1; }); await sleep(300);
  const lbl = await h.text('meditate-pacer-label');
  expect(/Breathe in|Hold|Breathe out/.test(lbl), 'box pacer shows a phase: ' + lbl);
  const sc = await page.evaluate(() => document.querySelector('.med-orb')?.style.transform || '');
  expect(/scale\(/.test(sc), 'orb animates (' + sc + ')');
  await h.shot('player-pacer');
  // end early after > 1 min → partial log
  await page.evaluate(() => { window.__speed = 40; }); await sleep(1600); await page.evaluate(() => { window.__speed = 1; });
  await h.click('meditate-pause', 300);
  const endTxt = await h.text('meditate-end');
  expect(/End & log \d+ min/.test(endTxt), 'end button offers to log: ' + endTxt);
  await h.click('meditate-end', 900);
  expect(/tab=meditate/.test(page.url()), 'ending returns to Meditate');
  await h.go('/train?tab=meditate&m=progress');
  const recent = await h.text('meditate-recent');
  const after = await page.$$eval('[data-testid="meditate-recent"] li', (x) => x.length);
  expect(after === before + 2 && /First Breath/.test(recent) && /ended early/.test(recent), 'history now has the completed + ended-early sessions (' + after + ')');
  await h.go('/train?tab=history');
  expect(/Meditation/.test(await h.text('history-meditate')), 'Train › History shows the Meditation summary: ' + (await h.text('history-meditate')));
  await page.evaluate(() => window.scrollTo(0, 0)); await h.shot('history');

  // ---- settings search + Help
  await h.go('/settings');
  const inp = await page.$('input[type="search"], input[placeholder*="earch"]');
  if (inp) { await inp.click(); await page.keyboard.type('meditation'); await sleep(600); expect(/Meditation voice guidance/.test(await h.body()), 'settings search finds Meditation'); await h.shot('settings-search'); }
  await h.go('/settings/notifications');
  expect(!!(await h.tid('set-med-voice')) && !!(await h.tid('set-med-bell')), 'Sounds & voice cues has Meditation toggles');

  // ---- reduced motion: no orb scaling, progress bar instead
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await h.go('/train/meditate/box-reset', 900);
  await h.click('meditate-start', 300);
  await page.evaluate(() => { window.__speed = 20; }); await sleep(1000); await page.evaluate(() => { window.__speed = 1; }); await sleep(300);
  expect(!(await page.$('.med-orb')) && !!(await page.$('.med-player .med-bar')), 'reduced motion: no orb animation, progress bar shown');
  await h.shot('reduced-motion');
  await h.click('meditate-pause', 200); await h.click('meditate-end', 600);
  await page.emulateMediaFeatures([]);
  await page.browserContext().close();
}

// ===================================================== Android size
{
  const page = await openPage(android);
  const h = helpers(page, 'android-');
  await h.go('/train?tab=meditate');
  await h.shot('hub');
  await h.go('/train/meditate/downshift', 900);
  await h.click('meditate-start', 300);
  await page.evaluate(() => { window.__speed = 20; }); await sleep(1000); await page.evaluate(() => { window.__speed = 1; }); await sleep(300);
  await h.shot('player');
  await page.browserContext().close();
}

// ===================================================== light theme
{
  const page = await openPage(iphone, 'light');
  const h = helpers(page, 'light-');
  expect((await page.evaluate(() => document.documentElement.dataset.theme)) === 'light', 'light theme applied');
  await h.go('/train?tab=meditate');
  await h.shot('hub');
  await h.go('/train/meditate/kindness-5', 900);
  await h.click('meditate-start', 300);
  await page.evaluate(() => { window.__speed = 15; }); await sleep(1000); await page.evaluate(() => { window.__speed = 1; }); await sleep(300);
  await h.shot('player');
  await page.browserContext().close();
}

expect(errs.length === 0, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
await browser.close();
console.log(fails ? '\n' + fails + ' FAILED' : '\nALL PASSED');
process.exit(fails ? 1 : 0);
