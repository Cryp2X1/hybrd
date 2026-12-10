// In-app confirm dialog: no raw confirm() left, wording helpers, ghost-tap guard, tokens + contrast, wiring.
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-confirm.ts
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { askConfirm, GHOST_MS, isGhostTap, countFact, durationFact, compactFacts, registerConfirm, useConfirm } from '../src/lib/confirm.ts';

let failed = 0, n = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { n++; if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok  ', name); };
const read = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const walk = (d: string): string[] => readdirSync(new URL('../' + d, import.meta.url)).flatMap((f) => { const p = d + '/' + f; return statSync(new URL('../' + p, import.meta.url)).isDirectory() ? walk(p) : [p]; });
const files = walk('src').filter((f) => /\.(ts|tsx)$/.test(f));

// ---------- nothing native left
const raw = files.filter((f) => f !== 'src/lib/confirm.ts').flatMap((f) => read(f).split('\n').map((l, i) => ({ f, i: i + 1, l })).filter((x) => /(^|[^A-Za-z0-9_.])(window\.)?confirm\s*\(/.test(x.l.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, ''))));
check('no raw confirm( / window.confirm in src (besides the helper file)', raw.length === 0, raw.slice(0, 5));
check('no alert( in src', files.every((f) => !/(^|[^A-Za-z0-9_.])(window\.)?alert\s*\(/.test(read(f))));
const asks = files.flatMap((f) => { const s = read(f); return [...s.matchAll(/askConfirm\(\{/g)].map((m) => ({ f, chunk: s.slice(m.index!, m.index! + 1400) })); });
check('at least 30 askConfirm call sites', asks.length >= 30, asks.length);
check('every dialog has a title and a verb-noun confirm label (never OK/Yes)', asks.every((a) => /title:/.test(a.chunk) && /confirmLabel:\s*[^,]+/.test(a.chunk) && !/confirmLabel:\s*'(OK|Ok|Yes)'/.test(a.chunk)));
check('Logger Discard asks first, then clears the draft', /askConfirm\(\{[\s\S]{0,700}title: 'Discard this workout\?'/.test(read('src/pages/Logger.tsx')) && /if \(ok\) \{ localStorage\.removeItem\(KEY\); nav\('\/train'\); \}/.test(read('src/pages/Logger.tsx')));
check('Logger Discard button: trash icon, no longer the old red-fill block', /<Icon name="trash" size=\{18\} \/>Discard/.test(read('src/pages/Logger.tsx')));
check('WorkoutDetail delete asks first and only then removes', /const ok = await askConfirm[\s\S]{0,900}if \(!ok\) return;[\s\S]{0,300}remove\('workouts'/.test(read('src/pages/WorkoutDetail.tsx')));
check('Record discard asks (Keep recording / Discard activity)', /Discard activity/.test(read('src/pages/Record.tsx')) && /Keep recording/.test(read('src/pages/Record.tsx')));
check('Gallery delete uses the shared dialog (old sheet removed)', /askDelete/.test(read('src/pages/Gallery.tsx')) && !/setConfirm\(/.test(read('src/pages/Gallery.tsx')) && read('src/pages/Gallery.tsx').includes("testid: 'g-confirm-delete'"));
check('"Tap again to delete" patterns replaced', !/Tap again to delete/.test(read('src/pages/Coach.tsx') + read('src/pages/WeightLoss.tsx')));
check('caution tone used for non-destructive questions (unfriend, leave group, restrict, reset demo)', ['src/components/Social.tsx', 'src/pages/Messages.tsx', 'src/components/Safety.tsx', 'src/pages/Safety.tsx'].every((f) => /tone: 'caution'/.test(read(f))));
check('provider mounted in main.tsx', /<ConfirmProvider>/.test(read('src/main.tsx')));

// ---------- helper behaviour
check('askConfirm without a provider resolves false (never proceeds by accident)', (await askConfirm({ title: 't', confirmLabel: 'x' })) === false);
{
  const seen: unknown[] = []; registerConfirm((o) => { seen.push(o); return Promise.resolve(true); });
  const r = await useConfirm()({ title: 'Delete?', confirmLabel: 'Delete it', tone: 'danger' });
  check('useConfirm() returns the same promise helper; true only when the provider says so', r === true && seen.length === 1);
  registerConfirm(null);
}
check('ghost-tap guard window is 280 ms', GHOST_MS === 280);
check('taps at 0 / 100 / 279 ms are ghosts, 280+ are real', isGhostTap(1000, 1000) && isGhostTap(1000, 1100) && isGhostTap(1000, 1279) && !isGhostTap(1000, 1280) && !isGhostTap(1000, 2000));
check('facts helpers', countFact(1, 'exercise') === '1 exercise' && countFact(3, 'exercise') === '3 exercises' && countFact(0, 'exercise') === '' && durationFact(2520) === '42 min' && durationFact(3725) === '1 h 02 min' && durationFact(45) === '45 sec' && durationFact(0) === '');
check('compactFacts drops empty values', JSON.stringify(compactFacts(['a', '', false, null, undefined, 'b'])) === '["a","b"]');

// ---------- dialog markup / behaviour wiring (source level; the browser test covers the rest)
const dlg = read('src/components/ConfirmDialog.tsx');
check('role="alertdialog", aria-modal, labelledby + describedby', ['role="alertdialog"', 'aria-modal="true"', 'aria-labelledby', 'aria-describedby'].every((x) => dlg.includes(x)));
check('Cancel gets the focus; focus is restored; Escape + Tab trap', /cancelRef\.current\?\.focus/.test(dlg) && /prev\.focus/.test(dlg) && /e\.key === 'Escape'/.test(dlg) && /e\.key === 'Tab'/.test(dlg));
check('backdrop tap cancels, all taps go through the ghost guard', /e\.target === e\.currentTarget/.test(dlg) && /isGhostTap\(openedAt\.current/.test(dlg));
check('light haptic where supported', /navigator\.vibrate/.test(dlg));
check('route change cancels the question', /loc\.key/.test(dlg));
const css = read('src/confirm.css');
check('reduced motion respected', /prefers-reduced-motion: reduce\) \{[^}]*animation: none/.test(css));
check('safe areas + blur + dim backdrop', /--sat/.test(css) && /--sab/.test(css) && /backdrop-filter: blur/.test(css) && /var\(--scrim\)/.test(css));
check('dialog CSS uses tokens only (no hex colours)', !/#[0-9a-fA-F]{3,8}\b/.test(css));
check('dialog sits above every viewer (z-index ≥ 3000)', /z-index: 3000/.test(css));

// ---------- tokens + contrast
const styles = read('src/styles.css');
const block = (sel: string) => { const i = styles.indexOf(sel); return styles.slice(i, styles.indexOf('}', i)); };
const dark = block(':root, [data-theme="dark"]'), light = block('[data-theme="light"] {');
const tok = (b: string, k: string) => (b.match(new RegExp('--' + k + ':\\s*(#[0-9a-fA-F]{6})')) || [])[1];
const lum = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
for (const [name, b] of [['dark', dark], ['light', light]] as const) {
  check(name + ': danger + caution tokens defined', ['danger-fill', 'danger-fg', 'danger-soft', 'danger-line', 'caution-t', 'caution-fill', 'caution-fg', 'caution-soft', 'caution-line'].every((k) => new RegExp('--' + k + ':').test(b)));
  check(name + ': white on red button ≥ 4.5:1', ratio(tok(b, 'danger-fill')!, tok(b, 'danger-fg')!) >= 4.5, ratio(tok(b, 'danger-fill')!, tok(b, 'danger-fg')!));
  check(name + ': dark text on amber button ≥ 7:1', ratio(tok(b, 'caution-fill')!, tok(b, 'caution-fg')!) >= 7, ratio(tok(b, 'caution-fill')!, tok(b, 'caution-fg')!));
  check(name + ': red text on the dialog surface ≥ 4.5:1', ratio(tok(b, 'bad-t')!, tok(b, 'sheet')!) >= 4.5, ratio(tok(b, 'bad-t')!, tok(b, 'sheet')!));
  check(name + ': amber text on the dialog surface ≥ 4.5:1', ratio(tok(b, 'caution-t')!, tok(b, 'sheet')!) >= 4.5, ratio(tok(b, 'caution-t')!, tok(b, 'sheet')!));
  check(name + ': title / body text on the surface ≥ 7:1', ratio(tok(b, 'fg')!, tok(b, 'sheet')!) >= 7 && ratio(tok(b, 'fg2')!, tok(b, 'sheet')!) >= 7);
}
check('.btn.danger is one outlined-danger style (transparent, red border, soft hover, filled on press)', /\.btn\.danger \{ background: transparent;[^}]*border: 1\.5px solid var\(--danger-line\)/.test(styles) && /\.btn\.danger:active \{ background: var\(--danger-fill\)/.test(styles));
check('Icon "alert" exists', /alert: '/.test(read('src/components/Icon.tsx')));
check('build tag (confirm or a later build)', /APP_BUILD = '2026\.1[2-9]\.\d\d-[a-z]+'/.test(read('src/lib/version.ts')));

console.log('\n' + (n - failed) + '/' + n + ' passed');
if (failed) process.exit(1);
