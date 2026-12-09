// Checks + preview screenshots for the section background clips (Build 2026.12.09-pagebg).
// Needs a demo-mode build (config.js without Supabase, no beta gate), e.g.
//   rm -rf /tmp/hybrd-demo-dist && cp -r dist /tmp/hybrd-demo-dist && sed -i "s#supabaseUrl: '[^']*'#supabaseUrl: ''#; s#supabaseAnonKey: '[^']*'#supabaseAnonKey: ''#; s#betaGateEnabled: true#betaGateEnabled: false#" /tmp/hybrd-demo-dist/config.js
//   DIST=/tmp/hybrd-demo-dist PORT=4182 node tools/serve.mjs &   then   PORT=4182 OUT=/workspace/hybrd-previews/ node tools/shoot-pagebg.mjs
import puppeteer from 'puppeteer-core';
const PORT = process.env.PORT || '4182';
const ORIGIN = `http://localhost:${PORT}`;
const BASE = `${ORIGIN}/hybrd/`;
const OUT = (process.env.OUT || '/workspace/hybrd-previews/').replace(/\/?$/, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const expect = (c, m) => { if (!c) { fails++; console.error('FAIL', m); } else console.log('ok', m); };
const iphone = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const android = { width: 412, height: 915, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const desk = { width: 1440, height: 900, deviceScaleFactor: 1 };
const SECTIONS = [['home', '/'], ['social', '/social'], ['record', '/record?type=indoor-cycle'], ['train', '/train'], ['fuel', '/fuel']];

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });

async function onboard(vp, theme = 'dark', reduced = false) {
  const ctx = await browser.createBrowserContext();
  await ctx.overridePermissions(ORIGIN, ['geolocation']);
  const page = await ctx.newPage();
  await page.setGeolocation({ latitude: 40.7128, longitude: -74.006, accuracy: 15 });
  await page.setViewport(vp);
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }, { name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }]);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(BASE, { waitUntil: 'networkidle0' });
  const clickText = async (t) => { const ok = await page.evaluate((t) => { const el = [...document.querySelectorAll('button, a')].find((e) => e.textContent.trim().includes(t)); if (el) { el.click(); return true; } return false; }, t); if (!ok) throw new Error('no ' + t); await sleep(350); };
  await page.evaluate(() => ['agree-terms', 'consent-location', 'consent-health'].forEach((t) => { const el = document.querySelector(`[data-testid="${t}"]`); if (el && !el.checked) el.click(); }));
  await clickText('Get started');
  await page.type('input[autocomplete="given-name"]', 'José');
  await clickText('Continue'); await clickText('Continue'); await clickText('Continue');
  await clickText('HYROX'); await clickText('Running');
  await clickText('Continue');
  await clickText('Explore with sample data first');
  await sleep(1200);
  // Dismiss anything modal that the first run may show (coach offer, etc.) by pressing Escape.
  await page.keyboard.press('Escape'); await sleep(200);
  return { ctx, page, errs };
}
const go = async (page, path, wait = 700) => { await page.evaluate((p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }, '/hybrd' + path); await sleep(wait); };
const state = (page) => page.evaluate(() => {
  const vids = [...document.querySelectorAll('video')].filter((v) => v.closest('.page-bg'));
  const v = vids[0]; const bg = document.querySelector('.page-bg');
  return { bg: bg ? bg.getAttribute('data-testid') : null, count: vids.length, playing: vids.filter((x) => !x.paused).length, src: v ? v.getAttribute('src') : null, t: v ? v.currentTime : 0,
    attrs: v ? v.hasAttribute('muted') && v.hasAttribute('playsinline') && v.loop && v.autoplay && v.getAttribute('preload') === 'metadata' && v.muted : false,
    poster: v ? v.getAttribute('poster') : null, fit: v ? getComputedStyle(v).objectFit : null, shell: document.querySelector('.shell')?.classList.contains('has-pagebg'),
    mainZ: getComputedStyle(document.querySelector('.main')).zIndex, bgPE: bg ? getComputedStyle(bg).pointerEvents : null };
});
const waitPlaying = (page) => page.waitForFunction(() => { const v = document.querySelector('.page-bg video'); return v && v.currentTime > 1; }, { timeout: 15000 }).then(() => true, () => false);

