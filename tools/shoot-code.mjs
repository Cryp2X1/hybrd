// Browser checks + preview screenshots for HYBRD Staff › Code (owner-only source browser + editor behind the Code lock),
// in DEMO mode. Needs a PREVIEW build (VITE_ADMIN_DEMO=1 npm run build) served as a LOCAL-MODE copy (blank Supabase keys,
// beta gate off), e.g.  DIST=/workspace/code-section-work/preview-dist PORT=4191 node tools/serve.mjs &
//   PORT=4191 OUT=/workspace/hybrd-previews/ node tools/shoot-code.mjs
// The lock username/password typed here exist only in this throwaway browser profile (demo, this device only).
import puppeteer from 'puppeteer-core';
const PORT = process.env.PORT || '4191';
const BASE = 'http://localhost:' + PORT + '/hybrd/';
const OUT = (process.env.OUT || '/workspace/hybrd-previews/').replace(/\/?$/, '/');
const LOCK_USER = 'josecode', LOCK_PW = 'Correct Horse Battery 9';
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(browser, kind) {
  const phone = kind === 'phone';
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.emulateTimezone('America/New_York');
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  await page.setViewport(phone ? { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { width: 1440, height: 900, deviceScaleFactor: 1 });
  if (phone) await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1');
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push('[' + kind + '] console.error: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('[' + kind + '] pageerror: ' + e.message));
  const check = (cond, msg) => { if (!cond) { errors.push('[' + kind + '] ' + msg); console.error('FAIL', kind, msg); } else console.log('ok', kind, msg); };
  const shot = async (name) => {
    await sleep(500);
    await page.evaluate(() => { let st = document.getElementById('shot-css'); if (!st) { st = document.createElement('style'); st.id = 'shot-css'; document.head.appendChild(st); } st.textContent = '.toast{display:none!important}'; });
    const ov = await page.evaluate(() => { const W = document.documentElement.clientWidth; if (document.documentElement.scrollWidth <= W + 1) return ''; return [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > W + 1).slice(0, 3).map((e) => e.className || e.tagName).join(', '); });
    check(!ov, name + ': no horizontal overflow ' + ov);
    await page.screenshot({ path: OUT + 'code-' + name + '-' + kind + '.png' });
    console.log('shot', 'code-' + name + '-' + kind);
  };
  const has = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].some((e) => e.offsetParent !== null || e.getClientRects().length), sel);
  const wait = (sel, timeout = 10000) => page.waitForSelector(sel, { timeout, visible: true });
  const click = async (sel) => { const ok = await page.evaluate((s) => { const el = [...document.querySelectorAll(s)].find((e) => e.offsetParent !== null || e.getClientRects().length); if (el) { el.click(); return true; } return false; }, sel); if (!ok) throw new Error('no ' + sel); await sleep(450); };
  const clickText = async (txt, sel = 'button, a') => { const ok = await page.evaluate((t, s) => { const el = [...document.querySelectorAll(s)].find((e) => e.textContent.trim().includes(t) && e.offsetParent !== null); if (el) { el.click(); return true; } return false; }, txt, sel); if (!ok) throw new Error('no element with text ' + txt); await sleep(450); };
  const setVal = async (sel, v) => {
    const ok = await page.evaluate((s, v) => { const i = [...document.querySelectorAll(s)].find((e) => e.offsetParent !== null) || document.querySelector(s); if (!i) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return true; }, sel, v);
    if (!ok) throw new Error('no ' + sel); await sleep(200);
  };
  const text = () => page.evaluate(() => document.body.innerText);
  const admin = async (path = '') => { await page.goto(BASE + 'admin/' + path, { waitUntil: 'networkidle0' }); await sleep(700); };
  const signIn = async (email, pw) => { await wait('[data-testid="adm-email"]'); await setVal('[data-testid="adm-email"]', email); await setVal('[data-testid="adm-password"]', pw); await click('[data-testid="adm-signin"]'); await sleep(900); };
  const signOut = async () => { await page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="adm-signout"], .adm-top-out')].find((e) => e.offsetParent !== null); b?.click(); }); await sleep(700); };
  const navTo = async (label) => { await page.evaluate((l) => { const a = [...document.querySelectorAll('.adm-nav a, .adm-tabs a')].find((e) => e.offsetParent !== null && e.textContent.trim().startsWith(l)); a?.click(); }, label); await sleep(800); };

  // ----- moderator: no Code anywhere
  await admin();
  await signIn('moderator@demo.hybrd', 'hybrd-mod');
  check(!(await page.evaluate(() => [...document.querySelectorAll('.adm-nav a, .adm-tabs a')].some((a) => a.textContent.trim() === 'Code'))), 'moderator: no Code in the navigation');
  await admin('code');
  await sleep(600);
  check(/Owners only/i.test(await text()) && !(await has('[data-testid="code-setup"], [data-testid="code-unlock"]')), 'moderator: /admin/code shows Owners only (no lock form)');
  if (!phone) await shot('moderator');
  await signOut();

  // ----- owner: first-time setup
  await admin();
  await signIn('owner@demo.hybrd', 'hybrd-owner');
  check(await page.evaluate(() => [...document.querySelectorAll('.adm-nav a, .adm-tabs a')].some((a) => a.textContent.trim() === 'Code')), 'owner: Code in the navigation');
  await navTo('Code');
  await wait('[data-testid="code-setup"]');
  check(true, 'owner: first visit asks to set up the lock');
  await setVal('[data-testid="code-user"]', 'jo');
  await setVal('[data-testid="code-pass"]', 'short');
  await click('[data-testid="code-lock-go"]');
  check(/3 to 40/.test(await text()), 'setup validates the username');
  await setVal('[data-testid="code-user"]', LOCK_USER);
  await setVal('[data-testid="code-pass"]', LOCK_PW);
  await setVal('[data-testid="code-pass2"]', LOCK_PW);
  await shot('setup');
  await click('[data-testid="code-lock-go"]');
  await wait('[data-testid="code-banner"]', 20000);
  check(true, 'setup opens Code');
  await page.waitForSelector('[data-testid="code-welcome"], [data-testid="code-tree"]', { timeout: 20000 });
  await sleep(800);
  check(phone ? await has('[data-testid="code-tree"]') : /source files/i.test(await text()), 'source snapshot loaded');
  check(/Saving creates a draft\. Nothing here changes the live app\./.test(await text()), 'banner: drafts never change the live app');
  if (!phone) await shot('browser-welcome');

  // ----- browse: open src/admin/AdminApp.tsx from the tree
  await page.evaluate(() => { const b = [...document.querySelectorAll('.code-row.dir')].find((e) => e.textContent.trim() === 'admin'); b?.click(); }); await sleep(300);
  await click('[data-path="src/admin/AdminApp.tsx"]');
  await wait('[data-testid="code-editor"] .cm-content', 15000);
  await sleep(700);
  check((await page.$eval('[data-testid="code-filename"]', (e) => e.textContent)) === 'AdminApp.tsx', 'file opens in the viewer');
  check(await page.evaluate(() => document.querySelector('.cm-content')?.getAttribute('contenteditable') === 'false'), 'viewer is read-only until Edit');
  check(await page.evaluate(() => !!document.querySelector('.cm-content .ͼb, .cm-content span[class^="ͼ"]')), 'syntax highlighting');
  await shot('browser');

  // ----- search
  if (phone) await click('.code-back');
  await click('[data-testid="code-tab-search"]');
  await setVal('[data-testid="code-search"]', 'APP_BUILD');
  await sleep(700);
  check(/match/.test(await page.$eval('[data-testid="code-search-count"]', (e) => e.textContent)), 'search finds matches across files');
  await shot('search');
  await page.evaluate(() => { const b = [...document.querySelectorAll('.code-hitfile')].find((e) => e.textContent.includes('src/lib/version.ts')); b?.click(); });
  await wait('[data-testid="code-editor"] .cm-content', 15000); await sleep(600);
  check((await page.$eval('[data-testid="code-filename"]', (e) => e.textContent)) === 'version.ts', 'search hit opens the file');

  // ----- edit
  await click('[data-testid="code-edit"]');
  await sleep(500);
  check(await page.evaluate(() => document.querySelector('.cm-content')?.getAttribute('contenteditable') === 'true'), 'Edit makes it editable');
  await page.click('.cm-content');
  await page.keyboard.down('Control'); await page.keyboard.press('End'); await page.keyboard.up('Control');
  await page.keyboard.type('\n// Owner note: new headline copy for the home screen', { delay: 2 });
  await sleep(500);
  check(/Editing · unsaved/.test(await text()), 'edits are tracked as unsaved');
  await shot('editor');
  await click('[data-testid="code-compare"]');
  await wait('[data-testid="code-diff"]');
  check(/\+1/.test(await page.$eval('.code-diff-st', (e) => e.textContent)), 'Changes shows the diff');
  await shot('changes');
  await click('[data-testid="code-compare"]'); await sleep(500);

  // ----- save: asks for the lock again
  await click('[data-testid="code-save"]');
  await wait('[data-testid="code-save-sheet"]');
  await setVal('[data-testid="code-note"]', 'Home headline copy');
  await setVal('[data-testid="code-re-user"]', LOCK_USER);
  await setVal('[data-testid="code-re-pass"]', 'wrong password!!');
  await click('[data-testid="code-save-go"]'); await sleep(900);
  check(/incorrect/.test(await page.$eval('[data-testid="code-save-err"]', (e) => e.textContent)), 'save with the wrong lock password is refused');
  await setVal('[data-testid="code-re-pass"]', LOCK_PW);
  await shot('save');
  await click('[data-testid="code-save-go"]');
  await wait('[data-testid="code-saved"]', 20000);
  check(/The live app hasn’t changed/i.test(await text()) && /\+1/.test(await page.$eval('[data-testid="code-saved"]', (e) => e.textContent)), 'save confirmation says the live app did not change');
  await shot('saved');
  await click('[data-testid="code-saved-done"]'); await sleep(800);
  check(await has('[data-testid="code-draftbar"]'), 'file now shows the saved draft');
  await shot('draft-view');
  await click('[data-testid="code-compare"]'); await wait('[data-testid="code-diff"]'); await sleep(300);
  check(/Draft/.test(await page.$eval('.code-diff-h', (e) => e.textContent)), 'Compare shows build vs draft');
  await click('[data-testid="code-compare"]'); await sleep(300);

  // ----- drafts history
  if (phone) await click('.code-back');
  await click('[data-testid="code-tab-drafts"]'); await sleep(500);
  check((await page.$$('[data-testid="code-draft-row"]')).length === 1, 'drafts list shows the revision');
  check(/Saved by/.test(await page.$eval('[data-testid="code-drafts"]', (e) => e.textContent)), 'drafts show who saved and when');
  await shot('drafts');
  // revert asks for the lock too
  await click('[data-testid="code-revert"]');
  await wait('[data-testid="code-revert-sheet"]');
  await setVal('[data-testid="code-re-user"]', LOCK_USER); await setVal('[data-testid="code-re-pass"]', LOCK_PW);
  await shot('revert');
  await click('[data-testid="code-revert-go"]'); await sleep(900);
  await click('[data-testid="code-drafts-all"]'); await sleep(300);
  check(/Reverted/.test(await page.$eval('[data-testid="code-drafts"]', (e) => e.textContent)), 'revert keeps the history, marked Reverted');

  // ----- lock now, leaving the section relocks
  await click('[data-testid="code-lock-now"]');
  await wait('[data-testid="code-unlock"]');
  check(true, 'Lock now shows the unlock screen');
  await setVal('[data-testid="code-user"]', LOCK_USER); await setVal('[data-testid="code-pass"]', 'nope nope nope');
  await click('[data-testid="code-lock-go"]'); await sleep(900);
  check(/4 tries left|tries left/.test(await text()) || /incorrect/.test(await text()), 'wrong unlock password refused');
  await shot('lock');
  await setVal('[data-testid="code-pass"]', LOCK_PW);
  await click('[data-testid="code-lock-go"]'); await wait('[data-testid="code-banner"]', 15000);
  await navTo('Users'); await sleep(500);
  await navTo('Code');
  await wait('[data-testid="code-unlock"]');
  check(true, 'leaving Code and coming back asks for the lock again');
  await page.reload({ waitUntil: 'networkidle0' }); await sleep(800);
  check(await has('[data-testid="code-unlock"]'), 'reloading asks for the lock again');
  await ctx.close();
}

const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
try { for (const k of ['desktop', 'phone']) { try { await run(browser, k); } catch (e) { errors.push('[' + k + '] crashed: ' + e.message); console.error(e); } } }
finally { await browser.close(); }
if (errors.length) { console.error('\n' + errors.length + ' problem(s):\n' + errors.join('\n')); process.exit(1); }
console.log('\nall code checks passed');
