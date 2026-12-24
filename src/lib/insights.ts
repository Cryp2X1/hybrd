// Owner Audience Insights — pure helpers shared by the app (coarse country sync), the HYBRD Staff Insights page and
// tools/test-insights.ts. No React, no network, no storage.
//
// Privacy: the country is a coarse ISO 3166-1 alpha-2 code worked out ON THE DEVICE from the IANA time zone
// (Intl…resolvedOptions().timeZone) with the browser language region as fallback. No IP address, no GPS position and no
// time zone name are sent or stored.
import { TZ_COUNTRY } from './tzCountry';

export type CountrySource = 'timezone' | 'locale';
export interface CountryGuess { code: string | null; source: CountrySource | null }

const isRegion = (s: string) => /^[A-Z]{2}$/.test(s) && !['ZZ', 'XA', 'XB', 'EU', 'UN', 'QO'].includes(s);

/** Country for an IANA time zone name (e.g. "America/Puerto_Rico" → "PR"). Unknown / UTC-style zones → null. */
export function countryFromTimeZone(tz: string | null | undefined): string | null {
  if (!tz || typeof tz !== 'string') return null;
  const z = tz.trim();
  if (TZ_COUNTRY[z]) return TZ_COUNTRY[z];
  const hit = Object.keys(TZ_COUNTRY).find((k) => k.toLowerCase() === z.toLowerCase());
  return hit ? TZ_COUNTRY[hit] : null;
}

/** Region subtag of a BCP 47 language tag (e.g. "es-PR" → "PR", "zh-Hant-TW" → "TW", "en-419" → null). */
export function countryFromLocale(locale: string | null | undefined): string | null {
  if (!locale || typeof locale !== 'string') return null;
  try {
    const r = (new Intl.Locale(locale.trim().replace(/_/g, '-')).region || '').toUpperCase();
    return isRegion(r) ? r : null;
  } catch {
    const parts = locale.trim().replace(/_/g, '-').split('-').slice(1);
    const r = parts.find((p) => /^[A-Za-z]{2}$/.test(p));
    return r && isRegion(r.toUpperCase()) ? r.toUpperCase() : null;
  }
}

/** Coarse country: time zone first (where the device clock is set), then the first language tag with a region. */
export function resolveCountry(tz: string | null | undefined, locales: readonly (string | null | undefined)[] = []): CountryGuess {
  const t = countryFromTimeZone(tz);
  if (t) return { code: t, source: 'timezone' };
  for (const l of locales) { const c = countryFromLocale(l); if (c) return { code: c, source: 'locale' }; }
  return { code: null, source: null };
}

/** Reads the device time zone + languages without asking for any permission. */
export function deviceCountry(): CountryGuess {
  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* very old browser */ }
  let langs: string[] = [];
  try { langs = [...(navigator.languages || []), navigator.language].filter(Boolean) as string[]; } catch { /* no navigator */ }
  return resolveCountry(tz, langs);
}

/** English country name for a code ("PR" → "Puerto Rico"); "Unknown" stays "Unknown". */
export function countryName(code: string | null | undefined): string {
  if (!code || code === 'Unknown') return 'Unknown';
  try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(code.toUpperCase()) || code; } catch { return code; }
}
/** Flag emoji from regional indicator letters (some platforms draw the two letters instead). */
export function countryFlag(code: string | null | undefined): string {
  if (!code || !/^[A-Z]{2}$/.test(code)) return '🌐';
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

// ---------- age ----------
export const AGE_BUCKETS = ['13–17', '18–24', '25–34', '35–44', '45–54', '55+', 'Not set'] as const;
export type AgeBucket = (typeof AGE_BUCKETS)[number];
export function ageBucket(age: number | null | undefined): AgeBucket {
  if (age == null || !Number.isFinite(age) || age < 13 || age > 120) return 'Not set';
  if (age <= 17) return '13–17';
  if (age <= 24) return '18–24';
  if (age <= 34) return '25–34';
  if (age <= 44) return '35–44';
  if (age <= 54) return '45–54';
  return '55+';
}
/** Whole years between a YYYY-MM-DD birth date and today; null when unparseable. */
export function ageFromBirthDate(dob: string | null | undefined, today = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dob || ''));
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  let a = today.getFullYear() - y;
  if (today.getMonth() + 1 < mo || (today.getMonth() + 1 === mo && today.getDate() < d)) a--;
  return a >= 0 && a < 130 ? a : null;
}

// ---------- gender / sex ----------
export const GENDERS = ['Male', 'Female', 'Other / Prefer not to say', 'Not set'] as const;
export type GenderLabel = (typeof GENDERS)[number];
export function normalizeGender(sex: unknown): GenderLabel {
  const s = typeof sex === 'string' ? sex.trim().toLowerCase() : '';
  if (!s) return 'Not set';
  if (s === 'male' || s === 'm' || s === 'man') return 'Male';
  if (s === 'female' || s === 'f' || s === 'woman') return 'Female';
  return 'Other / Prefer not to say';
}

