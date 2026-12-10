// Headless checks + previews for Build 2026.12.10-confirm: the in-app alert replacing the browser confirm popup.
//   rm -rf /tmp/hybrd-demo-dist && cp -r dist /tmp/hybrd-demo-dist && sed -i "s#supabaseUrl: '[^']*'#supabaseUrl: ''#; s#supabaseAnonKey: '[^']*'#supabaseAnonKey: ''#; s#betaGateEnabled: true#betaGateEnabled: false#" /tmp/hybrd-demo-dist/config.js
//   DIST=/tmp/hybrd-demo-dist PORT=4182 node tools/serve.mjs &   then   PORT=4182 node tools/shoot-confirm.mjs
// window.confirm is replaced by a trap that fails the test if anything still calls the native popup.
import puppeteer from 'puppeteer-core';
const PORT = process.env.PORT || '4182';
const BASE = 'http://localhost:' + PORT + '/hybrd/';
const OUT = (process.env.OUT || '/workspace/hybrd-previews/').replace(/\/?$/, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const expect = (c, m) => { if (!c) { fails++; console.error('FAIL', m); } else console.log('ok', m); };
const iphone = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const android = { width: 412, height: 915, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true };
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const errs = [];

async function openPage(viewport, theme, ua) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  if (ua) await page.setUserAgent(ua);
  await page.setViewport(viewport);
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('dialog', (d) => { errs.push('NATIVE DIALOG: ' + d.message()); d.dismiss(); });
  await page.evaluateOnNewDocument((t) => {
    if (t) localStorage.setItem('hybrd:theme', t);
    window.__native = 0; window.confirm = () => { window.__native++; return false; }; window.alert = () => { window.__native++; };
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
  has: (t) => page.evaluate((t) => !!document.querySelector('[data-testid="' + t + '"]'), t),
  click: async (t, wait = 500) => { const ok = await page.evaluate((t) => { const el = document.querySelector('[data-testid="' + t + '"]'); if (el) { el.click(); return true; } return false; }, t); await sleep(wait); return ok; },
  clickText: async (t, wait = 450) => { await page.evaluate((t) => { const el = [...document.querySelectorAll('button, a')].find((e) => e.textContent.trim() === t || e.getAttribute('aria-label') === t); el?.click(); }, t); await sleep(wait); },
  active: () => page.evaluate(() => document.activeElement?.getAttribute('data-testid') || document.activeElement?.tagName),
  path: () => page.evaluate(() => location.pathname + location.search),
  shot: async (n) => {
    await sleep(450);
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(ov <= 1, prefix + n + ': no sideways overflow (' + ov + ')');
    await page.screenshot({ path: OUT + 'confirm-' + prefix + n + '.png' }); console.log('shot confirm-' + prefix + n + '.png');
  },
});
async function startWorkout(page, h) {
  await page.evaluate(() => localStorage.removeItem('hybrd:draft'));
  await h.go('/train/log', 1200);
  await h.clickText('Add exercise');
  await page.evaluate(() => document.querySelector('.sheet .food-row')?.click()); await sleep(500);
  await page.evaluate(() => document.querySelector('[aria-label="Mark set 1 done"]')?.click()); await sleep(400);
}

// ===================================================== iPhone, dark
{
  const page = await openPage(iphone, 'dark');
  const h = helpers(page, '');
  await startWorkout(page, h);
  expect(await h.has('logger-discard'), 'logger shows the Discard button');
  const st = await page.evaluate(() => { const b = document.querySelector('[data-testid="logger-discard"]'); const c = getComputedStyle(b); return { bg: c.backgroundColor, bd: c.borderTopColor, col: c.color, w: c.borderTopWidth, svg: !!b.querySelector('svg'), h: b.getBoundingClientRect().height }; });
  expect(st.bg === 'rgba(0, 0, 0, 0)' && st.svg && /^rgba?\(2[0-9]{2}, /.test(st.col) && parseFloat(st.w) >= 1, 'Discard = outlined danger button with trash icon, transparent fill (' + JSON.stringify(st) + ')');
  const fin = await page.evaluate(() => [...document.querySelectorAll('.btn')].find((b) => /Finish & save/.test(b.textContent))?.getBoundingClientRect().height);
  expect(Math.abs(fin - st.h) < 1, 'Discard has the same height as Finish & save (' + fin + ' vs ' + st.h + ')');
  await page.evaluate(() => document.querySelector('[data-testid="logger-discard"]')?.scrollIntoView({ block: 'center' }));
  await h.shot('logger-discard-button');

  // open: ghost-tap guard — a confirm click 60 ms after opening must do nothing
  const ghost = await page.evaluate(async () => {
    document.querySelector('[data-testid="logger-discard"]').click();
    await new Promise((r) => setTimeout(r, 60));
    document.querySelector('[data-testid="discard-confirm"]')?.click();
    document.querySelector('[data-testid="confirm-backdrop"]')?.click();
    await new Promise((r) => setTimeout(r, 60));
    return { open: !!document.querySelector('[data-testid="confirm-dialog"]'), draft: !!localStorage.getItem('hybrd:draft'), path: location.pathname };
  });
  expect(ghost.open && ghost.draft && /train\/log/.test(ghost.path), 'ghost taps (60 ms after opening) on Confirm and backdrop are ignored: ' + JSON.stringify(ghost));
  await sleep(500);
  const a11y = await page.evaluate(() => { const d = document.querySelector('[data-testid="confirm-dialog"]'); const t = document.getElementById(d.getAttribute('aria-labelledby')), b = document.getElementById(d.getAttribute('aria-describedby')); return { role: d.getAttribute('role'), modal: d.getAttribute('aria-modal'), title: t?.textContent, desc: b?.textContent, tone: d.dataset.tone, ok: document.querySelector('[data-testid="discard-confirm"]')?.textContent, cancel: document.querySelector('[data-testid="confirm-cancel"]')?.textContent, facts: [...document.querySelectorAll('[data-testid="confirm-facts"] li')].map((x) => x.textContent), perm: !!document.querySelector('[data-testid="confirm-permanent"]') }; });
  console.log('  dialog:', JSON.stringify(a11y));
  expect(a11y.role === 'alertdialog' && a11y.modal === 'true', 'role=alertdialog, aria-modal');
  expect(/Discard this workout/i.test(a11y.title) && /won’t be saved/.test(a11y.desc) && a11y.perm, 'title + body + "can’t be undone" line');
  expect(a11y.facts.length >= 2 && a11y.facts.some((f) => /exercise/.test(f)) && a11y.facts.some((f) => /1 set logged/.test(f)), 'specifics shown: ' + a11y.facts.join(' · '));
  expect(a11y.ok === 'Discard workout' && a11y.cancel === 'Keep training', 'verb-noun red button + safe cancel (' + a11y.ok + ' / ' + a11y.cancel + ')');
  expect(a11y.tone === 'danger', 'danger tone');
  const btn = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('[data-testid="discard-confirm"]')); return { bg: c.backgroundColor, fg: c.color }; });
  expect(btn.bg === 'rgb(220, 38, 38)' && btn.fg === 'rgb(255, 255, 255)', 'confirm button is solid red with white text (' + btn.bg + ')');
  expect((await h.active()) === 'confirm-cancel', 'Cancel has focus when the alert opens');
  expect(await page.evaluate(() => document.body.style.overflow === 'hidden'), 'page scroll locked behind the alert');
  await h.shot('discard-dialog');
  await page.keyboard.press('Tab'); const f1 = await h.active(); await page.keyboard.press('Tab'); const f2 = await h.active(); await page.keyboard.press('Tab'); const f3 = await h.active();
  expect(f1 === 'discard-confirm' && f2 === 'confirm-cancel' && f3 === 'discard-confirm', 'Tab is trapped between the two buttons (' + [f1, f2, f3] + ')');
  await page.keyboard.press('Escape'); await sleep(300);
  expect(!(await h.has('confirm-dialog')) && /train\/log/.test(await h.path()) && await page.evaluate(() => !!localStorage.getItem('hybrd:draft')), 'Escape cancels: workout kept');
  expect((await h.active()) === 'logger-discard', 'focus returns to the Discard button');
  // backdrop + cancel
  await h.click('logger-discard', 500); await sleep(100);
  await h.click('confirm-backdrop', 300);
  expect(!(await h.has('confirm-dialog')) && await page.evaluate(() => !!localStorage.getItem('hybrd:draft')), 'backdrop tap cancels: workout kept');
  await h.click('logger-discard', 600); await h.click('confirm-cancel', 300);
  expect(!(await h.has('confirm-dialog')) && /train\/log/.test(await h.path()) && await page.evaluate(() => !!localStorage.getItem('hybrd:draft')), 'Cancel keeps the workout');
  // confirm
  await h.click('logger-discard', 600); await h.click('discard-confirm', 800);
  expect(!(await h.has('confirm-dialog')) && /\/train$|\/train\?|\/train\/$/.test(await h.path()) && await page.evaluate(() => !localStorage.getItem('hybrd:draft')), 'Confirm discards the workout and goes back to Train (' + (await h.path()) + ')');

  // ---- delete an activity from history
  await h.go('/train?tab=history', 900);
  const rows = () => page.evaluate(() => document.querySelectorAll('a[href*="/train/workout/"]').length);
  const n0 = await rows();
  expect(n0 > 0, 'history has sample activities (' + n0 + ')');
  const href = await page.evaluate(() => document.querySelector('a[href*="/train/workout/"]').getAttribute('href'));
  await h.go(href.replace('/hybrd', ''), 1000);
  expect(await page.evaluate(() => !!document.querySelector('[aria-label="Delete"]')), 'activity detail has the Delete button');
  await h.clickText('Delete', 700); await sleep(100);
  const del = await page.evaluate(() => ({ title: document.querySelector('.cf-title')?.textContent, ok: document.querySelector('[data-testid="delete-confirm"]')?.textContent, facts: [...document.querySelectorAll('.cf-facts li')].map((x) => x.textContent), body: document.querySelector('[data-testid="confirm-body"]')?.textContent }));
  console.log('  delete dialog:', JSON.stringify(del));
  expect(/Delete this activity/.test(del.title) && del.ok === 'Delete activity' && del.facts.length >= 2 && /permanently removed/.test(del.body), 'delete-activity alert shows name + specifics');
  await h.shot('delete-activity-dialog');
  await h.click('confirm-cancel', 300);
  expect(!(await h.has('confirm-dialog')) && /train\/workout/.test(await h.path()), 'Cancel keeps the activity');
  await h.clickText('Delete', 700); await sleep(200);
  await h.click('delete-confirm', 900);
  const n1 = await (async () => { await h.go('/train?tab=history', 900); return rows(); })();
  expect(/tab=history/.test(await h.path()) && n1 === n0 - 1, 'Confirm deletes the activity from history (' + n0 + ' → ' + n1 + ')');

  // ---- caution variant (Safety demo reset)
  await h.go('/settings/safety', 1200);
  const found = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Reset safety demo/.test(x.textContent)); if (b) { b.scrollIntoView({ block: 'center' }); return true; } return false; });
  if (found) {
    await sleep(300); await h.clickText('Reset safety demo', 800);
    expect((await page.evaluate(() => document.querySelector('[data-testid="confirm-dialog"]')?.dataset.tone)) === 'caution', 'caution (amber) variant opens for non-destructive questions');
    await h.shot('caution-dialog'); await h.click('confirm-cancel', 300);
  } else console.log('note: Safety demo button not visible in this build state; caution variant covered by test-confirm');
  expect((await page.evaluate(() => window.__native)) === 0, 'the native browser popup was never used');
  await page.browserContext().close();
}

