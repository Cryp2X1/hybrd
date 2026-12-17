// Preview screenshots + browser checks for Bot & scam watch (v2.1): the staff queue, a case with its actions, the action
// sheet + confirm, settings, and the member side (Report › "Fake account or bot" from a message request).
// Needs a PREVIEW build (VITE_ADMIN_DEMO=1 npm run build) copied to a LOCAL-MODE dist (blank Supabase keys, beta gate off):
//   DIST=/tmp/dist-bots PORT=4182 node tools/serve.mjs &   PORT=4182 OUT=/workspace/hybrd-previews/ node tools/shoot-botguard.mjs
import puppeteer from 'puppeteer-core';
const PORT = process.env.PORT || '4182';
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
    await page.screenshot({ path: OUT + 'botguard-' + name + '-' + kind + '.png', fullPage: full });
    console.log('shot', 'botguard-' + name + '-' + kind);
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

  // ---------- member side: Report › Fake account or bot from a message request ----------
  await page.goto(BASE, { waitUntil: 'networkidle0' }); await wait('[data-testid="agree-terms"]'); await sleep(800);
  await page.evaluate(() => ['agree-terms', 'consent-location', 'consent-health'].forEach((t) => { const el = document.querySelector('[data-testid="' + t + '"]'); if (el && !el.checked) el.click(); })); await sleep(300); await clickText('Get started'); await wait('input[autocomplete="given-name"]');
  await page.type('input[autocomplete="given-name"]', 'José Cruz');
  await clickText('Continue'); await clickText('Continue'); await clickText('Continue');
  await clickText('Running'); await clickText('Continue');
  await clickText('Explore with sample data first'); await sleep(1500);
  await page.goto(BASE + 'social', { waitUntil: 'networkidle0' }); await sleep(900);
  await click('[data-testid="enter-demo"]'); await sleep(1000);
  await setVal('[data-testid="setup-dob"]', '1994-06-12'); await setVal('[data-testid="setup-handle"]', 'jose.cruz');
  await clickText('I agree to the community rules'); await click('[data-testid="setup-save"]'); await sleep(1500);
  await page.goto(BASE + 'messages', { waitUntil: 'networkidle0' }); await sleep(1000);
  if (await has('[data-testid="enter-demo"]')) { await click('[data-testid="enter-demo"]'); await sleep(1200); }
  await page.goto(BASE + 'messages/chat?c=r-jordan', { waitUntil: 'networkidle0' }); await sleep(1500);
  check(await has('[data-testid="dm-req-report"]'), 'message request shows Report');
  await click('[data-testid="dm-req-report"]'); await wait('[data-testid="dm-report-sheet"]');
  check(await has('[data-testid="dm-reason-fake"]'), 'report sheet offers "Fake account or bot"');
  await click('[data-testid="dm-reason-fake"]');
  await shot('member-report');
  await clickText('Send report'); await sleep(1200);
  check(/thank|report/i.test(await text()), 'report sends');
  await shot('member-report-sent');

  // ---------- staff: moderator sees the queue + a case ----------
  await admin(); await signIn('moderator@demo.hybrd', 'hybrd-mod');
  await admin('bots'); await wait('[data-testid="adm-bots-list"]');
  const t1 = await text();
  check(/Bot & scam watch/.test(t1), 'queue page opens from the console');
  check(/not proof/.test(t1), 'honest note: scores are signals, not proof');
  check(!/\bAI\b/.test(t1), 'no AI claims on the page');
  await shot('queue', !phone);
  await click('[data-testid="adm-bots-list"] .abw-line'); await wait('[data-testid="adm-bot-case"]');
  const t2 = await text();
  check(/Why this account is here/i.test(t2), 'case explains the signals');
  check(/never shown/i.test(t2), 'case says message text is never shown');
  check(!(await has('[data-testid="adm-bot-act-remove"]:not([disabled])')), 'moderator cannot remove');
  await shot('case', true);
  await click('[data-testid="adm-bot-act-restrict_messaging"]'); await wait('[data-testid="adm-bot-sheet"]');
  await shot('action-sheet');
  await page.keyboard.press('Escape'); await sleep(500);
  await signOut();

  // ---------- staff: owner removes an account ----------
  await admin(); await signIn('owner@demo.hybrd', 'hybrd-owner');
  await admin('bots/b-amy'); await wait('[data-testid="adm-bot-case"]');
  check(await has('[data-testid="adm-bot-act-remove"]:not([disabled])'), 'owner can remove');
  await click('[data-testid="adm-bot-act-remove"]'); await wait('[data-testid="adm-bot-sheet"]');
  check(await has('[data-testid="adm-bot-block-email"]'), 'remove offers the email block');
  await shot('remove-sheet');
  await click('[data-testid="adm-bot-review"]'); await wait('[data-testid="adm-bot-confirm"]'); await sleep(400);
  await shot('remove-confirm');
  await click('[data-testid="adm-bot-confirm"]'); await sleep(1200);
  check(/terminated|removed/i.test(await text()), 'removed account shows as removed');
  await admin('bots'); await wait('[data-testid="adm-bots-list"]');
  await click('[data-testid="adm-bots-settings"]'); await wait('[data-testid="adm-bots-settings-sheet"]');
  await shot('settings');
  await ctx.close();
}

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
try {
  for (const k of ['desktop', 'mobile']) { try { await run(browser, k); } catch (e) { errors.push('[' + k + '] crashed: ' + (e?.stack || e)); try { await lastPage.screenshot({ path: '/tmp/bots-crash-' + k + '.png' }); console.error('crash page text:', (await lastPage.evaluate(() => document.body.innerText)).slice(0, 600)); } catch { /* closed */ } } }
} finally { await browser.close(); }
if (errors.length) { console.error('\n' + errors.length + ' problem(s):\n' + errors.join('\n')); process.exit(1); }
console.log('\nbot & scam watch browser checks: all passed');
