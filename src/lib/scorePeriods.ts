// Hybrid Score over longer periods: month averages, pillar averages and period-over-period comparisons, plus the
// strength-progress signal from overload tracking. The daily score itself is unchanged (hybridScore, rolling 7 days).
import { addDays, dayKeyOf, hybridScore, type Pillar } from './calc';
import { strengthSignal, type StrengthSignal } from './overload';
import type { DataState, Profile } from './types';

export type PillarKey = Pillar['key'];
export const PILLAR_KEYS: PillarKey[] = ['strength', 'engine', 'consistency', 'nutrition'];
export interface PeriodStats {
  from: string; to: string; days: number; scored: number; avg: number | null; best: { day: string; score: number } | null;
  pillars: Record<PillarKey, number | null>; daily: { day: string; score: number | null }[];
  trainingDays: number; sessions: number; minutes: number; distanceM: number; strength: StrengthSignal;
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const daysIn = (from: string, to: string) => Math.round((new Date(to + 'T12:00:00').getTime() - new Date(from + 'T12:00:00').getTime()) / 86400000) + 1;

/** Per-day score cache for one render pass (the same day is often needed by several periods). */
export function scorer(d: DataState, p: Profile) {
  const cache = new Map<string, ReturnType<typeof hybridScore>>();
  return (day: string) => { let s = cache.get(day); if (!s) { s = hybridScore(d, p, day); cache.set(day, s); } return s; };
}

export function periodStats(d: DataState, p: Profile, from: string, to: string, score = scorer(d, p)): PeriodStats {
  const daily: PeriodStats['daily'] = [];
  const pill: Record<PillarKey, number[]> = { strength: [], engine: [], consistency: [], nutrition: [] };
  for (let k = from; k <= to; k = addDays(k, 1)) {
    const s = score(k);
    daily.push({ day: k, score: s.score });
    for (const x of s.pillars) if (x.score != null) pill[x.key].push(x.score);
  }
  const vals = daily.filter((x) => x.score != null) as { day: string; score: number }[];
  const avg = mean(vals.map((x) => x.score));
  const best = vals.reduce<{ day: string; score: number } | null>((a, x) => (!a || x.score > a.score ? x : a), null);
  const ws = d.workouts.filter((w) => !w.deleted && w.type !== 'rest' && dayKeyOf(w.date) >= from && dayKeyOf(w.date) <= to);
  const r = (x: number | null) => (x == null ? null : Math.round(x));
  return {
    from, to, days: daysIn(from, to), scored: vals.length, avg: r(avg), best,
    pillars: { strength: r(mean(pill.strength)), engine: r(mean(pill.engine)), consistency: r(mean(pill.consistency)), nutrition: r(mean(pill.nutrition)) },
    daily, trainingDays: new Set(ws.map((w) => dayKeyOf(w.date))).size, sessions: ws.length,
    minutes: Math.round(ws.reduce((a, w) => a + w.durationSec / 60, 0)), distanceM: ws.reduce((a, w) => a + (w.distanceM || 0), 0),
    strength: strengthSignal(d.workouts, from, to),
  };
}

const lastDayOf = (month: string) => { const [y, m] = month.split('-').map(Number); return month + '-' + String(new Date(y, m, 0).getDate()).padStart(2, '0'); };
export const shiftMonth = (month: string, n: number) => { const d = new Date(month + '-15T12:00:00'); d.setMonth(d.getMonth() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };

/** The month's range, cut at today for the current month (partial). */
export function monthRange(month: string, today: string): { from: string; to: string; partial: boolean } {
  const from = month + '-01', end = lastDayOf(month);
  return end > today ? { from, to: today, partial: true } : { from, to: end, partial: false };
}
/**
 * The period to compare a month with: the month before, cut to the same number of days when this month is still
 * running (Dec 1–17 vs Nov 1–17), so totals stay fair.
 */
export function compareRange(month: string, today: string): { from: string; to: string } {
  const cur = monthRange(month, today), prev = shiftMonth(month, -1);
  const pEnd = lastDayOf(prev);
  if (!cur.partial) return { from: prev + '-01', to: pEnd };
  const sameDay = prev + '-' + cur.to.slice(8);
  return { from: prev + '-01', to: sameDay > pEnd ? pEnd : sameDay };
}
/** Monthly averages for the last n months (oldest first), current month to date. */
export function monthlyAverages(d: DataState, p: Profile, today: string, n = 6, score = scorer(d, p)): { month: string; avg: number | null; partial: boolean }[] {
  const out: { month: string; avg: number | null; partial: boolean }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = shiftMonth(today.slice(0, 7), -i), r = monthRange(m, today);
    const v: number[] = [];
    for (let k = r.from; k <= r.to; k = addDays(k, 1)) { const s = score(k).score; if (s != null) v.push(s); }
    out.push({ month: m, avg: v.length ? Math.round(mean(v)!) : null, partial: r.partial });
  }
  return out;
}
/** Rolling comparison: the last 28 days vs the 28 before. */
export const rolling28 = (today: string) => ({ cur: { from: addDays(today, -27), to: today }, prev: { from: addDays(today, -55), to: addDays(today, -28) } });
export const delta = (a: number | null, b: number | null) => (a == null || b == null ? null : a - b);
