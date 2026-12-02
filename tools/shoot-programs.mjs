// Browser checks + preview screenshots for the Dec 2026 program expansion.
//   PORT=4199 node tools/serve.mjs &   then   PORT=4199 OUT=/workspace/hybrd-preview/ node tools/shoot-programs.mjs
import puppeteer from 'puppeteer-core';
const PORT = process.env.PORT || '4173';
const BASE = `http://localhost:${PORT}/hybrd/`;
const OUT = (process.env.OUT || '/workspace/hybrd-preview/').replace(/\/?$/, '/');
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NEW_B = ['hyrox-first', 'ruck-starter', 'hybrid-start', 'cardio-start', 'cali-first-pull-up', 'run-skills'];
const NEW_E = ['ruck-expert', 'hyrox-pace', 'hybrid-double', 'cali-weighted', 'run-hills-speed', 'ride-polarized', 'cardio-expert'];

async function run() {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.emulateTimezone('America/New_York');
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.${m.type()}: ${m.text()} @ ${page.url()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith('http://localhost') && !r.url().includes('openstreetmap')) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
  const shot = async (name, full = false) => { await sleep(600); await page.screenshot({ path: `${OUT}${name}.png`, fullPage: full }); console.log('shot', name); };
  const clickText = async (txt, sel = 'button, a') => {
    const ok = await page.evaluate((t, s) => { const el = [...document.querySelectorAll(s)].find((e) => e.textContent.trim().includes(t)); if (el) { el.click(); return true; } return false; }, txt, sel);
    if (!ok) throw new Error(`no element with text ${txt}`);
    await sleep(400);
  };
  const go = async (path, wait = 900) => { await page.evaluate((p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }, '/hybrd' + path); await sleep(wait); };
  const scrollToSel = (sel, off = 90) => page.evaluate((q, o) => { const el = document.querySelector(q); if (el) { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -o); } }, sel, off);
  const text = () => page.evaluate(() => document.body.innerText);
  const tiles = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="program-grid"] .tile')].map((e) => e.querySelector('h3').textContent));
  const expect = (cond, msg) => { if (!cond) errors.push(msg); else console.log('ok', msg); };

  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await page.evaluate((() => ['agree-terms', 'consent-location', 'consent-health'].forEach((t) => { const el = document.querySelector(`[data-testid="${t}"]`); if (el && !el.checked) el.click(); }))); await clickText('Get started');
  await page.type('input[autocomplete="given-name"]', 'Alex');
  await clickText('Continue'); await clickText('Continue'); await clickText('Continue');
  await clickText('HYROX'); await clickText('Continue');
  await clickText('Start training');
  await page.waitForFunction(() => !document.body.innerText.includes('Your daily targets'), { timeout: 15000 });
  await sleep(600);

  // 1. Beginner filter
  await go('/train');
  await clickText('Beginner', '[data-testid="level-filter"] button'); await sleep(500);
  let t = await text(); let ts = await tiles();
  expect(NEW_B.length === 6 && ['HYROX First Race Starter', 'Rucking Starter', 'Hybrid Starter: Strength + Engine', 'Low-Impact Cardio Starter', 'First Pull-Up & Push-Up Path', 'Beginner Run Skills: Strides, Hills & Long Easy'].every((n) => ts.includes(n)), `Beginner filter lists the 6 new programs (${ts.length} tiles)`);
  expect(!/Expert tier/.test(t), 'Beginner filter has no Expert tier');
  expect(/\d+ programs · \d+ workouts · Beginner/.test(t), 'program count line reflects Beginner');
  await scrollToSel('[data-testid="program-grid"]', 70);
  await shot('04-phone-train-beginner-tiles');
  await page.setViewport({ width: 1280, height: 1100, deviceScaleFactor: 1.5 });
  await sleep(500);
  await scrollToSel('[data-testid="level-filter"]', 30);
  await shot('01-train-beginner');
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await shot('01-train-beginner-full', true);

  // 2. Discipline filter + search
  await clickText('HYROX', '[data-testid="discipline-filter"] button'); await sleep(400);
  ts = await tiles();
  expect(ts.length === 1 && ts[0] === 'HYROX First Race Starter', `Beginner + HYROX → 1 program (${ts.join('|')})`);
  await clickText('Rucking', '[data-testid="discipline-filter"] button'); await sleep(400);
  ts = await tiles(); expect(ts.length === 1 && ts[0] === 'Rucking Starter', `Beginner + Rucking → Rucking Starter (${ts.join('|')})`);
  await clickText('All disciplines', '[data-testid="discipline-filter"] button'); await sleep(300);
  await page.type('[data-testid="program-search"]', 'sandbag'); await sleep(400);
  ts = await tiles(); expect(ts.length >= 1 && ts.includes('HYROX First Race Starter'), `search "sandbag" finds HYROX starter (${ts.join('|')})`);
  await page.$eval('[data-testid="program-search"]', (el) => { el.value = ''; }); await page.type('[data-testid="program-search"]', 'zzzzz'); await sleep(300);
  expect(/no programs match/i.test(await text()), 'empty state when nothing matches');
  await page.$eval('[data-testid="program-search"]', (el) => el.select()); await page.keyboard.press('Backspace'); await sleep(300);

  // 3. Expert (advanced) filter
  await clickText('Expert', '[data-testid="level-filter"] button'); await sleep(500);
  ts = await tiles();
  expect(NEW_E.length === 7 && ['Expert Rucking: Load, Hills & Long Ruck', 'Expert HYROX: Half-Race Blocks & Pace Lab', 'Expert Hybrid: Erg-Run Couplets & Heavy Lower', 'Expert Calisthenics: Weighted Strength & Density', 'Expert Running: Hills, Short Intervals & Progression Long Runs', 'Expert Cycling: Polarized Intervals & Sprints', 'Expert Conditioning: Tabata, Sprints & Engine Pyramids'].every((n) => ts.includes(n)), `Expert filter lists the 7 new programs (${ts.length} tiles)`);
  expect(ts.length === 12, `Expert filter shows 12 programs (${ts.length})`);
  await scrollToSel('[data-testid="program-grid"]', 70);
  await shot('05-phone-train-advanced-tiles');
  await page.setViewport({ width: 1280, height: 1100, deviceScaleFactor: 1.5 });
  await sleep(500);
  await scrollToSel('[data-testid="level-filter"]', 30);
  await shot('02-train-advanced');
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await shot('02-train-advanced-full', true);

  // 4. Workout detail
  await go('/train/program/hyrox-first');
  t = await text();
  for (const k of ['Who it’s for', 'Before you start', 'Station Skills A', 'Warm-up', 'Cool-down', 'Easier', 'Harder', 'Mini-HYROX', 'Sources', 'Season 26/27', 'Beginner · start easy']) expect(t.toLowerCase().includes(k.toLowerCase()), `HYROX starter shows "${k}"`);
  await page.evaluate(() => { const h = [...document.querySelectorAll('h3')].find((e) => e.textContent.includes('Station Skills A')); if (h) { h.scrollIntoView({ block: 'start' }); window.scrollBy(0, -110); } });
  await shot('03-workout-detail');
  await shot('03-workout-detail-full', true);

  // 5. Every new program page renders, has sources + warm-up/cool-down; timers + logger open for the new sessions
  for (const id of [...NEW_B, ...NEW_E]) {
    await go(`/train/program/${id}`, 500);
    t = await text();
    expect(!/Program not found/i.test(t) && /Sources/i.test(t) && /Warm-up/i.test(t) && /Cool-down/i.test(t) && /Easier/i.test(t), `${id} page complete`);
  }
  for (const [pid, sid, needle] of [['ruck-starter', 'hills', 'Uphill ruck'], ['run-skills', 'hills', 'Hill'], ['cardio-start', 'intervals', 'Work'], ['hyrox-first', 'mini', 'Run 1'], ['hyrox-pace', 'first-half', 'Run 1'], ['ride-polarized', '4x8', '4 × 8 min'], ['cardio-expert', 'tabata', 'Tabata work'], ['run-hills-speed', 'over-under', 'Over']]) {
    const sess = await page.evaluate(() => 0);
    void sess;
    await go(`/train/program/${pid}`, 500);
    await page.evaluate((s) => { const a = document.querySelector(`[data-testid="timer-${s}"]`); if (a) a.click(); }, sid);
    await sleep(900);
    t = await text();
    expect(page.url().includes('/timers') && t.toLowerCase().includes(needle.toLowerCase()), `${pid}/${sid} timer opens (${needle})`);
  }
  await go('/train/log?program=ruck-starter&session=circuit', 700);
  t = await text(); expect(/Ruck \(loaded walk\)|Ruck \+ Bodyweight Circuit/i.test(t), 'logger opens a new session');
  for (const ex of ['ruck', 'incline-walk', 'step-up', 'neg-pull-up', 'bird-dog', 'side-plank', 'hill-sprint']) { await go(`/train/exercise/${ex}`, 400); t = await text(); expect(!/not found/i.test(t) && t.length > 100, `exercise page ${ex}`); }
  await go('/train?tab=library', 500);
  t = await text(); expect(/Search \d+\+ exercises/.test(await page.evaluate(() => document.querySelector('.search input').placeholder)), 'library search placeholder shows count');
  // overflow check at 320 px
  await page.setViewport({ width: 320, height: 700, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  for (const path of ['/train', '/train/program/ruck-expert', '/train/program/hyrox-first']) { await go(path, 500); const w = await page.evaluate(() => document.documentElement.scrollWidth); expect(w <= 322, `no horizontal overflow at 320px on ${path} (${w})`); }
  await browser.close();
  if (errors.length) { console.error('\nPROBLEMS:\n' + errors.join('\n')); process.exit(1); }
  console.log('\nall browser checks passed');
}
run().catch((e) => { console.error(e); process.exit(1); });
