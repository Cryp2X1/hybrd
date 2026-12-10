// Headless checks + previews for Build 2026.12.10-voiceguide (HB-20): spoken meditation guidance, Female / Male voice for every voice.
//   rm -rf /tmp/hybrd-demo-dist && cp -r dist /tmp/hybrd-demo-dist && sed -i "s#supabaseUrl: '[^']*'#supabaseUrl: ''#; s#supabaseAnonKey: '[^']*'#supabaseAnonKey: ''#; s#betaGateEnabled: true#betaGateEnabled: false#" /tmp/hybrd-demo-dist/config.js
//   DIST=/tmp/hybrd-demo-dist PORT=4183 node tools/serve.mjs &   then   PORT=4183 node tools/shoot-voiceguide.mjs
// speechSynthesis + SpeechSynthesisUtterance are replaced by a recorder with a per-device voice list (loaded late, like Chrome):
// every utterance records its text, voice name, pitch, rate and time. Speech "plays" 8x faster than real so a session is quick.
import puppeteer from 'puppeteer-core';
const PORT = process.env.PORT || '4183';
const BASE = 'http://localhost:' + PORT + '/hybrd/';
const OUT = (process.env.OUT || '/workspace/hybrd-previews/').replace(/\/?$/, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const expect = (c, m) => { if (!c) { fails++; console.error('FAIL', m); } else console.log('ok', m); };
const iphone = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const android = { width: 412, height: 915, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true };
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const errs = [];
const V = (name, lang = 'en-US', localService = true) => ({ name, lang, localService, voiceURI: name, default: false });
const IPHONE = [V('Aaron'), V('Arthur', 'en-GB'), V('Daniel', 'en-GB'), V('Fred'), V('Karen', 'en-AU'), V('Moira', 'en-IE'), V('Nicky'), V('Samantha'), V('Tessa', 'en-ZA'), V('Albert'), V('Zarvox'), V('Thomas', 'fr-FR'), V('Ava (Premium)'), V('Evan (Enhanced)')];
const ANDROID = [V('Google US English', 'en-US', false), V('Google UK English Female', 'en-GB', false), V('Google UK English Male', 'en-GB', false), V('Google español', 'es-ES', false)];
const ONLY_FEMALE = [V('Samantha'), V('Karen', 'en-AU'), V('Zira')];
const WORDS = { ten: 10, nine: 9, eight: 8, seven: 7, six: 6, five: 5, four: 4, three: 3, two: 2, one: 1 };

async function openPage(viewport, theme, voices, ua, behave = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  if (ua) await page.setUserAgent(ua);
  await page.setViewport(viewport);
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.evaluateOnNewDocument((t, vs, behave) => {
    window.__vs = vs; window.__behave = behave;
    if (t) localStorage.setItem('hybrd:theme', t);
    window.__said = []; window.__cancels = 0; window.__t0 = Date.now();
    class Utt { constructor(text) { this.text = text; this.rate = 1; this.pitch = 1; this.volume = 1; this._v = null; this.lang = ''; this.onstart = null; this.onend = null; this.onerror = null; }
      get voice() { return this._v; } set voice(v) { if (v && !window.__vs.includes(v)) throw new TypeError('not a SpeechSynthesisVoice from getVoices()'); this._v = v; } }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Utt, configurable: true });
    const listeners = []; let loaded = vs.length === 0 ? true : false; let cur = null, timer = 0; const queue = [];
    const playNext = () => {
      if (cur || !queue.length) return; cur = queue.shift();
      const u = cur; const ms = Math.max(15, (u.text.length / (15 * (u.rate || 1))) * 1000 / 8);
      const beh = (u.voice && window.__behave[u.voice.name]) || 'ok';
      if (u.text.trim() && beh === 'silent') { cur = null; playNext(); return; } // accepted, never starts
      if (u.text.trim() && beh === 'error') { timer = setTimeout(() => { cur = null; try { u.onerror && u.onerror({ error: 'synthesis-failed' }); } catch {} playNext(); }, 5); return; }
      if (u.text.trim()) setTimeout(() => { if (cur === u) { try { u.onstart && u.onstart({}); } catch {} } }, 3);
      timer = setTimeout(() => { cur = null; try { u.onend && u.onend({}); } catch {} playNext(); }, (u.text.trim() ? ms : 5));
    };
    const stub = {
      get speaking() { return !!cur; }, get pending() { return queue.length > 0; }, paused: false,
      speak(u) {
        if (u.text.trim()) window.__said.push({ text: u.text, voice: u.voice ? u.voice.name : null, pitch: u.pitch, rate: u.rate, lang: u.lang, vol: u.volume, at: Date.now(), shown: (document.querySelector('.session .big-num') || {}).textContent || '' });
        queue.push(u); playNext();
      },
      cancel() { window.__cancels++; clearTimeout(timer); const u = cur; cur = null; queue.length = 0; if (u) { try { u.onerror && u.onerror({ error: 'canceled' }); } catch {} } },
      pause() {}, resume() {},
      getVoices() { return loaded ? vs : []; },
      addEventListener(t, f) { if (t === 'voiceschanged') listeners.push(f); }, removeEventListener(t, f) { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); },
    };
    Object.defineProperty(window, 'speechSynthesis', { value: stub, configurable: true });
    if (!loaded) setTimeout(() => { loaded = true; listeners.slice().forEach((f) => f({ type: 'voiceschanged' })); }, 400); // Chrome loads voices late
    window.__skew = 0; const rn = Date.now.bind(Date); Date.now = () => rn() + window.__skew;
    const cbs = new Map(); let id = 0;
    const mk = (lat, lng, acc) => ({ coords: { latitude: lat, longitude: lng, accuracy: acc ?? 5, altitude: null, altitudeAccuracy: null, speed: null, heading: null }, timestamp: Date.now() });
    const geo = { watchPosition(ok) { id++; cbs.set(id, ok); setTimeout(() => ok(mk(window.__lat || 40.7, -74)), 10); return id; }, clearWatch(i) { cbs.delete(i); }, getCurrentPosition(ok) { setTimeout(() => ok(mk(window.__lat || 40.7, -74)), 10); } };
    Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true });
    window.__emit = (lat, lng, acc) => { window.__lat = lat; const p = mk(lat, lng, acc); cbs.forEach((cb) => cb(p)); };
    window.__route = async (steps, stepM, dtMs) => { let lat = window.__lat || 40.7; for (let i = 0; i < steps; i++) { window.__skew += dtMs; lat += stepM / 111195; window.__emit(lat, -74, 5); await new Promise((r) => setTimeout(r, 3)); } };
  }, theme || null, voices, behave);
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
  saidLen: () => page.evaluate(() => window.__said.length),
  cancels: () => page.evaluate(() => window.__cancels),
  scrollTo: async (sel, off = 80) => { await page.evaluate((s) => document.querySelector(s)?.scrollIntoView({ block: 'start' }), sel); await page.evaluate((o) => window.scrollBy(0, -o), off); },
  shot: async (n, clip) => {
    await sleep(450);
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(ov <= 1, prefix + n + ': no sideways overflow (' + ov + ')');
    await page.screenshot({ path: OUT + 'voiceguide-' + prefix + n + '.png' }); console.log('shot', 'voiceguide-' + prefix + n + '.png');
  },
});
const nums = (said) => said.map((x) => WORDS[x.text]).filter((x) => x != null);
const MALE_IOS = /^(Daniel|Aaron|Evan|Arthur)/;