try {
  const { ctx, page, errs } = await onboard(iphone);
  // Track which clips the page ever requests.
  const reqs = [];
  page.on('request', (r) => { if (/media\/bg-/.test(r.url())) reqs.push(r.url().replace(/.*media\//, '')); });
  // Record's default outdoor start screen is a full-screen map: no clip there.
  await go(page, '/record', 1200);
  let s0 = await state(page);
  expect(!s0.bg && s0.count === 0, 'Record outdoor (map-first start screen): no backdrop');
  await page.screenshot({ path: '/workspace/pagebg-work/record-mapfirst-check.png' });
  for (const [name, path] of SECTIONS) {
    await go(page, path);
    const ok = await waitPlaying(page);
    const s = await state(page);
    expect(ok && s.bg === `page-bg-${name}` && s.src?.endsWith(`media/bg-${name}.mp4`), `${name}: own clip playing (t=${s.t.toFixed(2)})`);
    expect(s.count === 1 && s.playing === 1, `${name}: exactly one background video in the page (${s.count}, playing ${s.playing})`);
    expect(s.attrs && s.poster?.endsWith(`media/bg-${name}.jpg`) && s.fit === 'cover', `${name}: muted+playsinline in DOM, loop, preload=metadata, poster, cover`);
    expect(s.shell && s.mainZ === '1' && s.bgPE === 'none', `${name}: content above the backdrop, backdrop ignores taps`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name}: no horizontal scroll`);
    await page.evaluate(() => window.scrollTo(0, 0)); await sleep(300);
    await page.screenshot({ path: `${OUT}pagebg-${name}-iphone.png` });
  }
  // Sub-pages and other sections get no clip; leaving a section releases its video.
  await go(page, '/progress');
  let s = await state(page);
  expect(!s.bg && s.count === 0 && !s.shell, 'Progress (not a section): no backdrop, no video');
  await go(page, '/train/log'); s = await state(page);
  expect(!s.bg, 'Train sub-page (/train/log): no backdrop');
  // Tab hidden -> paused; visible -> plays again.
  await go(page, '/fuel'); await waitPlaying(page);
  const paused = await page.evaluate(async () => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 300)); const a = document.querySelector('.page-bg video').paused;
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 600)); const b = document.querySelector('.page-bg video').paused; return { a, b };
  });
  expect(paused.a && !paused.b, 'hidden tab pauses the clip, visible resumes it');
  // Record: map on the start screen turns the backdrop off; it comes back when the map is hidden.
  await go(page, '/record?type=indoor-cycle'); await waitPlaying(page);
  const mapBtn = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((e) => /Show map/.test(e.textContent)); if (b) { b.click(); return true; } return false; });
  await sleep(800); s = await state(page);
  if (mapBtn) expect(!s.bg && s.count === 0, 'Record: showing the map removes the backdrop');
  else console.log('ok Record classic (indoor) start screen has no map button; map-off switch is only a safety net');
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((e) => /Hide map/.test(e.textContent)); b && b.click(); }); await sleep(800);
  s = await state(page); expect(s.bg === 'page-bg-record', 'Record: hiding the map brings the backdrop back');
  expect(new Set(reqs).size <= 10 && reqs.every((r) => /^bg-(home|social|record|train|fuel)\.(mp4|jpg)/.test(r)), `only section clips requested (${[...new Set(reqs)].join(', ')})`);
  expect(errs.length === 0, `no page errors (${errs.join(' | ')})`);
  await ctx.close();

  // Record while live: start a run, backdrop must be gone (live tracking / map UI).
  { const { ctx, page } = await onboard(iphone);
    await go(page, '/record?type=indoor-cycle'); await waitPlaying(page);
    const started = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((e) => /^\s*Start\b/.test(e.textContent)); if (b) { b.click(); return true; } return false; });
    await sleep(1500); const s2 = await state(page);
    expect(started && !s2.bg && s2.count === 0, 'Record while recording: no backdrop');
    await page.screenshot({ path: '/workspace/pagebg-work/record-live-check.png' });
    await ctx.close(); }
  // Android + light theme examples
  { const { ctx, page } = await onboard(android); await go(page, '/train'); await waitPlaying(page); await sleep(300); await page.screenshot({ path: OUT + 'pagebg-train-android.png' }); await ctx.close(); }
  { const { ctx, page } = await onboard(iphone, 'light'); await go(page, '/'); await waitPlaying(page); await sleep(300);
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'light', 'light theme active');
    await page.screenshot({ path: OUT + 'pagebg-home-iphone-light.png' }); await go(page, '/fuel'); await waitPlaying(page); await sleep(300); await page.screenshot({ path: OUT + 'pagebg-fuel-iphone-light.png' }); await ctx.close(); }
  { const { ctx, page } = await onboard(desk); await go(page, '/'); await waitPlaying(page); await sleep(300); await page.screenshot({ path: OUT + 'pagebg-home-desktop.png' }); await ctx.close(); }
  // Reduced motion: poster only
  { const { ctx, page } = await onboard(iphone, 'dark', true); await go(page, '/social'); const s3 = await state(page);
    expect(s3.bg === 'page-bg-social' && s3.count === 0, 'reduced motion: poster only, no <video>'); await ctx.close(); }
  // Load failure: video removed, poster stays
  { const { ctx, page } = await onboard(iphone); await page.setRequestInterception(true); page.on('request', (r) => (r.url().endsWith('.mp4') ? r.abort() : r.continue()));
    await go(page, '/train', 1200); const s4 = await state(page); expect(s4.bg === 'page-bg-train' && s4.count === 0, 'load failure: video removed, poster stays'); await ctx.close(); }
} finally { await browser.close(); }
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
