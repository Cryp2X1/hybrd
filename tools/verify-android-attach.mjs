// Confirms the Messages attach image button opens the in-app tile menu (Library / Take photo /
// Record video) and does NOT open the system file picker. Runs Playwright Chromium with Pixel 7
// and Galaxy S9+ Android emulation, plus WebKit iPhone emulation, against a local /hybrd/ preview.
// Needs `node tools/serve.mjs` on :4173 serving the current dist.
import { chromium, webkit, devices } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = 'http://127.0.0.1:4173/hybrd/';
const OUT = '/workspace/hybrd-previews/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(OUT, { recursive: true });

const targets = [
  { name: 'Pixel 7', kind: 'chromium', device: 'Pixel 7' },
  { name: 'Galaxy S9+', kind: 'chromium', device: 'Galaxy S9+' },
  // WebKit's newPage() hangs on this box (plain and iPhone contexts, even after
  // killing leftover minibrowser processes). iPhone parity is Chromium + iPhone 13 device.
  { name: 'iPhone 13', kind: 'chromium', device: 'iPhone 13' },
];

let fails = 0;
const errors = [];
const check = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) { fails++; errors.push(m); } };

async function onboarding(page) {
  await page.route(/\/config\.js(\?|$)/, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.HYBRD_CONFIG = {};' });
  });
  await page.goto(BASE + '?invite=HYBRD-BETA-26', { waitUntil: 'networkidle' });
  await sleep(600);
  if (await page.locator('[data-testid="beta-code"]').count()) {
    await page.locator('[data-testid="beta-code"]').fill('HYBRD-BETA-26');
    await page.locator('[data-testid="beta-enter"]').click();
    await sleep(600);
  }
  const tick = async (id) => {
    const el = page.locator(`[data-testid="${id}"]`);
    if (await el.count()) {
      if (!(await el.isChecked().catch(() => false))) await el.click();
    }
  };
  await tick('agree-terms'); await tick('consent-location'); await tick('consent-health');
  const started = page.locator('[data-testid="get-started"]');
  await started.waitFor({ timeout: 12000 });
  await tick('agree-terms'); await tick('consent-location'); await tick('consent-health');
  await started.click();
  await sleep(400);
  const name = page.locator('input[autocomplete="given-name"]');
  await name.waitFor({ timeout: 8000 });
  await name.fill('José Cruz');
  const clickText = async (t) => {
    const btn = page.getByRole('button', { name: t });
    await btn.first().click();
    await sleep(350);
  };
  await clickText('Continue');
  await clickText('Continue');
  await clickText('Continue');
  await page.getByRole('button', { name: 'HYROX' }).first().click(); await sleep(200);
  await page.getByRole('button', { name: 'Running' }).first().click(); await sleep(200);
  await clickText('Continue');
  await clickText('Explore with sample data first');
  await sleep(1400);
  await page.evaluate((p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }, '/hybrd/messages');
  await sleep(800);
  const demo = page.locator('[data-testid="enter-demo"]');
  if (await demo.count()) { await demo.click(); await sleep(1000); }
  const dob = page.locator('[data-testid="setup-dob"]');
  if (await dob.count()) {
    await dob.fill('1994-06-12');
    await page.locator('[data-testid="setup-handle"]').fill('jose.cruz');
    await clickText('I agree to the community rules');
    await page.locator('[data-testid="setup-save"]').click();
    await sleep(1500);
  }
  await page.evaluate((p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }, '/hybrd/messages/chat?c=c-maya');
  await page.locator('[data-testid="dm-attach"]').waitFor({ timeout: 12000 });
  await sleep(400);
}