// ===================================================== iPhone, dark: the main flow
{
  const page = await openPage(iphone, 'dark', IPHONE);
  const h = helpers(page, '');
  await sleep(600); // voices have loaded

  // ---- session setup: guidance ON by default, Female selected, picker visible
  await h.go('/train/meditate/first-breath', 1200);
  const on0 = await page.evaluate(() => document.querySelector('[data-testid="meditate-voice"]')?.checked);
  expect(on0 === true, 'Voice guidance is ON by default on the session screen');
  expect(!!(await h.tid('med-voice-picker')), 'Female / Male picker is on the session screen');
  expect(await page.evaluate(() => document.querySelector('[data-testid="med-voice-picker-female"]')?.getAttribute('aria-checked')) === 'true', 'Female is the default');
  expect(/Samantha|Ava/.test(await h.text('med-voice-picker-now')), 'shows the voice that will speak: ' + (await h.text('med-voice-picker-now')));
  await h.scrollTo('[data-testid="meditate-voice"]', 200);
  await h.shot('session-setup');

  // ---- begin: bell, then (after ~3 s) the first cue read aloud in Samantha/Ava, calm pace, sentence by sentence
  await h.said();
  const t0 = Date.now();
  await h.click('meditate-start', 100);
  await sleep(2500);
  expect((await h.saidLen()) === 0, 'nothing spoken while the opening bell rings (2.5 s in)');
  await sleep(3500);
  let said = await h.said();
  console.log('  first utterances:', said.map((x) => x.text + ' [' + x.voice + ' r' + x.rate + ' p' + x.pitch + ' @' + (x.at - t0) + ']').join(' | '));
  expect(said.length >= 2, 'first cue spoken as separate sentences (' + said.length + ' chunks)');
  expect(said[0].at - t0 >= 2800, 'first word waits for the bell (' + (said[0].at - t0) + ' ms)');
  expect(said[0].text === 'Sit comfortably, upright but not stiff.' && said[1].text === 'Let your hands rest wherever they’re comfortable.', 'the on-screen cue is what is read: ' + said.map((x) => x.text).join(' / '));
  expect(said.every((x) => /^(Samantha|Ava)/.test(x.voice || '')), 'female voice used (' + [...new Set(said.map((x) => x.voice))] + ')');
  expect(said.every((x) => x.rate < 1 && x.rate >= 0.8), 'calm pace: rate ' + said[0].rate);
  expect(said[1].at - said[0].at >= 400, 'natural pause between sentences (' + (said[1].at - said[0].at) + ' ms)');
  expect((await page.evaluate(() => document.querySelector('[data-testid="meditate-cue"]')?.textContent)).startsWith('Sit comfortably'), 'cue text on screen matches');
  expect(/Voice on/.test(await h.text('meditate-player-voice')) && /Bells on/.test(await h.text('meditate-player-bell')), 'player chips are labelled "Voice on" / "Bells on"');
  await h.shot('session-player');

  // ---- cue 2 (at 10 s) queued behind cue 1: never cut off
  await sleep(7000);
  said = await h.said();
  console.log('  later:', said.map((x) => x.text).join(' | '));
  expect(said.some((x) => /^Close your eyes/.test(x.text)), 'the 10 s cue ("Close your eyes, or keep them open…") is read too');

  // ---- pause: speech stops; picker appears; switch to Male while paused (preview in the new voice)
  const c0 = await h.cancels();
  await h.click('meditate-pause', 300);
  await sleep(150); expect(!(await page.evaluate(() => speechSynthesis.speaking)), 'Pause stops speech (engine idle; cancel is only sent when something is speaking)');
  const n0 = await h.saidLen(); await sleep(2500);
  expect((await h.saidLen()) === n0, 'silent while paused');
  expect(!!(await h.tid('med-paused-voice')), 'voice picker shown while paused');
  await h.said();
  await h.click('med-paused-voice-male', 600);
  said = await h.said();
  console.log('  male preview:', said.map((x) => x.text + ' [' + x.voice + ']').join(' | '));
  expect(said.length >= 1 && said.every((x) => MALE_IOS.test(x.voice || '')), 'switching to Male previews a male voice: ' + said.map((x) => x.voice));
  expect(/^Hi, I’m (Daniel|Aaron|Evan|Arthur)/.test(said[0]?.text || ''), 'preview introduces the voice: ' + said[0]?.text);
  await h.shot('session-paused');
  await h.said();
  await h.click('meditate-resume', 300);
  await sleep(1500);
  said = await h.said();
  expect(said.length >= 1 && said.every((x) => MALE_IOS.test(x.voice || '')), 'resume replays the recent cue in the male voice');

  // ---- toggle voice off in the player: silent, label flips, remembered
  await h.click('meditate-player-voice', 300); await h.said();
  expect(/Voice off/.test(await h.text('meditate-player-voice')), 'chip says "Voice off"');
  await sleep(14000);
  expect((await h.saidLen()) === 0, 'Voice off: later cues stay silent (on-screen only)');
  await h.shot('session-voice-off');
  // ---- turn on again, then End session stops speech
  await h.click('meditate-player-voice', 300);
  await sleep(300);
  await h.click('meditate-pause', 300);
  const c1 = await h.cancels();
  await h.click('meditate-end', 600);
  await sleep(150); expect(!(await page.evaluate(() => speechSynthesis.speaking)), 'End session stops speech');
  await sleep(1500);
  const afterEnd = await h.saidLen();
  await sleep(2500);
  expect((await h.saidLen()) === afterEnd, 'nothing spoken after End session');

  // ---- Settings
  await h.go('/settings/notifications', 1000);
  expect(!!(await h.tid('set-voice-picker')) && !!(await h.tid('set-med-voice')), 'Settings › Sounds & voice cues: Voice card + Meditation guidance toggle');
  expect(await page.evaluate(() => document.querySelector('[data-testid="set-voice-picker-male"]')?.getAttribute('aria-checked')) === 'true', 'Settings shows Male selected (one shared setting)');
  expect(await page.evaluate(() => document.querySelector('[data-testid="set-med-voice"]')?.getAttribute('aria-pressed')) === 'true', 'Settings: Meditation voice guidance reads On');
  const names = await page.evaluate(() => [...document.querySelectorAll('[data-testid="set-voice-picker-name"]')].map((e) => e.textContent));
  console.log('  named male voices:', names);
  expect(names.length >= 2 && names.every((n) => /^(Daniel|Aaron|Evan|Arthur)/.test(n)), 'named voices offered are male');
  await h.scrollTo('#voice-choice');
  await h.shot('settings-voice');
  // pick a named voice, preview
  await h.said();
  await page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="set-voice-picker-name"]')].find((e) => /^Aaron/.test(e.textContent)); b?.click(); }); await sleep(500);
  said = await h.said();
  expect(said.length >= 1 && said.every((x) => x.voice === 'Aaron'), 'picking "Aaron" speaks as Aaron: ' + said.map((x) => x.voice));
  await h.click('set-voice-picker-preview', 500);
  expect((await h.said()).every((x) => x.voice === 'Aaron'), 'Preview uses the chosen voice');
  await page.reload({ waitUntil: 'networkidle0' }); await sleep(900);
  await h.go('/settings/notifications', 900);
  expect(await page.evaluate(() => document.querySelector('[data-testid="set-voice-picker-male"]')?.getAttribute('aria-checked')) === 'true', 'Male choice is saved and survives a reload');
  expect(/Aaron/.test(await h.text('set-voice-picker-now')), 'named voice survives a reload: ' + (await h.text('set-voice-picker-now')));

  // ---- the SAME voice counts down a timer (Aaron)
  const setCd = (sec) => page.evaluate((sec) => { const k = 'hybrd:t:cfg'; const c = JSON.parse(localStorage.getItem(k) || '{}'); localStorage.setItem(k, JSON.stringify({ ...c, cdMin: 0, cdSec: sec })); localStorage.removeItem('hybrd:t:countdown'); }, sec);
  await h.go('/train'); await setCd(12);
  await h.go('/timers?t=countdown');
  expect(!!(await h.tid('timer-voice-gender')) && /Male/.test(await h.text('timer-voice-gender')), 'timer screen shows "Voice: Male" chip');
  await h.shot('timers');
  await h.said();
  await h.clickText('Start', 100);
  await sleep(19000);
  said = await h.said();
  const counted = said.filter((x) => WORDS[x.text]);
  console.log('  timer words:', said.map((x) => x.text + '[' + x.voice + ']').join(' '));
  expect(counted.length >= 10 && nums(said).slice(-10).join() === '10,9,8,7,6,5,4,3,2,1', 'countdown 10…1 still exact');
  expect(said.every((x) => x.voice === 'Aaron'), 'the 10-second countdown speaks in the chosen voice (Aaron)');
  await h.clickText('Hold to reset', 100);
  // gender chip flips and previews
  await page.evaluate(() => localStorage.removeItem('hybrd:t:countdown'));
  await h.go('/train'); await h.go('/timers?t=countdown');
  await h.said();
  await h.click('timer-voice-gender', 500);
  said = await h.said();
  expect(/Female/.test(await h.text('timer-voice-gender')) && said.length >= 1 && /^(Samantha|Ava)/.test(said[0].voice || ''), 'timer chip flips to Female and previews it: ' + said.map((x) => x.voice));

  // ---- distance announcements use it too (Female now; switch to male in the Record More sheet)
  await page.evaluate(() => localStorage.removeItem('hybrd:rec'));
  await page.reload({ waitUntil: 'networkidle0' }); await sleep(800);
  await h.go('/record?type=run', 1500);
  await page.evaluate(() => document.querySelector('[aria-label^="More options"]')?.click()); await sleep(700);
  expect(!!(await h.tid('rm-voice-picker')), 'Record › More has the voice picker');
  await h.shot('record-more');
  await h.click('rm-voice-picker-male', 500);
  await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelector('.sheet-x, [aria-label="Close"]')?.click()); await sleep(400);
  await h.said();
  await h.click('record-start', 1200);
  await page.evaluate(() => window.__route(300, 7, 2000)); await sleep(800);
  said = await h.said();
  const miles = said.filter((x) => /mile/.test(x.text));
  console.log('  distance:', miles.map((x) => x.text + '[' + x.voice + ']').join(' | '));
  expect(miles.length >= 1 && miles.every((x) => MALE_IOS.test(x.voice || '') || x.voice === 'Aaron'), 'mile announcements use the chosen male voice');
  await page.evaluate(() => localStorage.removeItem('hybrd:rec'));

  // ---- lesson Listen
  await page.reload({ waitUntil: 'networkidle0' }); await sleep(800);
  await h.go('/train/meditate/learn/what-is', 1000);
  expect(!!(await h.tid('lesson-listen')), 'lesson has a Listen button');
  await h.said();
  await h.click('lesson-listen', 3500);
  said = await h.said();
  expect(said.length >= 2 && MALE_IOS.test(said[0].voice || '') && said.every((x) => x.rate <= 0.95), 'Listen reads the lesson in the chosen voice, slower: ' + said.slice(0, 3).map((x) => x.text + '[' + x.voice + ' r' + x.rate + ']'));
  await h.shot('lesson-listen');
  const c2 = await h.cancels();
  await h.go('/train', 600);
  expect((await h.cancels()) > c2, 'leaving the lesson stops the audio');
  await page.browserContext().close();
}

