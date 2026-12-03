// Browser checks + preview screenshots for the Private Beta gate and live Supabase sign-in.
//   PORT=4198 node tools/serve.mjs &   then   PORT=4198 OUT=/workspace/hybrd-preview/ node tools/shoot-beta.mjs
import puppeteer from 'puppeteer-core';
const PORT = process.env.PORT || '4173';
const BASE = `http://localhost:${PORT}/hybrd/`;
const OUT = (process.env.OUT || '/workspace/hybrd-preview/').replace(/\/?$/, '/');
const CODE = process.env.CODE || 'HYBRD-BETA-26';
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const expect = (cond, msg) => { if (!cond) { errors.push(msg); console.error('FAIL', msg); } else console.log('ok', msg); };

async function fresh(browser, vp) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport(vp);
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  return { ctx, page };
}
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

async function run() {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const desk = { width: 1440, height: 900 }, phone = { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

  // 1) Gate — desktop
  let { ctx, page } = await fresh(browser, desk);
  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid="beta-gate"]', { timeout: 15000 });
  expect(await page.$('[data-testid="beta-gate"]'), 'bare URL shows the Private Beta gate');
  expect(await page.$eval('.beta-gate .brand-tag', (e) => e.textContent.replace(/\s/g, '')).catch(() => '') === 'TRAIN·TRACK·FUEL', 'gate shows HYBRD + TRAIN · TRACK · FUEL lockup');
  expect(await page.$('.beta-gate [data-testid="legal-links"]'), 'gate shows legal links');
  await page.click('[data-testid="beta-enter"]'); await sleep(150);
  expect(await page.$('[data-testid="beta-err"]'), 'empty code shows an error');
  await page.type('[data-testid="beta-code"]', 'WRONG-CODE'); await page.click('[data-testid="beta-enter"]'); await sleep(150);
  expect(await page.$('[data-testid="beta-gate"]'), 'wrong code keeps the gate');
  await page.evaluate(() => { const i = document.querySelector('[data-testid="beta-code"]'); i.blur(); });
  await page.reload({ waitUntil: 'networkidle0' }); await page.waitForSelector('[data-testid="beta-gate"]');
  await sleep(300);
  await page.screenshot({ path: `${OUT}beta-gate-desktop-dark.png` });
  // typed code unlocks
  await page.type('[data-testid="beta-code"]', CODE.toLowerCase()); await page.click('[data-testid="beta-enter"]'); await sleep(800);
  expect(!(await page.$('[data-testid="beta-gate"]')), 'typed code (any case) unlocks');
  // legal stays public in a fresh context
  await ctx.close();
  ({ ctx, page } = await fresh(browser, desk));
  await page.goto(`${BASE}legal/terms`, { waitUntil: 'networkidle0' }); await sleep(400);
  expect(!(await page.$('[data-testid="beta-gate"]')), '/legal/terms opens without an invite');
  await page.goto(`${BASE}a?id=00000000-0000-0000-0000-000000000000`, { waitUntil: 'networkidle0' }); await sleep(400);
  expect(!(await page.$('[data-testid="beta-gate"]')), 'shared activity link (/a?id=) opens without an invite');
  await page.goto(`${BASE}train`, { waitUntil: 'networkidle0' }); await sleep(300);
  expect(await page.$('[data-testid="beta-gate"]'), '/train is gated without an invite');

  // 2) Invite link → unlocked, URL cleaned, live Supabase sign-in (not Local mode)
  await page.goto(`${BASE}?invite=${CODE}`, { waitUntil: 'networkidle0' }); await sleep(500);
  expect(!(await page.$('[data-testid="beta-gate"]')), '?invite= link unlocks');
  expect(!page.url().includes('invite='), `?invite= removed from URL (${page.url()})`);
  expect(await page.evaluate(() => localStorage.getItem('hybrd:beta-unlock')) === CODE, 'unlock stored in localStorage');
  expect(await page.evaluate(() => [...document.querySelectorAll('a,button')].some((e) => /already have an account/i.test(e.textContent))), 'welcome shows "I already have an account" (accounts on)');
  await page.goto(`${BASE}sign-in`, { waitUntil: 'networkidle0' }); await sleep(800);
  const body = await page.evaluate(() => document.body.innerText);
  expect(!/Local mode/i.test(body), 'no Local mode chip/text — Supabase configured');
  expect(/sign in/i.test(body) && /create (an )?account|sign up/i.test(body), 'Sign in / Create account visible');
  expect(await page.$('.side-nav [data-testid="beta-tag"]'), 'BETA tag in the desktop sidebar');
  await page.screenshot({ path: `${OUT}beta-unlocked-auth-desktop-dark.png` });
  await ctx.close();

  // 3) Phone 390
  ({ ctx, page } = await fresh(browser, phone));
  await page.goto(BASE, { waitUntil: 'networkidle0' }); await page.waitForSelector('[data-testid="beta-gate"]'); await sleep(300);
  expect(await noHScroll(page), 'phone gate: no sideways scroll');
  await page.screenshot({ path: `${OUT}beta-gate-phone-390-dark.png` });
  await page.goto(`${BASE}?invite=${CODE}`, { waitUntil: 'networkidle0' }); await sleep(300);
  await page.goto(`${BASE}sign-in`, { waitUntil: 'networkidle0' }); await sleep(800);
  const hdr = await page.evaluate(() => {
    const b = document.querySelector('.topbar .brand')?.getBoundingClientRect();
    const items = [...document.querySelectorAll('.topbar > *:not(.brand):not(.spacer)')].filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0).map((e) => e.getBoundingClientRect());
    const firstRight = Math.min(...items.map((r) => r.left));
    return { brandRight: b?.right ?? 0, firstRight, beta: !!document.querySelector('.topbar [data-testid="beta-tag"]') };
  });
  expect(hdr.brandRight > 0 && hdr.firstRight - hdr.brandRight >= 8, `phone header: no overlap (gap ${Math.round(hdr.firstRight - hdr.brandRight)}px)`);
  expect(!hdr.beta, 'phone header: no BETA tag crowding the top bar');
  expect(await noHScroll(page), 'phone unlocked: no sideways scroll');
  await page.screenshot({ path: `${OUT}beta-unlocked-phone-390-dark.png` });
  await ctx.close();
  await browser.close();
  console.log(errors.length ? `\n${errors.length} FAILED` : '\nall beta browser checks passed');
  process.exit(errors.length ? 1 : 0);
}
run().catch((e) => { console.error(e); process.exit(1); });