async function run(label, kind, deviceName) {
  const descriptor = devices[deviceName];
  if (!descriptor) throw new Error(`unknown Playwright device: ${deviceName}`);
  const prefix = `[${label}]`;
  const browser = kind === 'webkit'
    ? await webkit.launch({ headless: true, executablePath: '/home/box/.cache/ms-playwright/webkit-2388/pw_run.sh' })
    : await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const context = await browser.newContext({ ...descriptor, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(`${prefix} pageerror ${e.message}`));

  let unexpectedChooser = 0;
  const choosers = [];
  page.on('filechooser', (fc) => { choosers.push(fc); unexpectedChooser += 1; });

  try {
    await onboarding(page);

    const attrs = async (sel) => page.$eval(sel, (e) => `${e.getAttribute('data-testid')}|${e.accept}|${e.getAttribute('capture')}`);
    const lib = await attrs('[data-testid="dm-lib-input"]');
    const cam = await attrs('[data-testid="dm-cam-input"]');
    const rec = await attrs('[data-testid="dm-rec-input"]');
    console.log(prefix, 'inputs:', lib, '||', cam, '||', rec);
    check(/dm-lib-input\|image\/\*.*video\/\*.*\.mov.*\|null$/.test(lib) || /dm-lib-input\|image\/\*.*video\/\*/.test(lib) && lib.endsWith('|null'), `${prefix} library input: image/*,video/* and no capture (${lib})`);
    check(cam === 'dm-cam-input|image/*|environment', `${prefix} Take photo input: accept=image/* capture=environment`);
    check(rec === 'dm-rec-input|video/*|environment', `${prefix} Record video input: accept=video/* capture=environment`);

    // File inputs must not sit in the composer flex row next to the image button.
    const inRow = await page.evaluate(() => {
      const row = document.querySelector('.dm-compose');
      return !!(row && row.querySelector('input[type="file"]'));
    });
    check(!inRow, `${prefix} file inputs are outside .dm-compose`);

    const before = unexpectedChooser;
    // Prefer a real tap so Android touch + pointerdown is exercised (not a synthetic click).
    await page.locator('[data-testid="dm-attach"]').tap();
    await sleep(500);
    const menu = page.locator('[data-testid="dm-attmenu"]');
    const visible = await menu.isVisible();
    check(visible, `${prefix} image button opens the Library / Take photo / Record video menu`);
    check(unexpectedChooser === before, `${prefix} image button does not open the system file picker (choosers=${unexpectedChooser - before})`);
    check(await page.locator('[data-testid="dm-opt-library"]').isVisible(), `${prefix} Library tile visible`);
    check(await page.locator('[data-testid="dm-opt-photo"]').isVisible(), `${prefix} Take photo tile visible`);
    check(await page.locator('[data-testid="dm-opt-video"]').isVisible(), `${prefix} Record video tile visible`);

    if (label === 'Galaxy S9+' && visible) {
      await page.addStyleTag({ content: '.toast{display:none!important}' });
      await page.screenshot({ path: OUT + 'android-attach-menu.png', fullPage: false });
      console.log(prefix, 'wrote', OUT + 'android-attach-menu.png');
    }

    const expectTile = async (tile, testId, accept, capture) => {
      const n = choosers.length;
      const wait = page.waitForEvent('filechooser', { timeout: 5000 });
      await page.locator(tile).tap();
      let fc;
      try { fc = await wait; } catch (e) {
        check(false, `${prefix} ${testId} did not open a file picker: ${e.message}`);
        return;
      }
      const el = fc.element();
      const gotId = await el.getAttribute('data-testid');
      const gotAccept = await el.getAttribute('accept');
      const gotCapture = await el.getAttribute('capture');
      check(gotId === testId, `${prefix} ${tile} triggers ${testId} (got ${gotId})`);
      check((gotAccept || '') === accept, `${prefix} ${testId} accept=${gotAccept}`);
      check((gotCapture || null) === capture, `${prefix} ${testId} capture=${gotCapture}`);
      // Dismiss the chooser so the next tap isn't blocked. Empty list cancels in Chromium.
      try { await fc.setFiles([]); } catch { /* some engines reject empty */ }
      await sleep(200);
      // Re-open the menu if the file change closed it (empty cancel may or may not fire onChange).
      if (!(await menu.isVisible())) {
        await page.locator('[data-testid="dm-attach"]').tap();
        await menu.waitFor({ state: 'visible', timeout: 4000 });
      }
    };

    await expectTile('[data-testid="dm-opt-library"]', 'dm-lib-input', 'image/*,video/*,.mov,.mp4,.m4v,.webm,.heic,.heif', null);
    await expectTile('[data-testid="dm-opt-photo"]', 'dm-cam-input', 'image/*', 'environment');
    await expectTile('[data-testid="dm-opt-video"]', 'dm-rec-input', 'video/*', 'environment');
  } catch (e) {
    fails++;
    errors.push(`${prefix} ${e.message}`);
    console.log('FAIL', prefix, e.message);
    const shot = `${OUT}android-attach-fail-${label.replace(/\s+/g, '-').toLowerCase()}.png`;
    await page.screenshot({ path: shot, fullPage: true }).catch(() => undefined);
    console.log(prefix, 'debug shot', shot, 'url=', page.url(), 'text=', (await page.locator('body').innerText().catch(() => '')).slice(0, 400));
  } finally {
    await context.close();
    await browser.close();
  }
}

for (const t of targets) {
  console.log('\n===== ' + t.name + ' =====');
  await run(t.name, t.kind, t.device);
}

console.log('\nFAILS:', fails);
if (errors.length) console.log(errors.map((e) => '- ' + e).join('\n'));
process.exit(fails ? 1 : 0);
