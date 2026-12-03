// Private beta invite gate (link-limited beta). Controlled by public/config.js:
//   betaGateEnabled: true | false   — flip to false to go fully public.
//   betaInviteCode:  'HYBRD-BETA-26' — share https://cryp2x1.github.io/hybrd/?invite=HYBRD-BETA-26
// This is a soft, client-side gate for a friends beta (it keeps casual visitors and crawlers out); real data
// protection is Supabase Auth + Row Level Security. Pure helpers so tools/test-beta.ts can run them in Node.

export const BETA_LS_KEY = 'hybrd:beta-unlock';

export interface BetaCfg { betaGateEnabled?: unknown; betaInviteCode?: unknown }

type KV = Pick<Storage, 'getItem' | 'setItem'>;

/** Upper-case, trim, and drop spaces so "hybrd beta 26" / " hybrd-beta-26 " both match. */
export function normalizeCode(v: unknown): string {
  return typeof v === 'string' ? v.trim().toUpperCase().replace(/\s+/g, '-') : '';
}

export function gateEnabled(cfg: BetaCfg | undefined): boolean {
  return !!cfg && cfg.betaGateEnabled === true && normalizeCode(cfg.betaInviteCode).length > 0;
}

export function codeMatches(cfg: BetaCfg | undefined, input: unknown): boolean {
  const want = normalizeCode(cfg?.betaInviteCode);
  return want.length > 0 && normalizeCode(input) === want;
}

/** Paths that must always open without an invite: legal pages (app-store / MHMDA links) and shared-activity links. */
export function isPublicPath(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, '') || '/';
  return p === '/legal' || p.startsWith('/legal/') || p === '/a' || p === '/shared' || p.startsWith('/shared/');
}

/** Supabase auth email landings (?next=… with or without ?code=) — the person already got an email from our project. */
export function isAuthLanding(search: string): boolean {
  return new URLSearchParams(search).has('next');
}

export function isUnlocked(cfg: BetaCfg | undefined, ls: KV | undefined): boolean {
  if (!gateEnabled(cfg)) return true;
  try { return codeMatches(cfg, ls?.getItem(BETA_LS_KEY)); } catch { return false; }
}

export function unlock(cfg: BetaCfg | undefined, ls: KV | undefined, input: unknown): boolean {
  if (!codeMatches(cfg, input)) return false;
  try { ls?.setItem(BETA_LS_KEY, normalizeCode(input)); } catch { /* private mode: unlocked for this visit only */ }
  return true;
}

/** Remove ?invite=… from a URL search string, keeping every other parameter. */
export function stripInvite(search: string): string {
  const q = new URLSearchParams(search);
  q.delete('invite');
  const s = q.toString();
  return s ? `?${s}` : '';
}

/**
 * Called once in main.tsx before the app renders: takes ?invite=CODE, stores the unlock when it matches,
 * and cleans the parameter out of the address bar. Returns true when this visit was unlocked by the link.
 */
export function captureInvite(cfg: BetaCfg | undefined = typeof window !== 'undefined' ? window.HYBRD_CONFIG : undefined): boolean {
  if (typeof window === 'undefined') return false;
  const { search, pathname, hash } = window.location;
  const q = new URLSearchParams(search);
  if (!q.has('invite')) return false;
  const ok = unlock(cfg, window.localStorage, q.get('invite'));
  try { window.history.replaceState(window.history.state, '', pathname + stripInvite(search) + hash); } catch { /* ignore */ }
  return ok;
}

/** True when the beta gate should be shown for this location. */
export function shouldGate(cfg: BetaCfg | undefined, ls: KV | undefined, pathname: string, search: string): boolean {
  if (!gateEnabled(cfg)) return false;
  if (isPublicPath(pathname)) return false;
  if (isAuthLanding(search)) return false;
  return !isUnlocked(cfg, ls);
}
