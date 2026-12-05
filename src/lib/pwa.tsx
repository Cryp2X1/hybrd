// Service worker updates: check often, take over new builds, reload once — but never mid-upload.
// Also compares APP_BUILD to {base}version.json (emitted at build, not precached) so a phone stuck
// on a stale SW (for example a pre-tile-menu build that still opens the system picker on the image
// button) can self-heal: update + reload, and if that fails, unregister the SW, clear caches, reload.
import { useEffect, useState } from 'react';
import { APP_BUILD } from './version';

const CHECK_MS = 45 * 60 * 1000;
const RELOAD_GUARD_KEY = 'hybrd:sw-reloaded-at';
const RELOAD_GUARD_MS = 10_000;
const HEAL_KEY = 'hybrd:healed-for';
const NUKE_KEY = 'hybrd:nuked-for';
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

function storeGet(k: string) {
  try { return sessionStorage.getItem(k) || ''; } catch { return ''; }
}
function storeSet(k: string, v: string) {
  try { sessionStorage.setItem(k, v); } catch { /* private mode */ }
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

async function readRemoteBuild(): Promise<string | null> {
  const base = import.meta.env.BASE_URL || '/';
  try {
    const r = await fetch(`${base}version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = (await r.json()) as { build?: unknown };
    return typeof j.build === 'string' && j.build ? j.build : null;
  } catch { return null; }
}

async function nukeServiceWorkers() {
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
  } catch { /* ignore */ }
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch { /* ignore */ }
}

/** If this tab is still running an older APP_BUILD than the server, force an update and reload. */
async function checkRemoteVersion() {
  const remote = await readRemoteBuild();
  if (!remote || remote === APP_BUILD) return;

  if (storeGet(NUKE_KEY) === remote) {
    markPending();
    return;
  }
  if (storeGet(HEAL_KEY) === remote) {
    storeSet(NUKE_KEY, remote);
    await nukeServiceWorkers();
    reloadForUpdate();
    return;
  }
  storeSet(HEAL_KEY, remote);
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg?.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    if (reg) await reg.update().catch(() => undefined);
  } catch { /* ignore */ }
  reloadForUpdate();
}

/** Register the generated Workbox SW and keep it current. No-op in dev (VitePWA is injectRegister: false). */
export function initPwa() {
  if (started || typeof navigator === 'undefined' || !import.meta.env.PROD) return;
  started = true;

  const startWatch = (reg?: ServiceWorkerRegistration | null) => {
    const run = () => {
      if (document.visibilityState !== 'visible') return;
      if (reg) check(reg);
      void checkRemoteVersion();
    };
    run();
    document.addEventListener('visibilitychange', run);
    window.addEventListener('focus', run);
    window.setInterval(run, CHECK_MS);
  };

  if (!('serviceWorker' in navigator)) {
    startWatch(null);
    return;
  }
  const base = import.meta.env.BASE_URL || '/';
  const swUrl = `${base}sw.js`;
  void navigator.serviceWorker.register(swUrl, { scope: base, updateViaCache: 'none' }).then((reg) => {
    startWatch(reg);
  }).catch(() => startWatch(null));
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