// ===================================================== Android, dark + reduced motion
{
  const page = await openPage(android, 'dark', 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36');
  const h = helpers(page, 'android-');
  await startWorkout(page, h);
  await page.evaluate(() => document.querySelector('[data-testid="logger-discard"]')?.scrollIntoView({ block: 'center' }));
  await h.click('logger-discard', 700);
  await h.shot('discard-dialog');
  await h.click('confirm-cancel', 300);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await h.click('logger-discard', 600);
  const an = await page.evaluate(() => getComputedStyle(document.querySelector('.cf-card')).animationName);
  expect(an === 'none', 'reduced motion: no entrance animation (' + an + ')');
  await h.click('confirm-cancel', 300);
  await page.browserContext().close();
}

// ===================================================== iPhone, light
{
  const page = await openPage(iphone, 'light');
  const h = helpers(page, 'light-');
  await startWorkout(page, h);
  await page.evaluate(() => document.querySelector('[data-testid="logger-discard"]')?.scrollIntoView({ block: 'center' }));
  await h.shot('logger');
  await h.click('logger-discard', 700);
  await h.shot('discard-dialog');
  await h.click('confirm-cancel', 300);
  await h.go('/train?tab=history', 900);
  const href = await page.evaluate(() => document.querySelector('a[href*="/train/workout/"]').getAttribute('href'));
  await h.go(href.replace('/hybrd', ''), 1000);
  await h.clickText('Delete', 800);
  await h.shot('delete-activity-dialog');
  await h.click('confirm-cancel', 300);
  await page.browserContext().close();
}

await browser.close();
const real = errs.filter((e) => !/ResizeObserver|Failed to fetch|NetworkError|tile|maplibre|WebGL/i.test(e));
expect(real.length === 0, 'no page errors / native dialogs (' + real.slice(0, 3).join(' | ') + ')');
console.log(fails ? fails + ' FAILED' : 'ALL CONFIRM CHECKS PASSED');
process.exit(fails ? 1 : 0);
