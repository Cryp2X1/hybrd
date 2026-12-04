// Service worker updates: check often, take over new builds, reload once — but never mid-upload.
import { useEffect, useState } from 'react';

const CHECK_MS = 45 * 60 * 1000;
const RELOAD_GUARD_KEY = 'hybrd:sw-reloaded-at';
const RELOAD_GUARD_MS = 10_000;
const blockers = new Set<string>();
const listeners = new Set<(pending: boolean) => void>();
let pending = false;
let reloading = false;
let started = false;

function emit() { for (const f of listeners) f(pending); }

export function holdAppReload(id: string) { blockers.add(id); }
export function releaseAppReload(id: string) {
  blockers.delete(id);
  if (!blockers.size && pending) reloadForUpdate();
}

export function applyPwaUpdate() { reloadForUpdate(true); }

export function onPwaUpdatePending(fn: (pending: boolean) => void) {
  listeners.add(fn); fn(pending);
  return () => { listeners.delete(fn); };
}

function markPending() {
  pending = true;
  emit();
}

function reloadForUpdate(force = false) {
  if (!force && blockers.size) { markPending(); return; }
  if (reloading) return;
  reloading = true;
  try {
    const now = Date.now();
    const prev = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || 0);
    if (now - prev < RELOAD_GUARD_MS) { reloading = false; return; }
    sessionStorage.setItem(RELOAD_GUARD_KEY, String(now));
  } catch { /* private mode */ }
  window.location.reload();
}

function check(reg: ServiceWorkerRegistration) { void reg.update().catch(() => undefined); }

/** Register the generated Workbox SW and keep it current. No-op in dev (VitePWA is injectRegister: false). */
export function initPwa() {
  if (started || typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  started = true;
  const base = import.meta.env.BASE_URL || '/';
  const swUrl = `${base}sw.js`;
  void navigator.serviceWorker.register(swUrl, { scope: base, updateViaCache: 'none' }).then((reg) => {
    check(reg);
    const onVisible = () => { if (document.visibilityState === 'visible') check(reg); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', () => check(reg));
    window.setInterval(() => { if (document.visibilityState === 'visible') check(reg); }, CHECK_MS);
  }).catch(() => undefined);
  navigator.serviceWorker.addEventListener('controllerchange', () => reloadForUpdate());
}

export function UpdateBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => onPwaUpdatePending(setShow), []);
  if (!show) return null;
  return (
    <button type="button" className="pwa-update" data-testid="pwa-update" onClick={() => applyPwaUpdate()}>
      Update ready — tap to refresh
    </button>
  );
}
