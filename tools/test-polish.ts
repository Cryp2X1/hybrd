// Visual polish & tactile press feedback checks:
// theme-token-only polish.css (zero raw hex), reduced-motion guards, GPU-only ripple cleanup, and main.tsx wiring.
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-polish.ts
import { readFileSync } from 'node:fs';

let failed = 0, n = 0;
const check = (name: string, cond: boolean, detail?: unknown) => {
  n++;
  if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); }
  else console.log('ok', name);
};
const src = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

const css = src('src/polish.css');
const fb = src('src/lib/pressFeedback.ts');
const main = src('src/main.tsx');

check('polish.css uses theme tokens only (no raw hex colours)', !/#[0-9a-f]{3,8}\b/i.test(css));
check('polish.css defines reduced-motion guard', /@media \(prefers-reduced-motion: reduce\)/.test(css));
check('polish.css disables ripples under reduced-motion', /\.hy-ripple-layer[\s\S]*display:\s*none\s*!important/.test(css));
check('polish.css defines hy-ripple keyframes', /@keyframes hy-ripple/.test(css));
check('polish.css applies tabular-nums to key numeric displays', /font-variant-numeric:\s*tabular-nums/.test(css));
check('polish.css guards hover lifts with @media (hover: hover)', /@media \(hover: hover\)/.test(css));

check('pressFeedback checks prefers-reduced-motion', /prefers-reduced-motion: reduce/.test(fb));
check('pressFeedback skips disabled and map controls', /aria-disabled/.test(fb) && /maplibregl-ctrl/.test(fb));
check('pressFeedback uses dedicated clipped .hy-ripple-layer (does not clip badges)', /hy-ripple-layer/.test(fb));
check('pressFeedback cleans up ripples on animationend and timeout', /animationend/.test(fb) && /setTimeout\(cleanup/.test(fb));
check('pressFeedback supports keyboard Enter/Space activation', /e\.key !== 'Enter'/.test(fb));

check('main.tsx imports polish.css after train-progress.css', /train-progress\.css['"];\s*import ['"]\.\/polish\.css['"];/.test(main));
check('main.tsx initializes press feedback once', /initPressFeedback\(\)/.test(main));

console.log('\n' + (n - failed) + '/' + n + ' passed');
if (failed) process.exit(1);
