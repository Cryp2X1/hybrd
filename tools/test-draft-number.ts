// Profile › About you numeric fields (Age, Height, Weight): the field can be cleared completely and retyped.
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-draft-number.ts
import { readFileSync } from 'node:fs';
import { blurOutcome, commitValue, draftMatchesValue, parseDraft, sanitizeDraft } from '../src/lib/draftNumber.ts';

let failed = 0, n = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { n++; if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok', name); };
const AGE = { integer: true, min: 1, max: 119 };
const HIN = { min: 20, max: 108, decimals: 1 };
const WLB = { min: 40, max: 1100, decimals: 1 };

function edit(start: string, steps: string[], rules: { integer?: boolean; min: number; max: number; decimals?: number }) {
  let draft = start, stored: number | null = commitValue(start, rules);
  for (const s of steps) { draft = sanitizeDraft(s, rules); const c = commitValue(draft, rules); if (c != null) stored = c; }
  return { draft, stored };
}

let r = edit('34', ['3', ''], AGE);
check('Age can be cleared to empty', r.draft === '', r);
check('Age: clearing does not overwrite the stored age with empty', r.stored === 3, r);
r = edit('34', ['3', '', '3', '32'], AGE);
check('Age: retype 32 after clearing', r.draft === '32' && r.stored === 32, r);
check('Age: letters are ignored', sanitizeDraft('3a2', AGE) === '32');
check('Age: decimal point ignored', sanitizeDraft('3.5', AGE) === '35');
check('Age: 120 out of range is not committed', commitValue('120', AGE) === null);
check('Age: 0 is not committed', commitValue('0', AGE) === null);
check('Age: empty parses to null', parseDraft('') === null && parseDraft('.') === null);

let b = blurOutcome('', '34', AGE);
check('Age blur empty → restore last valid', b.draft === '34' && b.restored && b.commit === null, b);
b = blurOutcome('120', '34', AGE);
check('Age blur out of range → restore last valid', b.draft === '34' && b.restored, b);
b = blurOutcome('32', '34', AGE);
check('Age blur valid → commit 32', b.commit === 32 && !b.restored, b);

let w = edit('165.3', ['165.', '165', '16', '1', ''], WLB);
check('Weight can be cleared to empty', w.draft === '', w);
check('Weight: "172." stays while typing the decimal', sanitizeDraft('172.', WLB) === '172.');
w = edit('165.3', ['', '1', '17', '172', '172.', '172.5'], WLB);
check('Weight: retype 172.5 after clearing', w.draft === '172.5' && w.stored === 172.5, w);
check('Weight: comma keypad → dot', sanitizeDraft('172,5', WLB) === '172.5');
check('Weight: only one decimal point', sanitizeDraft('17.2.5', WLB) === '17.2');
check('Weight: one decimal kept', sanitizeDraft('17.25', WLB) === '17.2');
b = blurOutcome('', '165.3', WLB);
check('Weight blur empty → restore 165.3', b.draft === '165.3' && b.restored, b);

let h = edit('69', ['6', ''], HIN);
check('Height can be cleared to empty', h.draft === '', h);
h = edit('69', ['', '7', '71'], HIN);
check('Height: retype 71 after clearing', h.draft === '71' && h.stored === 71, h);
check('Height: partial "6" (below 20 in) not committed', commitValue('6', HIN) === null);

check('sync: "165." matches stored 165', draftMatchesValue('165.', 165));
check('sync: "" does not match stored 165 (external update replaces a cleared draft)', !draftMatchesValue('', 165));
check('sync: "69" does not match 175.3 after in→cm switch', !draftMatchesValue('69', 175.3));
check('sync: rounded display 165.3 matches 165.34', draftMatchesValue('165.34', 165.3));

const settings = readFileSync(new URL('../src/pages/Settings.tsx', import.meta.url), 'utf8');
check('Profile Age no longer ignores empty input', !settings.includes("if (v > 0 && v < 120) setProfile({ age: v })"));
check('Profile Age/Height/Weight use DraftNumberInput', (settings.match(/<DraftNumberInput /g) || []).length === 3);
check('Profile Height/Weight no longer uncontrolled defaultValue', !/testid="set-(height|weight)"/.test(settings.split('Height ({imp')[0]) && !settings.split('About you')[1].split('Activity level')[0].includes('defaultValue'));
const comp = readFileSync(new URL('../src/components/DraftNumber.tsx', import.meta.url), 'utf8');
check('Draft input uses type=text with inputMode (no iOS type=number quirks)', comp.includes('type="text"') && comp.includes('inputMode={inputMode}'));

console.log((n - failed) + '/' + n + ' passed');
if (failed) process.exit(1);
