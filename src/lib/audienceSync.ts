// Owner Audience Insights: the signed-in app tells Supabase its coarse country (ISO 3166-1 alpha-2, from the device time
// zone, language region as fallback) and that the account opened HYBRD. Nothing else is sent: no IP address lookup, no
// GPS, no time zone name. Best effort — failures (offline, migration not applied yet) are ignored and retried later.
import { getSupabase } from './supabase';
import { deviceCountry } from './insights';

const KEY = 'hybrd:audience-touch:v1';
const EVERY_MS = 6 * 60 * 60_000;

export async function touchAudience(userId: string, now = Date.now()): Promise<boolean> {
  if (!userId || typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const c = deviceCountry();
  const stamp = `${userId}|${c.code || ''}`;
  try { const prev = JSON.parse(localStorage.getItem(KEY) || 'null'); if (prev?.stamp === stamp && now - prev.at < EVERY_MS) return false; } catch { /* ignore */ }
  const sb = await getSupabase();
  if (!sb) return false;
  try {
    const { error } = await sb.rpc('audience_touch', { p_country: c.code, p_source: c.source });
    if (error) return false;
    try { localStorage.setItem(KEY, JSON.stringify({ stamp, at: now })); } catch { /* full */ }
    return true;
  } catch { return false; }
}
