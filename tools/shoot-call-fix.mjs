// Previews for the Dec 2026 iPhone call fix (DEMO mode, SAMPLE people, Chrome fake camera): the "Tap to turn on sound
// and video" button (iOS refusing autoplay — e.g. Low Power Mode — is SIMULATED: remote <audio>/<video>.play() reject until a tap) and the
// ?calldebug=1 panel. Needs a demo-mode build served on :4180 (config.js without Supabase), e.g.
//   DIST=/tmp/hybrd-demo-dist PORT=4180 node tools/serve.mjs
// Output: /workspace/hybrd-previews/call-*.png
import puppeteer from 'puppeteer-core';
const BASE = process.env.BASE_URL || 'http://localhost:4180/hybrd/';
const OUT = '/workspace/hybrd-previews/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const errors = [];
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.emulateTimezone('America/New_York');
  page.on('pageerror', (e) => errors.push(e.message));
  await page.evaluateOnNewDocument(() => {
    const orig = HTMLMediaElement.prototype.play;
    // like iOS when it refuses: no autoplay either (the browser's own autoplay doesn't go through play())
    const blocked = (el) => window.__blockAudio && !window.__tapped && ((el.tagName === 'AUDIO') || el.dataset?.testid === 'call-remote-video');
    const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'autoplay');
    Object.defineProperty(HTMLMediaElement.prototype, 'autoplay', { get() { return desc.get.call(this); }, set(v) { if (!window.__blockAudio) desc.set.call(this, v); } });
    const sa = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (n, v) { if (window.__blockAudio && n === 'autoplay' && this instanceof HTMLMediaElement) return; return sa.call(this, n, v); };
    addEventListener('playing', (e) => { if (blocked(e.target)) e.target.pause(); }, true);
    window.__tapped = false;
    addEventListener('click', () => { window.__tapped = true; }, true);
    HTMLMediaElement.prototype.play = function () {
      if (window.__blockAudio && !window.__tapped && ((this.tagName === 'AUDIO' && !this.muted) || this.dataset.testid === 'call-remote-video')) return Promise.reject(new DOMException('The request is not allowed by the user agent (simulated iOS refusal)', 'NotAllowedError'));
      return orig.call(this);
    };
  });
  const clickText = async (t, sel = 'button, a') => { const ok = await page.evaluate((t, s) => { const el = [...document.querySelectorAll(s)].find((e) => e.textContent.trim().includes(t) && e.offsetParent !== null); if (el) { el.click(); return true; } return false; }, t, sel); if (!ok) throw new Error('no ' + t); await sleep(400); };
  const click = async (s) => { const ok = await page.evaluate((s) => { const el = document.querySelector(s); if (el) { el.click(); return true; } return false; }, s); if (!ok) throw new Error('no ' + s); await sleep(450); };
  const setVal = async (sel, v) => { await page.evaluate((s, v) => { const i = document.querySelector(s); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }, sel, v); await sleep(250); };
  const go = async (path, wait = 1200) => { await page.evaluate((p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }, '/hybrd' + path); await sleep(wait); };
  const hideToasts = () => page.evaluate(() => { const st = document.createElement('style'); st.textContent = '.toast{display:none!important}'; document.head.appendChild(st); });
  await page.goto(BASE + '?calldebug=1', { waitUntil: 'networkidle0' });
  await sleep(800);
  await page.screenshot({ path: '/tmp/cf-step0.png' });
  await page.evaluate(() => ['agree-terms', 'consent-location', 'consent-health'].forEach((t) => { const el = document.querySelector(`[data-testid="${t}"]`); if (el && !el.checked) el.click(); }));
  await clickText('Get started');
  await page.type('input[autocomplete="given-name"]', 'José Cruz');
  await clickText('Continue'); await clickText('Continue'); await clickText('Continue');
  await clickText('HYROX'); await clickText('Running'); await clickText('Continue');
  await clickText('Explore with sample data first'); await sleep(1500);
  await go('/messages'); await click('[data-testid="enter-demo"]'); await sleep(1200);
  await setVal('[data-testid="setup-dob"]', '1994-06-12'); await setVal('[data-testid="setup-handle"]', 'jose.cruz');
  await clickText('I agree to the community rules'); await click('[data-testid="setup-save"]'); await sleep(1600);
  await go('/messages/chat?c=c-maya', 1400);
  await page.evaluate(() => { window.__blockAudio = true; window.__tapped = false; });
  await click('[data-testid="dm-call-video"]');
  await sleep(600); if (await page.$('[data-testid="call-explain"]')) await click('[data-testid="call-explain-go"]');
  await page.evaluate(() => { window.__tapped = false; });
  await page.waitForSelector('[data-testid="call-screen"][data-phase="active"]', { timeout: 10000 });
  await page.waitForSelector('[data-testid="call-resume"]', { timeout: 8000 });
  await hideToasts(); await sleep(1800);
  await page.screenshot({ path: OUT + 'call-tap-to-resume-debug.png' });
  // hide the debug panel (without a click: any tap un-blocks playback) for a clean view of the button
  await page.evaluate(() => { const d = document.querySelector('.call-debug'); if (d) d.style.display = 'none'; }); await sleep(300);
  await page.screenshot({ path: OUT + 'call-tap-to-resume.png' });
  await page.evaluate(() => { const d = document.querySelector('.call-debug'); if (d) d.style.display = ''; });
  // tap it → audio plays, button goes away
  await page.evaluate(() => document.querySelector('[data-testid="call-resume"]').click());
  await sleep(1500);
  const gone = !(await page.$('[data-testid="call-resume"]'));
  const audioPlaying = await page.evaluate(() => [...document.querySelectorAll('[data-testid="call-remote-video"]')].every((a) => !a.paused));
  console.log(gone && audioPlaying ? 'ok tap resumes playback and hides the button' : `FAIL tap: gone=${gone} audioPlaying=${audioPlaying}`);
  if (!gone || !audioPlaying) errors.push('tap did not resume');
  await sleep(2500);
  await page.screenshot({ path: OUT + 'call-debug-panel.png' });
} catch (e) { errors.push(String(e)); try { const pages = await browser.pages(); await pages[pages.length - 1].screenshot({ path: '/tmp/cf-fail.png' }); } catch { /* ignore */ } }
finally { await browser.close(); }
console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'previews saved');
process.exit(errors.length ? 1 : 0);
