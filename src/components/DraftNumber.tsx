// Numeric field that keeps a local string draft while editing, so the user can delete the whole value and retype it
// (controlled inputs that ignore "" snap back to the last digit, e.g. Profile › Age on iPhone).
import { useEffect, useId, useRef, useState } from 'react';
import { blurOutcome, commitValue, draftMatchesValue, sanitizeDraft, type NumRules } from '../lib/draftNumber';

export function DraftNumberInput({ value, format, onCommit, rules, inputMode, hint, testid, ariaLabel }: {
  /** Stored value in display units (null/undefined = not set). */
  value: number | null | undefined;
  /** How the stored value is shown when not editing. */
  format: (v: number) => string;
  onCommit: (v: number) => void;
  rules: NumRules;
  inputMode: 'numeric' | 'decimal';
  /** Shown on blur when the field was left empty or invalid and the previous value was restored. */
  hint: string;
  testid?: string;
  ariaLabel?: string;
}) {
  const shown = value != null && Number.isFinite(value) && value > 0 ? format(value) : '';
  const [draft, setDraft] = useState(shown);
  const [msg, setMsg] = useState('');
  const draftRef = useRef(draft); draftRef.current = draft;
  const focused = useRef(false);
  const lastValid = useRef(shown);
  const lastShown = useRef(shown);
  // What the field showed when editing started; an empty/invalid blur goes back to this, not to a
  // partial value that was committed mid-edit (e.g. "3" on the way from 34 to "").
  const atFocus = useRef(shown);
  const valueAtFocus = useRef(value);
  const id = useId();

  // Sync when the stored value changes from outside (unit switch, cloud sync, another screen).
  useEffect(() => {
    if (shown === lastShown.current) return;
    lastShown.current = shown;
    lastValid.current = shown;
    // While editing, keep what the user typed if it already means the new stored value.
    if (focused.current && draftMatchesValue(draftRef.current, value)) return;
    setDraft(shown);
  }, [shown, value]);

  const change = (raw: string) => {
    const next = sanitizeDraft(raw, rules);
    setDraft(next);
    setMsg('');
    const n = commitValue(next, rules);
    if (n != null) { lastValid.current = format(n); onCommit(n); }
  };

  const blur = () => {
    focused.current = false;
    const out = blurOutcome(draft, lastValid.current, rules);
    if (out.commit != null) {
      const f = format(out.commit);
      lastValid.current = f;
      setDraft(f);
      setMsg('');
      onCommit(out.commit);
    } else {
      const back = atFocus.current || out.draft;
      setDraft(back);
      const v0 = valueAtFocus.current;
      if (v0 != null && Number.isFinite(v0) && v0 > 0 && value !== v0) onCommit(v0);
      lastValid.current = back;
      setMsg(out.restored || back !== draft ? hint : '');
    }
  };

  return (
    <>
      <input
        type="text"
        inputMode={inputMode}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        value={draft}
        aria-label={ariaLabel}
        aria-invalid={msg ? true : undefined}
        aria-describedby={msg ? id : undefined}
        data-testid={testid}
        onFocus={(e) => { focused.current = true; atFocus.current = draftRef.current; valueAtFocus.current = value; setMsg(''); const el = e.currentTarget; requestAnimationFrame(() => { try { el.select(); } catch { /* ignore */ } }); }}
        onChange={(e) => change(e.target.value)}
        onBlur={blur}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur(); }}
      />
      {msg && <span className="field-hint" id={id} role="status" data-testid={testid ? `${testid}-hint` : undefined}>{msg}</span>}
    </>
  );
}