// ===================================================== Mac Chrome: on-device voices first, diagnostics, silent-voice fallback
const MAC = [V('Alex'), V('Daniel', 'en-GB'), V('Fred'), V('Karen', 'en-AU'), V('Rishi', 'en-IN'), V('Samantha'), V('Albert'), V('Zarvox'), V('Thomas', 'fr-FR'), V('Google US English', 'en-US', false), V('Google UK English Female', 'en-GB', false), V('Google UK English Male', 'en-GB', false)];
{
  const page = await openPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'dark', MAC, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36', { Alex: 'silent' });
  const h = helpers(page, 'mac-');
  await h.go('/settings/notifications', 1200);
  expect(/Samantha/.test(await h.text('set-voice-picker-now')), 'Mac: Female → Samantha (on-device), not the online Google voice');
  expect(/Using: Samantha \(en-US, on this device\) · 12 voices \(\d+ English\)/.test(await h.text('set-voice-picker-diag')), 'diagnostics line: ' + (await h.text('set-voice-picker-diag')));
  await h.said(); await h.click('set-voice-picker-male', 300);
  await sleep(2600); // Alex is silent on this fake Mac → watchdog (1.5 s) → next male voice
  let said = await h.said();
  console.log('  mac male attempts:', said.map((x) => x.voice + '/' + x.lang).join(' | '));
  expect(said.length >= 2 && said[0].voice === 'Alex' && said[1].voice === 'Daniel' && said[1].lang === 'en-GB', 'silent Alex → falls back to Daniel with lang en-GB');
  expect(said.every((x) => x.voice !== 'Samantha' && !/Google/.test(x.voice || '')), 'never the female or an online voice for Male');
  const res = await h.text('set-voice-picker-result');
  expect(/Couldn’t play Alex/.test(res) && /Daniel/.test(res), 'result line says what happened: ' + res);
  expect(!!(await h.tid('set-voice-picker-reset')), 'Reset voice checks link appears');
  await h.scrollTo('#voice-choice');
  await h.shot('settings-voice-fallback');
  await h.said(); await h.click('set-voice-picker-preview', 700);
  said = await h.said();
  expect(said.length === 1 && said[0].voice === 'Daniel', 'next Preview goes straight to Daniel (Alex is skipped now)');
  await h.click('set-voice-picker-female', 700);
  said = await h.said();
  expect(said.length >= 1 && said[0].voice === 'Samantha' && said[0].lang === 'en-US', 'Female → Samantha again');
  await page.browserContext().close();
}

