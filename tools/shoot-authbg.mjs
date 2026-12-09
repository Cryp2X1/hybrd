// Checks + preview screenshots for the looping sign-in background (Build 2026.12.09-authbg).
//   PORT=4199 node tools/serve.mjs &   then   PORT=4199 OUT=/workspace/hybrd-previews/ node tools/shoot-authbg.mjs
import puppeteer from 'puppeteer-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
const PORT = process.env.PORT || '4199';
const BASE = `http://localhost:${PORT}/hybrd/`;
const OUT = (process.env.OUT || '/workspace/hybrd-previews/').replace(/\/?$/, '/');
const CODE = process.env.CODE || 'HYBRD-BETA-26';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const expect = (c, m) => { if (!c) { fails++; console.error('FAIL', m); } else console.log('ok', m); };

const iphone = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const android = { width: 412, height: 915, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const desk = { width: 1440, height: 900, deviceScaleFactor: 1 };

async function open(browser, vp, { path = 'sign-in', theme = 'dark', reduced = false, abortVideo = false } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport(vp);
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }, { name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }]);
  if (abortVideo) { await page.setRequestInterception(true); page.on('request', (r) => (r.url().endsWith('.mp4') ? r.abort() : r.continue())); }
  await page.goto(`${BASE}?invite=${CODE}`, { waitUntil: 'networkidle0' });
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid="auth-gate"]', { timeout: 15000 });
  return { ctx, page };
}
const state = (page) => page.evaluate(() => {
  const v = document.querySelector('.auth-bg-video');
  const bg = document.querySelector('.auth-bg');
  return v ? { has: true, paused: v.paused, t: v.currentTime, muted: v.muted, attrMuted: v.hasAttribute('muted'), attrPlaysinline: v.hasAttribute('playsinline'), loop: v.loop, autoplay: v.autoplay, preload: v.getAttribute('preload'), poster: v.getAttribute('poster'), op: getComputedStyle(v).opacity, fit: getComputedStyle(v).objectFit, w: v.videoWidth, h: v.videoHeight, playing: bg.classList.contains('is-playing'), ae: v.error && v.error.code } : { has: false, bg: !!bg };
});

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });
try {
  for (const [name, vp] of [['iphone', iphone], ['android', android], ['desktop', desk]]) {
    const { ctx, page } = await open(browser, vp);
    await page.waitForFunction(() => document.querySelector('.auth-bg-video')?.currentTime > 1.2, { timeout: 15000 });
    const s = await state(page);
    expect(s.has && !s.paused && s.t > 1, `${name}: clip is playing (t=${s.t?.toFixed(2)})`);
    expect(s.muted && s.attrMuted && s.attrPlaysinline && s.loop && s.autoplay && s.preload === 'metadata', `${name}: muted + playsinline attributes in the DOM, loop, autoplay, preload=metadata`);
    expect(/auth-bg-poster\.jpg$/.test(s.poster || '') && s.fit === 'cover' && s.op === '1', `${name}: poster set, object-fit cover, visible (${s.op})`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name}: no horizontal scroll`);
    // The clip must sit behind the form and never take taps.
    expect(await page.evaluate(() => { const b = document.querySelector('.auth-bg'); const c = document.querySelector('.auth-gate-card'); return getComputedStyle(b).pointerEvents === 'none' && +getComputedStyle(c).zIndex >= 1; }), `${name}: backdrop ignores taps, card above it`);
    await sleep(400);
    await page.screenshot({ path: `${OUT}authbg-signin-${name}.png` });
    await ctx.close();
  }
  // Other screens + light theme
  for (const [path, file, theme] of [['sign-up', 'authbg-signup-iphone.png', 'dark'], ['forgot', 'authbg-forgot-iphone.png', 'dark'], ['sign-in', 'authbg-signin-iphone-light.png', 'light']]) {
    const { ctx, page } = await open(browser, iphone, { path, theme });
    await page.waitForFunction(() => document.querySelector('.auth-bg-video')?.currentTime > 1, { timeout: 15000 });
    await page.screenshot({ path: OUT + file });
    expect(!!(await page.$('.auth-bg-video')), `${path} (${theme}) has the background clip`);
    await ctx.close();
  }
  // Reduced motion: poster only, no video element, nothing fetched
  { const { ctx, page } = await open(browser, iphone, { reduced: true });
    const s = await state(page);
    expect(!s.has && s.bg, 'reduced motion: no <video>, poster backdrop only');
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.auth-bg')).backgroundImage.includes('auth-bg-poster.jpg')), 'reduced motion: poster is the backdrop');
    await page.screenshot({ path: OUT + 'authbg-signin-iphone-reduced-motion.png' }); await ctx.close(); }
  // Clip fails to load: video is hidden, poster stays, form still usable
  { const { ctx, page } = await open(browser, iphone, { abortVideo: true });
    await sleep(800);
    const s = await state(page);
    expect(!s.has, 'load failure: <video> removed, poster stays');
    expect(!!(await page.$('[data-testid="auth-submit"]')), 'load failure: form still there');
    await ctx.close(); }
  // Save-Data: poster only
  { const ctx = await browser.createBrowserContext(); const page = await ctx.newPage(); await page.setViewport(iphone);
    await page.evaluateOnNewDocument(() => { Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true }); });
    await page.goto(`${BASE}?invite=${CODE}`, { waitUntil: 'networkidle0' }); await page.goto(`${BASE}sign-in`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid="auth-gate"]');
    expect(!(await state(page)).has, 'Save-Data: no <video>, poster only'); await ctx.close(); }
  // Loop: jump near the end, confirm it wraps instead of stopping
  { const { ctx, page } = await open(browser, phoneVp()); await page.waitForFunction(() => document.querySelector('.auth-bg-video')?.currentTime > 0.5);
    const wrapped = await page.evaluate(async () => { const v = document.querySelector('.auth-bg-video'); v.currentTime = v.duration - 0.4; await new Promise((r) => setTimeout(r, 1400)); return { t: v.currentTime, paused: v.paused, ended: v.ended, d: v.duration }; });
    expect(!wrapped.paused && !wrapped.ended && wrapped.t < wrapped.d - 0.5, `loop wraps (t=${wrapped.t.toFixed(2)} of ${wrapped.d.toFixed(2)})`); await ctx.close(); }
  // Short screen recording of the phone view (frames -> GIF/MP4 via ffmpeg)
  { const { ctx, page } = await open(browser, iphone); await page.waitForFunction(() => document.querySelector('.auth-bg-video')?.currentTime > 0.3);
    const dir = '/workspace/auth-bg-work/frames'; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    for (let i = 0; i < 40; i++) { await page.screenshot({ path: `${dir}/f${String(i).padStart(3, '0')}.jpg`, type: 'jpeg', quality: 80 }); await sleep(120); }
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-framerate', '6', '-i', dir + '/f%03d.jpg', '-vf', 'scale=390:-2:flags=lanczos', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', OUT + 'authbg-signin-iphone-recording.mp4']);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-framerate', '6', '-i', dir + '/f%03d.jpg', '-vf', 'scale=260:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse', OUT + 'authbg-signin-iphone-recording.gif']);
    await ctx.close(); }
} finally { await browser.close(); }
function phoneVp() { return iphone; }
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
