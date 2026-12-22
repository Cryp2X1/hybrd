// Draft-string helpers for numeric fields (Profile › About you: Age, Height, Weight).
// The input shows a local string while the user edits, so the field can be cleared completely and retyped.
// Only complete, in-range numbers are committed; partial text ("", ".", "0") never overwrites the stored value.

export interface NumRules {
  /** Whole numbers only (Age). Decimals otherwise (Height, Weight). */
  integer?: boolean;
  min: number;
  max: number;
  /** Max digits after the decimal point kept while typing. */
  decimals?: number;
}

/** Clean up what the user typed: digits only for integers; digits + one "." (or "," from some keypads) for decimals. */
export function sanitizeDraft(raw: string, rules: NumRules): string {
  let s = String(raw ?? '');
  if (rules.integer) return s.replace(/[^0-9]/g, '').slice(0, 4);
  s = s.replace(/,/g, '.').replace(/[^0-9.]/g, '');
  const i = s.indexOf('.');
  if (i >= 0) {
    const dec = rules.decimals ?? 2;
    const frac = s.slice(i + 1).replace(/\./g, '').slice(0, dec);
    s = s.slice(0, i) + '.' + frac;
    if (dec === 0) s = s.slice(0, i);
  }
  // drop extra leading zeros ("032" → "32") but keep "0." while typing
  s = s.replace(/^0+(?=\d)/, '');
  return s.slice(0, 8);
}

/** Parse a draft. Returns null for empty or incomplete text ("", ".", ","). */
export function parseDraft(draft: string): number | null {
  const s = String(draft ?? '').trim().replace(/,/g, '.');
  if (!s || s === '.') return null;
  if (!/^\d*\.?\d*$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** The number to commit for this draft, or null if the draft is empty / incomplete / out of range. */
export function commitValue(draft: string, rules: NumRules): number | null {
  const n = parseDraft(draft);
  if (n == null) return null;
  if (rules.integer && !Number.isInteger(n)) return null;
  if (n < rules.min || n > rules.max) return null;
  return n;
}

/** Should the draft be replaced when the stored value changes from outside (unit switch, cloud sync)?
 *  Not while the draft already represents the new value (e.g. "165." while 165 is stored, or a cleared field). */
export function draftMatchesValue(draft: string, value: number | null | undefined, tolerance = 0.051): boolean {
  if (value == null || !Number.isFinite(value)) return draft === '';
  const n = parseDraft(draft);
  return n != null && Math.abs(n - value) <= tolerance;
}

/** What happens on blur: keep + normalise a valid draft, otherwise restore the last valid value. */
export function blurOutcome(draft: string, lastValid: string, rules: NumRules): { draft: string; commit: number | null; restored: boolean } {
  const n = commitValue(draft, rules);
  if (n != null) return { draft, commit: n, restored: false };
  if (draft.trim() !== '' && lastValid !== '' && draftMatchesValue(draft, parseDraft(lastValid), 0)) return { draft, commit: null, restored: false };
  return { draft: lastValid, commit: null, restored: draft !== lastValid };
}