// ===================================================== Android, dark: Google voices that load late
{
  const page = await openPage(android, 'dark', ANDROID, 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36');
  const h = helpers(page, 'android-');
  await h.go('/settings/notifications', 1200);
  expect(/Google US English/.test(await h.text('set-voice-picker-now')), 'Android Female → Google US English (voices arrived late: ' + (await h.text('set-voice-picker-now')) + ')');
  await h.click('set-voice-picker-male', 500);
  expect(/Google UK English Male/.test(await h.text('set-voice-picker-now')), 'Android Male → Google UK English Male');
  expect(!(await h.tid('set-voice-picker-note')), 'no warning when both genders exist');
  expect(/Text-to-speech/.test(await page.evaluate(() => document.body.innerText)), 'Android help line shown');
  await h.scrollTo('#voice-choice');
  await h.shot('settings-voice');
  await page.browserContext().close();
}

// ===================================================== a phone with only a female voice: honest fallback, light theme
{
  const page = await openPage(iphone, 'light', ONLY_FEMALE);
  const h = helpers(page, 'nomale-');
  await h.go('/settings/notifications', 1000);
  await h.said();
  await h.click('set-voice-picker-male', 600);
  const said = await h.said();
  expect(!!(await h.tid('set-voice-picker-note')) && /No male voice/.test(await h.text('set-voice-picker-note')), 'no male voice on this device → says so: ' + (await h.text('set-voice-picker-note')));
  expect(said.length >= 1 && said[0].pitch < 1, 'last-resort lower pitch applied (' + (said[0] && said[0].pitch) + ')');
  await h.scrollTo('#voice-choice');
  await h.shot('settings-voice');
  await h.go('/train/meditate/box-reset', 900);
  await h.said(); await h.click('meditate-start', 100); await sleep(9000);
  const s2 = await h.said();
  expect(s2.length >= 1 && s2.every((x) => x.pitch < 1), 'meditation guidance uses the same fallback (' + s2.length + ' chunks)');
  await h.click('meditate-pause', 300); await h.click('meditate-end', 500);
  await page.browserContext().close();
}

// ===================================================== a browser with no voices at all: never crashes
{
  const page = await openPage(iphone, 'dark', []);
  const h = helpers(page, 'none-');
  await h.go('/settings/notifications', 900);
  expect(!!(await h.tid('set-voice-picker-note')) && /No English voices/.test(await h.text('set-voice-picker-note')), 'empty voice list → explains, no crash');
  await h.click('set-voice-picker-male', 400); await h.click('set-voice-picker-preview', 400);
  const said = await h.said();
  expect(said.length >= 1 && said[0].voice === null && said[0].lang === 'en-US', 'still speaks with the browser default voice');
  await h.go('/train/meditate/first-breath', 900); await h.click('meditate-start', 100); await sleep(5000);
  expect((await h.saidLen()) >= 1, 'meditation guidance works with the default voice');
  await h.click('meditate-pause', 300); await h.click('meditate-end', 500);
  await page.browserContext().close();
}

expect(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
console.log(fails ? '\n' + fails + ' FAILED' : '\nall checks passed');
process.exit(fails ? 1 : 0);
