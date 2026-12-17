// Help Center previews + layout checks (local preview build, Local mode, staff demo). Usage: node shoot-help.mjs [PORT]
import puppeteer from 'puppeteer-core';
const PORT = process.argv[2] || '4231';
const BASE = 'http://localhost:' + PORT + '/hybrd/';
const OUT = '/workspace/hybrd-previews/';
const ONLY = process.env.ONLY || 'all';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fails = [];
const check = (c, m) => { if (!c) { fails.push(m); console.log('FAIL', m); } else console.log('ok', m); };
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const ctx = await browser.createBrowserContext();
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
async function newPage(phone, w, h, c = ctx) {
  const p = await c.newPage();
  p.on('pageerror', (e) => fails.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|status of 404/.test(m.text())) fails.push('console: ' + m.text().slice(0, 200)); });
  await p.emulateTimezone('America/New_York');
  if (phone) await p.setUserAgent(IPHONE_UA);
  await p.setViewport(phone ? { width: w, height: h, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { width: w, height: h, deviceScaleFactor: 1 });
  return p;
}
const clickText = async (p, txt, sel = 'button, a') => {
  const ok = await p.evaluate((t, s) => { const el = [...document.querySelectorAll(s)].find((e) => e.textContent.trim().includes(t) && (e.offsetParent !== null || e.getClientRects().length)); if (el) { el.click(); return true; } return false; }, txt, sel);
  if (!ok) throw new Error('no element with text ' + txt); await sleep(380);
};
const click = async (p, sel) => { const ok = await p.evaluate((s) => { const el = [...document.querySelectorAll(s)].find((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none'); if (el) { el.click(); return true; } return false; }, sel); if (!ok) throw new Error('no ' + sel); await sleep(450); };
const setVal = async (p, sel, v) => { const ok = await p.evaluate((s, v) => { const i = document.querySelector(s); if (!i) return false; const proto = i.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : i.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return true; }, sel, v); if (!ok) throw new Error('no ' + sel); await sleep(250); };
const go = async (p, path) => { await p.evaluate((x) => { history.pushState({}, '', x); dispatchEvent(new PopStateEvent('popstate')); }, '/hybrd' + path); await sleep(1000); await p.evaluate(() => scrollTo(0, 0)); };
const shot = async (p, name) => { await sleep(500);
  const want = /-light/.test(name) ? 'light' : /-dark/.test(name) ? 'dark' : null;
  const got = await p.evaluate(() => document.documentElement.dataset.theme);
  if (want) check(got === want, name + ': theme is ' + got); await p.evaluate(() => { let st = document.getElementById('shot-css'); if (!st) { st = document.createElement('style'); st.id = 'shot-css'; document.head.appendChild(st); } st.textContent = '.toast{display:none!important} *{caret-color:transparent!important}'; }); await p.screenshot({ path: OUT + name + '.png' }); console.log('shot', name); };
// Theme follows the profile, so switch it the way a person would: Settings › Appearance.
// Other open pages in the same browser profile can sync their saved theme back, so close them first (fresh context per page).
let ctxN = 0;
const theme = async (p, t) => {
  await go(p, '/settings/appearance'); await click(p, '[data-testid="theme-' + t + '"]'); await sleep(600);
  const got = await p.evaluate(() => document.documentElement.dataset.theme);
  if (got !== t) { fails.push('theme ' + t + ' did not apply (got ' + got + ')'); console.log('FAIL theme', t, got); }
  return got;
};
const fresh = async (phone, w, h) => { const c = await browser.createBrowserContext(); return newPage(phone, w, h, c); };

// ---------- onboarding (Local mode) ----------
const p = await newPage(true, 390, 844);
await p.goto(BASE, { waitUntil: 'networkidle0' }); await sleep(700);
await p.evaluate(() => ['agree-terms', 'consent-location', 'consent-health'].forEach((t) => { const el = document.querySelector('[data-testid="' + t + '"]'); if (el && !el.checked) el.click(); }));
await clickText(p, 'Get started');
await p.type('input[autocomplete="given-name"]', 'José');
await clickText(p, 'Continue'); await clickText(p, 'Continue'); await clickText(p, 'Continue');
await clickText(p, 'HYROX'); await clickText(p, 'Running'); await clickText(p, 'Calisthenics');
await clickText(p, 'Continue');
await clickText(p, 'Explore with sample data first');
await sleep(1500);
await theme(p, 'dark');

// ---------- user flow on a phone ----------
await go(p, '/');
check(await p.$('[data-testid="help-btn-top"]').then(Boolean), 'phone: Help button in top bar');
const tb = await p.evaluate(() => { const vw = innerWidth; const items = [...document.querySelectorAll('.topbar > *')].filter((e) => e.getClientRects().length && getComputedStyle(e).display !== 'none'); return { vw, maxRight: Math.max(...items.map((e) => e.getBoundingClientRect().right)), sw: document.documentElement.scrollWidth }; });
check(tb.maxRight <= tb.vw + 0.5 && tb.sw <= tb.vw + 1, 'phone 390: top bar fits (' + JSON.stringify(tb) + ')');
await shot(p, 'help-entry-home-phone-dark');
await click(p, '[data-testid="help-btn-top"]');
await p.waitForSelector('[data-testid="help-home"]');
await shot(p, 'help-center-empty-phone-dark');
await click(p, '[data-testid="help-new"]');
await click(p, '[data-testid="help-topic-gps"]');
await setVal(p, '[data-testid="help-first-message"]', 'My route map is empty after this morning’s 10K run. Distance and time saved, but the map shows no line. iPhone, HYBRD added to Home Screen.');
await shot(p, 'help-new-chat-phone-dark');
await click(p, '[data-testid="help-start"]');
await p.waitForSelector('[data-testid="help-created"]');
const code1 = await p.$eval('[data-testid="help-ticket-code"]', (e) => e.textContent);
check(/^HYB-\d{6}$/.test(code1), 'new ticket number shown: ' + code1);
await shot(p, 'help-chat-new-ticket-phone-dark');
await click(p, '[data-testid="help-back"]');
await click(p, '[data-testid="help-new"]');
await click(p, '[data-testid="help-topic-account"]');
await setVal(p, '[data-testid="help-first-message"]', 'Can my wife and I share one HYBRD account across an iPhone and an Android phone?');
await click(p, '[data-testid="help-start"]');
await p.waitForSelector('[data-testid="help-created"]');
const code2 = await p.$eval('[data-testid="help-ticket-code"]', (e) => e.textContent);
check(code2 !== code1, 'second chat gets a different number: ' + code2);
await click(p, '[data-testid="help-close"]');

// ---------- staff (desktop) ----------
const s = await newPage(false, 1440, 900);
await s.goto(BASE + 'admin/', { waitUntil: 'networkidle0' }); await sleep(900);
await s.evaluate(() => localStorage.setItem('hybrd:theme', 'dark'));
await setVal(s, '[data-testid="adm-email"]', 'moderator@demo.hybrd'); await setVal(s, '[data-testid="adm-password"]', 'hybrd-mod');
await click(s, '[data-testid="adm-signin"]'); await sleep(1200);
await s.goto(BASE + 'admin/help', { waitUntil: 'networkidle0' }); await sleep(1200);
check(await s.$('[data-testid="adm-help-' + code1 + '"]').then(Boolean), 'staff list shows ' + code1);
await shot(s, 'help-staff-list-desktop-dark');
await setVal(s, '[data-testid="adm-help-search"]', code2.toLowerCase().replace('-', ''));
await s.evaluate(() => document.querySelector('[data-testid="adm-help-search"]').form.requestSubmit()); await sleep(900);
const nres = await s.$$eval('.ahc-line', (l) => l.length);
check(nres === 1 && await s.$('[data-testid="adm-help-' + code2 + '"]').then(Boolean), 'search by ticket number finds one');
await s.goto(BASE + 'admin/help', { waitUntil: 'networkidle0' }); await sleep(900);
await click(s, '[data-testid="adm-help-' + code1 + '"]'); await sleep(900);
await setVal(s, '[data-testid="adm-help-reply"]', 'Thanks José! Sorry about the missing map. Was Low Power Mode on during the run? If you can, send a screenshot of the activity screen and we’ll take a look.');
await click(s, '[data-testid="adm-help-send"]'); await sleep(900);
await click(s, '[data-testid="adm-help-mode-note"]');
await setVal(s, '[data-testid="adm-help-reply"]', 'Likely the iOS standalone GPS pause when the screen dims. Check Record logs for gaps.');
await click(s, '[data-testid="adm-help-send"]'); await sleep(900);
await click(s, '[data-testid="adm-help-mode-reply"]');
const st1 = await s.evaluate(() => document.querySelector('[data-testid="adm-help-status-in_progress"]').className);
check(/on/.test(st1), 'first reply moved ticket to In progress');
await shot(s, 'help-staff-ticket-desktop-dark');
await s.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); await s.reload({ waitUntil: 'networkidle0' }); await sleep(1000);
const ov = await s.evaluate(() => document.documentElement.scrollWidth - innerWidth);
check(ov <= 1, 'staff ticket on phone: no horizontal overflow (' + ov + ')');
console.log('DBG', await s.evaluate(() => [...document.querySelectorAll('.adm-status-btns button')].map((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return e.textContent + '@' + Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.width) + 'x' + Math.round(r.height) + ',' + cs.display + ',' + cs.visibility + ',' + cs.opacity; }).join(' | ') + ' grid=' + getComputedStyle(document.querySelector('.adm-status-btns')).gridTemplateColumns + ' vw=' + innerWidth + ' dpr=' + devicePixelRatio));
console.log('DBGVP', await s.evaluate(() => JSON.stringify({ iw: innerWidth, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, vv: visualViewport.width, scale: visualViewport.scale, ow: outerWidth })));
await shot(s, 'help-staff-ticket-phone-dark');
await s.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 }); await s.reload({ waitUntil: 'networkidle0' }); await sleep(800);

// ---------- user sees the reply ----------
await p.bringToFront(); await sleep(1200);
const dot = await p.$('[data-testid="help-dot-top"]').then(Boolean);
check(dot, 'unread dot on the phone Help button after a staff reply');
await click(p, '[data-testid="help-btn-top"]'); await p.waitForSelector('[data-testid="help-home"]'); await sleep(500);
await shot(p, 'help-my-tickets-phone-dark');
await click(p, '[data-testid="help-ticket-' + code1 + '"]'); await sleep(900);
const txt = await p.$eval('[data-testid="help-thread"]', (e) => e.innerText);
check(/Low Power Mode/.test(txt) && !/iOS standalone GPS pause/.test(txt), 'user sees staff reply, not the internal note');
await setVal(p, '[data-testid="help-message"]', 'Low Power Mode was off. Screenshot coming in a sec.');
await shot(p, 'help-chat-staff-reply-phone-dark');
await click(p, '[data-testid="help-close"]');

// ---------- light theme ----------
await theme(p, 'light');
await go(p, '/');
await shot(p, 'help-entry-home-phone-light');
await click(p, '[data-testid="help-btn-top"]'); await p.waitForSelector('[data-testid="help-home"]'); await sleep(400);
await click(p, '[data-testid="help-ticket-' + code1 + '"]'); await sleep(900);
await shot(p, 'help-chat-staff-reply-phone-light');
await click(p, '[data-testid="help-close"]');
// Staff console follows the device theme; close the phone page first so it can't sync its theme back.
await p.close();
await s.reload({ waitUntil: 'networkidle0' }); await sleep(900);
await s.goto(BASE + 'admin/help', { waitUntil: 'networkidle0' }); await sleep(1000);
await shot(s, 'help-staff-list-desktop-light');
await click(s, '[data-testid="adm-help-' + code1 + '"]'); await sleep(900);
await shot(s, 'help-staff-ticket-desktop-light');

// ---------- desktop app ----------
await s.close();
const d = await newPage(false, 1280, 720);
await d.goto(BASE, { waitUntil: 'networkidle0' }); await sleep(900);
await theme(d, 'dark');
await go(d, '/');
await shot(d, 'help-entry-home-desktop-dark-1280x720');
await click(d, '[data-testid="help-btn-desk"]'); await d.waitForSelector('[data-testid="help-home"]'); await sleep(400);
await shot(d, 'help-center-desktop-dark-1280x720');
await click(d, '[data-testid="help-ticket-' + code1 + '"]'); await sleep(900);
await shot(d, 'help-chat-desktop-dark-1280x720');
await click(d, '[data-testid="help-close"]');
await theme(d, 'light'); await go(d, '/');
await shot(d, 'help-entry-home-desktop-light-1280x720');
await click(d, '[data-testid="help-btn-desk"]'); await d.waitForSelector('[data-testid="help-home"]'); await sleep(400);
await shot(d, 'help-center-desktop-light-1280x720');
await click(d, '[data-testid="help-close"]');

await d.close();

// ---------- layout matrix ----------
const sections = ['/', '/social', '/messages', '/coach', '/train', '/challenges', '/record', '/timers', '/fuel', '/mind', '/burn', '/progress', '/settings', '/me', '/score', '/train/log', '/fuel/add', '/settings/help', '/help/report-problem', '/help/requests', '/fuel/weight-loss', '/mind/help', '/me/gallery', '/legal', '/messages/new'];
const measure = (pg) => pg.evaluate(() => {
  const vw = document.documentElement.clientWidth, vh = innerHeight;
  const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); if (!r.width || !r.height || getComputedStyle(el).display === 'none' || getComputedStyle(el).visibility === 'hidden') return false; if (r.right > vw + 1 || r.left < -1 || r.bottom > vh + 1 || r.top < -1) return false; const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!top && (el === top || el.contains(top)); };
  const nav = document.querySelector('.side-nav'); const side = nav && getComputedStyle(nav).display !== 'none';
  const res = { overflow: document.documentElement.scrollWidth - vw, side };
  if (side) {
    res.sideHelp = visible(document.querySelector('[data-testid="help-btn-side"]'));
    res.deskHelp = visible(document.querySelector('[data-testid="help-btn-desk"]'));
    res.cta = visible(nav.querySelector('.side-cta')); res.footRow = (() => { const a = nav.querySelector('.mode-chip')?.getBoundingClientRect(), b = nav.querySelector('[data-testid="help-btn-side"]')?.getBoundingClientRect(); return !!a && !!b && Math.abs((a.top + a.height / 2) - (b.top + b.height / 2)) < 4; })(); res.foot = (() => { const r = nav.querySelector('.side-foot').getBoundingClientRect(); return r.bottom <= vh + 1; })();
    res.navScroll = nav.scrollHeight - nav.clientHeight;
  } else {
    res.topHelp = visible(document.querySelector('[data-testid="help-btn-top"]'));
    const items = [...document.querySelectorAll('.topbar > *')].filter((e) => e.getClientRects().length && getComputedStyle(e).display !== 'none');
    res.topRight = items.length ? Math.round(Math.max(...items.map((e) => e.getBoundingClientRect().right))) : 0; res.vw = vw;
    const bn = document.querySelector('.bottom-nav'); res.bottomNav = bn ? getComputedStyle(bn).display : 'none';
  }
  return res;
});
const sizes = [['phone', 390, 844], ['phone', 412, 915], ['phone', 430, 932], ['phone', 360, 780], ['desk', 1280, 720], ['desk', 1440, 900], ['desk', 1024, 768], ['desk', 1280, 600]];
const summary = [];
for (const [kind, w, h] of sizes) {
  for (const th of ['dark', 'light']) {
    const pg = await newPage(kind === 'phone', w, h);
    await pg.goto(BASE, { waitUntil: 'networkidle0' }); await sleep(600);
    await theme(pg, th);
    for (const path of sections) {
      await go(pg, path);
      const m = await measure(pg);
      const tag = kind + ' ' + w + 'x' + h + ' ' + th + ' ' + path;
      if (m.overflow > 1) check(false, tag + ': horizontal overflow ' + m.overflow);
      if (m.side) {
        if (!m.sideHelp) check(false, tag + ': sidebar Help not visible');
        if (!m.cta) check(false, tag + ': Log a workout not visible');
        if (!m.footRow) check(false, tag + ': sidebar Help wrapped to its own row');
        if (!m.foot && h > 600) check(false, tag + ': sidebar footer cut off');
        if (!m.deskHelp && !path.startsWith('/messages') && path !== '/record') check(false, tag + ': top-right Help not visible');
        summary.push([tag, 'navScroll=' + m.navScroll, 'foot=' + m.foot].join(' '));
      } else {
        if (!m.topHelp && path !== '/record') check(false, tag + ': top bar Help not visible');
        if (m.topRight > m.vw + 0.5) check(false, tag + ': top bar wider than screen ' + m.topRight);
        if (path === '/record') summary.push(tag + ' topHelp=' + m.topHelp);
      }
    }
    // panel fits
    await go(pg, '/');
    if (kind === 'phone') await click(pg, '[data-testid="help-btn-top"]'); else await click(pg, '[data-testid="help-btn-desk"]');
    await pg.waitForSelector('[data-testid="help-home"]'); await sleep(300);
    await click(pg, '[data-testid="help-ticket-' + code1 + '"]'); await sleep(700);
    const pm = await pg.evaluate(() => { const vh = innerHeight, vw = innerWidth; const r = (s) => document.querySelector(s)?.getBoundingClientRect(); const pnl = r('.hc-panel'), head = r('.hc-head'), foot = r('.hc-foot'); return { vw, vh, panel: pnl && [Math.round(pnl.left), Math.round(pnl.right), Math.round(pnl.bottom)], head: head && Math.round(head.top), foot: foot && Math.round(foot.bottom) }; });
    const okp = pm.panel && pm.panel[1] <= pm.vw + 1 && pm.panel[0] >= -1 && pm.head >= 0 && pm.foot <= pm.vh + 1;
    check(okp, kind + ' ' + w + 'x' + h + ' ' + th + ': Help panel + composer fit ' + JSON.stringify(pm));
    if (w === 412 || w === 430 || w === 1440 || w === 1024) await shot(pg, 'help-chat-' + kind + '-' + th + '-' + w + 'x' + h);
    await pg.close(); // closed before the next theme, so it can't sync its theme back
  }
}
console.log(summary.filter((x) => /record|navScroll=[1-9]/.test(x)).slice(0, 40).join('\n'));
console.log(fails.length ? 'FAILURES ' + fails.length + '\n' + fails.join('\n') : 'ALL CHECKS PASSED');
await browser.close();
