// Browser checks + preview screenshots for the HYBRD Staff console (/hybrd/admin/) in DEMO mode, plus the user-facing
// side: verified badges, Help › Get support, the misconduct claim form, and what a warned / suspended / terminated
// person sees (decisions made in the console on "You (this device)" are mirrored into the app's safety demo).
// Needs a PREVIEW build (VITE_ADMIN_DEMO=1 npm run build — production builds have no demo) and a LOCAL-MODE copy of dist (no Supabase keys, beta gate off) served on PORT, e.g.
//   cp -r dist /tmp/dist-admin && (blank supabaseUrl/supabaseAnonKey, betaGateEnabled: false in /tmp/dist-admin/config.js)
//   DIST=/tmp/dist-admin PORT=4181 node tools/serve.mjs &   PORT=4181 OUT=/workspace/hybrd-previews/ node tools/shoot-admin.mjs
import puppeteer from 'puppeteer-core';
const PORT = process.env.PORT || '4181';
const BASE = 'http://localhost:' + PORT + '/hybrd/';
const OUT = (process.env.OUT || '/workspace/hybrd-previews/').replace(/\/?$/, '/');
const errors = [];
let lastPage = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(browser, kind) {
  const phone = kind === 'mobile';
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  lastPage = page;
  await page.emulateTimezone('America/New_York');
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  await page.setViewport(phone ? { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { width: 1440, height: 900, deviceScaleFactor: 1 });
  if (phone) await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1');
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push('[' + kind + '] console.error: ' + m.text() + ' @ ' + page.url()); });
  page.on('pageerror', (e) => errors.push('[' + kind + '] pageerror: ' + e.message));
  const check = (cond, msg) => { if (!cond) { errors.push('[' + kind + '] ' + msg); console.error('FAIL', kind, msg); } else console.log('ok', kind, msg); };
  const shot = async (name, full = false) => {
    await sleep(600);
    await page.evaluate(() => { let st = document.getElementById('shot-css'); if (!st) { st = document.createElement('style'); st.id = 'shot-css'; document.head.appendChild(st); } st.textContent = '.toast{display:none!important}'; });
    const ov = await page.evaluate(() => { const W = document.documentElement.clientWidth; if (document.documentElement.scrollWidth <= W + 1) return ''; return [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > W + 1).slice(0, 3).map((e) => e.className || e.tagName).join(', '); });
    check(!ov, name + ': no horizontal overflow ' + ov);
    await page.screenshot({ path: OUT + name + '-' + kind + '.png', fullPage: full });
    console.log('shot', name + '-' + kind);
  };
  const has = (sel) => page.$(sel).then(Boolean);
  const wait = (sel, timeout = 8000) => page.waitForSelector(sel, { timeout });
  const click = async (sel) => { const ok = await page.evaluate((s) => { const el = [...document.querySelectorAll(s)].find((e) => e.offsetParent !== null || e.getClientRects().length); if (el) { el.click(); return true; } return false; }, sel); if (!ok) throw new Error('no ' + sel); await sleep(450); };
  const clickText = async (txt, sel = 'button, a') => {
    const ok = await page.evaluate((t, s) => { const el = [...document.querySelectorAll(s)].find((e) => e.textContent.trim().includes(t) && e.offsetParent !== null); if (el) { el.click(); return true; } return false; }, txt, sel);
    if (!ok) throw new Error('no element with text ' + txt); await sleep(450);
  };
  const setVal = async (sel, v) => {
    const ok = await page.evaluate((s, v) => {
      const i = document.querySelector(s); if (!i) return false;
      const proto = i.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : i.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return true;
    }, sel, v);
    if (!ok) throw new Error('no ' + sel); await sleep(250);
  };
  const text = () => page.evaluate(() => document.body.innerText);
  const admin = async (path = '') => { await page.goto(BASE + 'admin/' + path, { waitUntil: 'networkidle0' }); await sleep(900); };
  const signIn = async (email, pw) => {
    await wait('[data-testid="adm-email"]');
    await setVal('[data-testid="adm-email"]', email); await setVal('[data-testid="adm-password"]', pw);
    await click('[data-testid="adm-signin"]'); await sleep(900);
  };
  const signOut = async () => { await page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="adm-signout"], .adm-top-out')].find((e) => e.offsetParent !== null); b?.click(); }); await sleep(700); };
  const confirm = async (testid) => { await wait('[data-testid="' + testid + '"]'); await sleep(350); await click('[data-testid="' + testid + '"]'); await sleep(700); };
  const enforce = async (opts) => {
    await click('[data-testid="adm-act-' + opts.action + '"]');
    if (opts.guideline) await setVal('[data-testid="adm-guideline"]', opts.guideline);
    if (opts.days) await click('[data-testid="adm-days-' + opts.days + '"]');
    if (opts.shot) await shot(opts.shot);
    await click('[data-testid="adm-enforce-review"]');
    if (opts.confirmShot) { await wait('[data-testid="adm-enforce-confirm"]'); await shot(opts.confirmShot); }
    await confirm('adm-enforce-confirm');
  };

  // ---------- phone: set up the app's demo person first (onboarding + Friends & Stories demo profile) ----------
  if (phone) {
    await page.goto(BASE, { waitUntil: 'networkidle0' });
    await page.evaluate(() => ['agree-terms', 'consent-location', 'consent-health'].forEach((t) => { const el = document.querySelector('[data-testid="' + t + '"]'); if (el && !el.checked) el.click(); })); await clickText('Get started');
    await page.type('input[autocomplete="given-name"]', 'José Cruz');
    await clickText('Continue'); await clickText('Continue'); await clickText('Continue');
    await clickText('Running'); await clickText('Continue');
    await clickText('Explore with sample data first'); await sleep(1500);
    await page.goto(BASE + 'social', { waitUntil: 'networkidle0' }); await sleep(900);
    await click('[data-testid="enter-demo"]'); await sleep(1000);
    await setVal('[data-testid="setup-dob"]', '1994-06-12'); await setVal('[data-testid="setup-handle"]', 'jose.cruz');
    await clickText('I agree to the community rules'); await click('[data-testid="setup-save"]'); await sleep(1500);
    // verified badge in the app: a verified sample person's profile + the feed / friends
    await page.goto(BASE + 'social/profile?u=sample.leo', { waitUntil: 'networkidle0' }); await sleep(1200);
    check(await has('[data-testid="verified-badge"]'), 'verified badge shows on a verified profile');
    await shot('app-badge-profile');
    await page.goto(BASE + 'social/friends', { waitUntil: 'networkidle0' }); await sleep(1200);
    check(await has('[data-testid="verified-badge"]'), 'verified badge shows in the friends list');
    await shot('app-badge-friends');
    // Help › Get support + the misconduct claim form (prefilled from a profile)
    await page.goto(BASE + 'settings/help', { waitUntil: 'networkidle0' }); await sleep(900);
    check(await has('[data-testid="help-misconduct"]') && await has('[data-testid="help-report-problem"]') && await has('[data-testid="help-requests"]'), 'Help shows the three support entry points');
    await shot('app-help-support');
    await page.goto(BASE + 'help/misconduct?u=s3&n=sample.maya', { waitUntil: 'networkidle0' }); await sleep(900);
    await click('[data-testid="cat-harassment"]').catch(() => undefined);
    await setVal('[data-testid="support-title"]', 'Keeps sending insults after every run I post');
    await setVal('[data-testid="support-details"]', 'Since last week they comment on every run I post calling me slow and fake, and they messaged me twice after I asked them to stop.');
    await shot('app-misconduct-claim');
    await click('[data-testid="support-send"]'); await sleep(900);
    check(await has('[data-testid="support-done"]'), 'misconduct claim submits');
    await page.goto(BASE + 'help/report-problem', { waitUntil: 'networkidle0' }); await sleep(800);
    await shot('app-report-problem');
  }

  // ---------- console: login screen, rejections ----------
  await admin();
  check(await has('[data-testid="adm-login"]'), 'console opens on the staff login');
  check(await has('[data-testid="adm-demo-box"]'), 'local copy shows the labelled demo accounts');
  check(!(await has('.bottom-nav')), 'console has no consumer tab bar');
  await shot('admin-login');
  await signIn('athlete@demo.hybrd', 'hybrd-athlete');
  check(await has('[data-testid="adm-login-err"]') && /staff/i.test(await text()), 'a non-staff account is rejected');
  if (phone) await shot('admin-login-rejected');
  await signIn('owner@demo.hybrd', 'wrong-password');
  check(await has('[data-testid="adm-login-err"]') && !(await has('[data-testid="adm-dashboard"]')), 'a wrong password is rejected');

  // ---------- moderator ----------
  await signIn('moderator@demo.hybrd', 'hybrd-mod');
  await wait('[data-testid="adm-dashboard"]');
  check(!/\bStaff\b\s*$/m.test(await page.evaluate(() => [...document.querySelectorAll('.adm-nav a, .adm-tabs a')].map((a) => a.textContent).join('\n'))), 'moderators have no Staff section');
  await admin('staff');
  check(/Owners only/i.test(await text()), 'moderator opening /staff sees Owners only');
  await admin('case/case/mc-1');
  check(!(await has('[data-testid="adm-terminate"]')), 'moderators get no Terminate button');
  await click('[data-testid="adm-warn"]');
  check(await page.$eval('[data-testid="adm-act-terminate"]', (b) => b.disabled), 'terminate is locked for moderators in the action sheet');
  if (!phone) await shot('admin-moderator-enforce');
  await page.keyboard.press('Escape'); await sleep(300);
  await signOut();
  check(await has('[data-testid="adm-login"]'), 'sign out returns to the login');

  // ---------- owner ----------
  await signIn('owner@demo.hybrd', 'hybrd-owner');
  await wait('.adm-shell');
  check(await has('[data-testid="adm-case"]'), 'signing back in keeps the page you were on');
  await admin(); await wait('[data-testid="adm-dashboard"]');
  await shot('admin-dashboard', !phone);
  await admin('cases/misconduct');
  check(await has('[data-testid="adm-queue-misconduct"]'), 'misconduct queue opens');
  await shot('admin-queue-misconduct');
  await admin('cases/app-issues'); await shot('admin-queue-app-issues');
  await admin('cases/reports'); await shot('admin-queue-reports');
  await admin('case/case/mc-1');
  await wait('[data-testid="adm-case"]');
  if (await has('[data-testid="adm-take"]')) await click('[data-testid="adm-take"]');
  await setVal('[data-testid="adm-note-input"]', 'Checked the comment history: 6 comments in 5 days, all on her runs. Matches the claim.');
  await click('[data-testid="adm-note-add"]'); await sleep(600);
  check(/Matches the claim/.test(await text()), 'internal note appears in the timeline');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('admin-case', !phone);
  await click('[data-testid="adm-suspend"]');
  await wait('[data-testid="adm-enforce"]');
  await enforce({ action: 'suspend', days: 7, shot: 'admin-enforce', confirmShot: 'admin-enforce-confirm' });
  check(/Resolved|Suspended/i.test(await text()), 'suspension recorded and case resolved');
  await admin('users');
  check(await has('[data-testid^="adm-verify-"]'), 'user directory shows Verify buttons for owners');
  await shot('admin-users');
  await click('[data-testid="adm-verify-sample.maya"]');
  await wait('[data-testid="adm-verify-confirm"]'); await shot('admin-verify-confirm');
  await confirm('adm-verify-confirm');
  check(await page.$eval('[data-testid="adm-verify-sample.maya"]', (b) => b.getAttribute('aria-pressed') === 'true'), 'verify toggles the checkmark on');
  await admin('log'); await shot('admin-log');
  await admin('staff'); check(await has('[data-testid="adm-staff"]'), 'owner sees Staff'); await shot('admin-staff');
  await admin('appeals'); await shot('admin-appeals');

  // ---------- what the person sees (phone: decisions on "You (this device)") ----------
  if (phone) {
    await admin('users/demo-me'); await wait('[data-testid="adm-user"]');
    await click('[data-testid="adm-user-warn"]'); await wait('[data-testid="adm-enforce"]');
    await enforce({ action: 'warn', guideline: 'respect' });
    await page.goto(BASE, { waitUntil: 'networkidle0' }); await sleep(1500);
    check(await has('[data-testid="warning-notice"]'), 'the warned person sees the warning with the guideline');
    await shot('app-warning');
    await click('[data-testid="warning-ack"]'); await sleep(600);
    check(!(await has('[data-testid="warning-notice"]')), 'I understand dismisses the warning');
    await admin('users/demo-me'); await wait('[data-testid="adm-user"]');
    await click('[data-testid="adm-user-suspend"]'); await wait('[data-testid="adm-enforce"]');
    await enforce({ action: 'suspend', guideline: 'respect', days: 3 });
    await page.goto(BASE, { waitUntil: 'networkidle0' }); await sleep(1500);
    check(/suspended/i.test(await text()), 'the suspended person sees the suspension screen');
    await shot('app-suspended');
    await admin('users/demo-me'); await wait('[data-testid="adm-user"]');
    await shot('admin-user', false);
    await click('[data-testid="adm-user-terminate"]'); await wait('[data-testid="adm-enforce"]');
    await enforce({ action: 'terminate', guideline: 'respect', confirmShot: 'admin-terminate-confirm' });
    await page.goto(BASE, { waitUntil: 'networkidle0' }); await sleep(1500);
    check(/terminated|banned/i.test(await text()), 'the terminated person sees the banned screen');
    await shot('app-terminated');
  }
  await ctx.close();
}

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
try {
  for (const k of ['desktop', 'mobile']) { try { await run(browser, k); } catch (e) { errors.push('[' + k + '] crashed: ' + (e?.stack || e)); try { await lastPage.screenshot({ path: '/tmp/adm-crash-' + k + '.png' }); console.error('crash page text:', (await lastPage.evaluate(() => document.body.innerText)).slice(0, 600)); } catch { /* closed */ } } }
} finally { await browser.close(); }
if (errors.length) { console.error('\n' + errors.length + ' problem(s):\n' + errors.join('\n')); process.exit(1); }
console.log('\nadmin console checks: all passed');
