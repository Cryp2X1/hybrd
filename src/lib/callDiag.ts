// Call diagnostics: a small ring buffer of call events (also printed to the console as "[call] …") and the switch for
// the on-screen debug panel. Open the app once with ?calldebug=1 to turn the panel on for this tab
// (?calldebug=0 turns it off). Nothing here is sent anywhere.
const KEY = 'hybrd:calldebug';
const lines: string[] = [];
const subs = new Set<() => void>();

export function callDebugOn(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const q = new URLSearchParams(window.location.search).get('calldebug');
    if (q === '1') sessionStorage.setItem(KEY, '1');
    if (q === '0') sessionStorage.removeItem(KEY);
    return sessionStorage.getItem(KEY) === '1';
  } catch { return false; }
}
const fmt = (a: unknown) => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === 'object' && a ? (() => { try { return JSON.stringify(a); } catch { return String(a); } })() : String(a));
export function callLog(...a: unknown[]) {
  const d = new Date();
  const line = `${d.toTimeString().slice(0, 8)} ${a.map(fmt).join(' ')}`;
  lines.push(line); if (lines.length > 120) lines.splice(0, lines.length - 120);
  console.info('[call]', ...a);
  for (const f of subs) f();
}
export const callLogLines = () => lines.slice();
export function onCallLog(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }
// read ?calldebug= as soon as the app loads (the URL changes before a call screen ever opens)
callDebugOn();
