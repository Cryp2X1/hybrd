// Admin Demo mode ONLY (compiled in for VITE_ADMIN_DEMO=1 preview builds): SAMPLE audience data so the owner can see the
// full Insights dashboard before real accounts sync. Clearly labelled as sample data in the UI — never real stats.
import { AGE_BUCKETS, GENDERS, aggregateDaily, dailySummary, type ActivityRec, type AudienceInsights, type InsightRange } from '../lib/insights';

// Sample members per country (sample numbers, not HYBRD usage).
const SAMPLE_COUNTRIES: [string, number, number][] = [
  ['US', 412, 168], ['PR', 186, 91], ['MX', 97, 38], ['ES', 64, 25], ['GB', 51, 19], ['CA', 44, 17], ['CO', 38, 12], ['DO', 29, 11],
  ['BR', 24, 8], ['DE', 19, 6], ['AU', 14, 5], ['AR', 11, 3], ['Unknown', 23, 2],
];
const SAMPLE_AGE = [38, 246, 331, 204, 112, 47, 34];
const SAMPLE_GENDER = [548, 421, 17, 26];
const TYPES: [string, number][] = [['run', 0.27], ['strength', 0.19], ['calisthenics', 0.16], ['walk', 0.12], ['hyrox', 0.09], ['cycle', 0.06], ['cardio', 0.05], ['hybrid', 0.04], ['indoor-cycle', 0.02]];

// Deterministic pseudo-random so the demo looks the same on every reload.
const rnd = (seed: number) => { const x = Math.sin(seed * 12.9898) * 43758.5453; return x - Math.floor(x); };

export function demoInsights(days: InsightRange, now = new Date()): AudienceInsights {
  const members = SAMPLE_COUNTRIES.reduce((a, c) => a + c[1], 0);
  const scale = days / 30;
  const recs: ActivityRec[] = [];
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (let i = 0; i < 90; i++) {
    const d = new Date(end - i * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    const weekend = d.getUTCDay() === 0 || d.getUTCDay() === 6 ? 1.18 : 1;
    const n = Math.round((150 + rnd(i + 1) * 70) * weekend);
    for (let k = 0; k < n; k++) {
      let r = rnd(i * 1000 + k + 7), type = 'run';
      for (const [t, p] of TYPES) { if (r < p) { type = t; break; } r -= p; }
      recs.push({ userId: 'u' + Math.floor(rnd(i * 7919 + k + 3) * 420), day: key, type });
    }
  }
  const daily = aggregateDaily(recs, days, now);
  const sum = dailySummary(daily);
  const inRange = recs.filter((r) => daily.some((p) => p.day === r.day));
  const typeCount = new Map<string, { count: number; users: Set<string> }>();
  for (const r of inRange) { const t = typeCount.get(r.type) || { count: 0, users: new Set<string>() }; t.count++; t.users.add(r.userId); typeCount.set(r.type, t); }
  const countries = SAMPLE_COUNTRIES.map(([code, users, active]) => ({ code, users, activeUsers: Math.min(users, Math.round(active * Math.min(1.6, 0.55 + scale * 0.45))) }))
    .sort((a, b) => (a.code === 'Unknown' ? 1 : b.code === 'Unknown' ? -1 : b.users - a.users));
  const activeInRange = Math.min(members, Math.round(countries.reduce((a, c) => a + c.activeUsers, 0)));
  const knownAge = SAMPLE_AGE.slice(0, 6).reduce((a, b) => a + b, 0);
  return {
    days, from: daily[0]?.day || '', to: daily[daily.length - 1]?.day || '', generatedAt: now.getTime(),
    totals: { members, activeInRange, countries: countries.filter((c) => c.code !== 'Unknown').length, countryKnown: members - 23, activities: sum.total, avgActivitiesPerDay: sum.dailyAvg },
    countries,
    age: { buckets: AGE_BUCKETS.map((b, i) => ({ bucket: b, count: SAMPLE_AGE[i] })), known: knownAge, average: 31.4 },
    gender: GENDERS.map((g, i) => ({ label: g, count: SAMPLE_GENDER[i] })),
    daily,
    types: [...typeCount.entries()].map(([type, v]) => ({ type, count: v.count, users: v.users.size })).sort((a, b) => b.count - a.count),
    peakDay: sum.peakDay, peakCount: sum.peakCount,
  };
}
