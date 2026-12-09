// One-time tidy-up for data left on a device by features that no longer exist. Runs before React renders and never throws.
// Strava sync was removed in build 2026.12.09-nostrava; this clears whatever it stored on this device.
import { keys, delMany } from 'idb-keyval';

const LS_KEYS = ['hybrd:strava-cid', 'hybrd:strava-url', 'hybrd:strava-tok', 'hybrd:strava-state', 'hybrd:strava-meta'];
const IDB_PREFIX = 'hybrd:strava-cache';

export function clearLegacyData() {
  try {
    for (const k of LS_KEYS) localStorage.removeItem(k);
    // anything else the old feature stored under a hybrd:strava* key
    for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith('hybrd:strava')) localStorage.removeItem(k); }
  } catch { /* storage blocked: nothing to clear */ }
  try {
    keys().then((all) => { const old = all.filter((k) => String(k).startsWith(IDB_PREFIX)); return old.length ? delMany(old) : undefined; }).catch(() => {});
  } catch { /* IndexedDB unavailable */ }
}