// ---------- activities ----------
export const ACTIVITY_LABEL: Record<string, string> = {
  strength: 'Strength', calisthenics: 'Calisthenics', run: 'Running', walk: 'Walking', cycle: 'Cycling', 'indoor-cycle': 'Indoor Bike',
  cardio: 'Cardio / HIIT', hyrox: 'HYROX', hybrid: 'Hybrid', other: 'Other',
};
export const activityLabel = (t: string) => ACTIVITY_LABEL[t] || (t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Other');

export const INSIGHT_RANGES = [7, 14, 30, 90] as const;
export type InsightRange = (typeof INSIGHT_RANGES)[number];

export interface ActivityRec { userId: string; day: string; type: string; deleted?: boolean; sample?: boolean }
export interface DayPoint { day: string; activities: number; activeUsers: number }

const dayKey = (d: Date) => d.toISOString().slice(0, 10);
/** Daily series for the `days` days ending on `today` (UTC day keys), zero-filled. Mirrors admin_audience_insights(). */
export function aggregateDaily(recs: ActivityRec[], days: number, today = new Date()): DayPoint[] {
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const keys: string[] = [];
  const idx = new Map<string, { n: number; users: Set<string> }>();
  for (let i = days - 1; i >= 0; i--) { const k = dayKey(new Date(end - i * 86_400_000)); idx.set(k, { n: 0, users: new Set() }); keys.push(k); }
  for (const r of recs) {
    if (r.deleted || r.sample || r.type === 'rest') continue;
    const b = idx.get(String(r.day).slice(0, 10));
    if (!b) continue;
    b.n++; b.users.add(r.userId);
  }
  return keys.map((k) => ({ day: k, activities: idx.get(k)!.n, activeUsers: idx.get(k)!.users.size }));
}
export function dailySummary(series: DayPoint[]) {
  const total = series.reduce((a, p) => a + p.activities, 0);
  let peak: DayPoint | null = null;
  for (const p of series) if (p.activities > 0 && (!peak || p.activities > peak.activities)) peak = p;
  return { total, dailyAvg: series.length ? Math.round((total / series.length) * 10) / 10 : 0, peakDay: peak?.day ?? null, peakCount: peak?.activities ?? 0 };
}

// ---------- server JSON → typed insights ----------
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export interface AudienceInsights {
  days: InsightRange; from: string; to: string; generatedAt: number;
  totals: { members: number; activeInRange: number; countries: number; countryKnown: number; activities: number; avgActivitiesPerDay: number };
  countries: { code: string; users: number; activeUsers: number }[];
  age: { buckets: { bucket: AgeBucket; count: number }[]; known: number; average: number | null };
  gender: { label: GenderLabel; count: number }[];
  daily: DayPoint[];
  types: { type: string; count: number; users: number }[];
  peakDay: string | null; peakCount: number;
}
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export function mapInsights(j: J | null | undefined): AudienceInsights {
  const x = j || {};
  const days = (INSIGHT_RANGES as readonly number[]).includes(num(x.days)) ? (num(x.days) as InsightRange) : 30;
  const ageRows = new Map<string, number>(((x.age?.buckets || []) as J[]).map((b) => [String(b.bucket), num(b.count)]));
  const gRows = new Map<string, number>(((x.gender || []) as J[]).map((b) => [String(b.label), num(b.count)]));
  return {
    days, from: String(x.from || ''), to: String(x.to || ''), generatedAt: x.generated_at ? Date.parse(x.generated_at) || Date.now() : Date.now(),
    totals: { members: num(x.totals?.members), activeInRange: num(x.totals?.active_in_range), countries: num(x.totals?.countries), countryKnown: num(x.totals?.country_known),
      activities: num(x.totals?.activities), avgActivitiesPerDay: num(x.totals?.avg_activities_per_day) },
    countries: ((x.countries || []) as J[]).map((c) => ({ code: String(c.country_code || 'Unknown'), users: num(c.users_count), activeUsers: num(c.active_users_count) })),
    age: { buckets: AGE_BUCKETS.map((b) => ({ bucket: b, count: ageRows.get(b) || 0 })), known: num(x.age?.known), average: x.age?.average == null ? null : num(x.age.average) },
    gender: GENDERS.map((g) => ({ label: g, count: gRows.get(g) || 0 })),
    daily: ((x.daily || []) as J[]).map((d) => ({ day: String(d.day), activities: num(d.activities_count), activeUsers: num(d.active_users_count) })),
    types: ((x.types || []) as J[]).map((t) => ({ type: String(t.type || 'other'), count: num(t.count), users: num(t.users_count) })),
    peakDay: x.peak_day ? String(x.peak_day) : null, peakCount: num(x.peak_count),
  };
}
export const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 1000) / 10 : 0);
