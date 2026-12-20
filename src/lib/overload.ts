// Progressive overload tracking: per-movement history and trends for calisthenics, core, strength and HYROX stations,
// computed on the device from logged sets (and HYROX Sim splits). No extra storage or sync: it's all derived data.
import { EXERCISES, exById, type Exercise } from '../data/exercises';
import { HYROX_STATIONS } from '../data/hyrox';
import { addDays, dayKeyOf, e1rmOk, epley1RM, fmtShort, fmtTime, toW, wUnit } from './calc';
import type { Units, Workout } from './types';

/** load = barbell / dumbbell lifts · bodyweight = rep-based moves (optional added load) · hold = timed holds · station = HYROX distance stations */
export type MoveKind = 'load' | 'bodyweight' | 'hold' | 'station';
export type MetricKey = 'e1rm' | 'top' | 'volume' | 'best' | 'total' | 'added' | 'hold' | 'holdTotal' | 'race' | 'sim' | 'load' | 'dist';
export type MetricFmt = 'kg' | 'reps' | 'sec' | 'm' | 'kgvol';
export interface MetricDef { key: MetricKey; label: string; short: string; fmt: MetricFmt; lower?: boolean; help: string }

const OVERLOAD_CATS: Exercise['cat'][] = ['calisthenics', 'core', 'strength', 'hyrox'];
export const isTracked = (exId: string) => { const e = exById(exId); return !!e && OVERLOAD_CATS.includes(e.cat); };

export function kindOf(exId: string): MoveKind | null {
  const e = exById(exId);
  if (!e || !OVERLOAD_CATS.includes(e.cat)) return null;
  if (e.metric === 'weight') return 'load';
  if (e.metric === 'time') return 'hold';
  if (e.metric === 'distance') return 'station';
  return 'bodyweight';
}

const M: Record<MetricKey, MetricDef> = {
  e1rm: { key: 'e1rm', label: 'Est. 1RM', short: 'est. 1RM', fmt: 'kg', help: 'Estimated one-rep max from your best set of 12 reps or fewer (Epley formula). An estimate, not a tested max.' },
  top: { key: 'top', label: 'Heaviest set', short: 'top set', fmt: 'kg', help: 'The heaviest weight you lifted for at least one rep in the session.' },
  volume: { key: 'volume', label: 'Volume', short: 'volume', fmt: 'kgvol', help: 'Total weight moved: weight × reps, added up over every set.' },
  best: { key: 'best', label: 'Best set', short: 'best set', fmt: 'reps', help: 'Most reps in a single set.' },
  total: { key: 'total', label: 'Total reps', short: 'total reps', fmt: 'reps', help: 'All reps in the session added up.' },
  added: { key: 'added', label: 'Added load', short: 'added load', fmt: 'kg', help: 'The most extra weight you used (vest, belt, ball or sandbag).' },
  hold: { key: 'hold', label: 'Longest hold', short: 'longest hold', fmt: 'sec', help: 'Your longest single set.' },
  holdTotal: { key: 'holdTotal', label: 'Total time', short: 'total time', fmt: 'sec', help: 'All sets added up.' },
  race: { key: 'race', label: 'Race-distance time', short: 'race-distance time', fmt: 'sec', lower: true, help: 'Your best timed piece in a workout, at the official HYROX distance. Shorter pieces (at least a quarter of it) are scaled up and marked est.' },
  sim: { key: 'sim', label: 'HYROX Sim split', short: 'Sim split', fmt: 'sec', lower: true, help: 'Your station time in a full HYROX Sim, after the runs and the stations before it, so it’s slower than a fresh piece. Compare sims with sims.' },
  load: { key: 'load', label: 'Load', short: 'load', fmt: 'kg', help: 'The heaviest weight used (sled, kettlebells or sandbag).' },
  dist: { key: 'dist', label: 'Distance', short: 'distance', fmt: 'm', help: 'Total distance covered in the session.' },
};
export const metricDef = (k: MetricKey) => M[k];

/** The metrics that make sense for a movement, primary first. */
export function metricsFor(exId: string): MetricDef[] {
  const k = kindOf(exId);
  if (k === 'load') return exId.startsWith('weighted-') ? [M.top, M.volume] : [M.e1rm, M.top, M.volume];
  if (k === 'bodyweight') return [M.best, M.total, M.added];
  if (k === 'hold') return [M.hold, M.holdTotal];
  if (k === 'station') return [M.race, M.sim, M.load, M.dist];
  return [];
}
export const primaryMetric = (exId: string): MetricDef | null => metricsFor(exId)[0] || null;
/** The first metric (in priority order) this movement actually has data for, e.g. Sim split when no timed pieces were logged. */
export const primaryFor = (exId: string, history: MovePoint[]): MetricDef | null => metricsFor(exId).find((m) => history.some((p) => valueOf(p, m.key) != null)) || null;

/** One session of one movement. Values are undefined when that session didn't record them. */
export interface MovePoint {
  date: string; day: string; wid: string; title: string; sets: number;
  e1rm?: number; top?: number; topReps?: number; volume?: number; best?: number; total?: number; added?: number;
  hold?: number; holdTotal?: number; race?: number; raceEst?: boolean; sim?: number; load?: number; dist?: number; fromSim?: boolean;
}
export const valueOf = (p: MovePoint, k: MetricKey): number | undefined => { const v = p[k]; return typeof v === 'number' && v > 0 ? v : undefined; };

const SIM_LABEL: Record<string, string> = Object.fromEntries(HYROX_STATIONS.map((s) => [s.name, s.exId]));
const stationDist = (exId: string) => { const s = HYROX_STATIONS.find((x) => x.exId === exId); return s && 'distanceM' in s ? s.distanceM : undefined; };

function pointFrom(w: Workout, exId: string): MovePoint | null {
  const sets = (w.exercises || []).filter((x) => x.exId === exId).flatMap((x) => x.sets).filter((s) => s.reps || s.weightKg || s.timeSec || s.distanceM);
  if (!sets.length) return null;
  const p: MovePoint = { date: w.date, day: dayKeyOf(w.date), wid: w.id, title: w.title, sets: sets.length };
  const k = kindOf(exId);
  const max = (xs: (number | undefined)[]) => { const v = xs.filter((x): x is number => typeof x === 'number' && x > 0); return v.length ? Math.max(...v) : undefined; };
  const sum = (xs: (number | undefined)[]) => { const v = xs.reduce<number>((a, x) => a + (x && x > 0 ? x : 0), 0); return v > 0 ? v : undefined; };
  if (k === 'load') {
    const lifted = sets.filter((s) => s.weightKg && s.reps);
    p.top = max(lifted.map((s) => s.weightKg));
    p.topReps = p.top ? max(lifted.filter((s) => s.weightKg === p.top).map((s) => s.reps)) : undefined;
    p.volume = sum(lifted.map((s) => s.weightKg! * s.reps!));
    p.e1rm = max(lifted.filter((s) => e1rmOk(exId, s.reps!)).map((s) => epley1RM(s.weightKg!, s.reps!)));
  } else if (k === 'bodyweight') {
    p.best = max(sets.map((s) => s.reps)); p.total = sum(sets.map((s) => s.reps)); p.added = max(sets.map((s) => s.weightKg));
  } else if (k === 'hold') {
    p.hold = max(sets.map((s) => s.timeSec)); p.holdTotal = sum(sets.map((s) => s.timeSec));
  } else if (k === 'station') {
    const race = stationDist(exId);
    p.dist = sum(sets.map((s) => s.distanceM)); p.load = max(sets.map((s) => s.weightKg));
    if (race) {
      // Best timed piece, scaled to the race distance. Only pieces of at least a quarter of it, so a 5 m sprint can't set a "race" time.
      const timed = sets.filter((s) => s.timeSec && s.distanceM && s.distanceM >= race / 4);
      const scaled = timed.map((s) => ({ v: (s.timeSec! / s.distanceM!) * race, exact: Math.abs(s.distanceM! - race) < 1 }));
      const bestT = scaled.sort((a, b) => a.v - b.v)[0];
      if (bestT) { p.race = Math.round(bestT.v); p.raceEst = !bestT.exact; }
    }
  }
  return metricsFor(exId).some((m) => valueOf(p, m.key) != null) ? p : null;
}

/** Every session of one movement, oldest first. HYROX Sim station splits count as race-distance times. */
export function movementHistory(workouts: Workout[], exId: string): MovePoint[] {
  const out: MovePoint[] = [];
  const isStation = kindOf(exId) === 'station';
  for (const w of workouts) {
    if (w.deleted || w.type === 'rest') continue;
    const p = pointFrom(w, exId);
    if (w.source === 'hyrox-sim' && isStation && w.splits?.length) {
      const sp = w.splits.find((s) => SIM_LABEL[s.label] === exId);
      if (sp && sp.sec > 0) {
        const q = p || { date: w.date, day: dayKeyOf(w.date), wid: w.id, title: w.title, sets: 1 };
        q.sim = sp.sec; q.fromSim = true;
        out.push(q); continue;
      }
    }
    if (p) out.push(p);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export interface Trend { n: number; first?: MovePoint; last?: MovePoint; best?: MovePoint; firstV?: number; lastV?: number; bestV?: number; change?: number; pct?: number; improved?: boolean }
/** first → last change for one metric over the points given (already filtered to a range). */
export function trendOf(points: MovePoint[], k: MetricKey): Trend {
  const lower = !!M[k].lower;
  const pts = points.filter((p) => valueOf(p, k) != null);
  if (!pts.length) return { n: 0 };
  const first = pts[0], last = pts[pts.length - 1];
  const best = pts.reduce((a, p) => ((lower ? valueOf(p, k)! < valueOf(a, k)! : valueOf(p, k)! > valueOf(a, k)!) ? p : a), pts[0]);
  const firstV = valueOf(first, k)!, lastV = valueOf(last, k)!;
  const change = lastV - firstV;
  const pct = firstV ? (change / firstV) * 100 : undefined;
  return { n: pts.length, first, last, best, firstV, lastV, bestV: valueOf(best, k), change, pct, improved: pts.length > 1 ? (lower ? change < 0 : change > 0) : undefined };
}

export const RANGES = [{ v: '12w', label: '12 wk', days: 84 }, { v: '6m', label: '6 mo', days: 182 }, { v: 'all', label: 'All', days: 0 }] as const;
export type RangeKey = (typeof RANGES)[number]['v'];
export const inRange = (points: MovePoint[], r: RangeKey, today: string) => { const d = RANGES.find((x) => x.v === r)!.days; return d ? points.filter((p) => p.day >= addDays(today, -(d - 1))) : points; };

export interface TrainedMove { exId: string; name: string; cat: Exercise['cat']; kind: MoveKind; sessions: number; lastDay: string; history: MovePoint[] }
/** Movements you've logged (overload categories only), most recently trained first. */
export function trainedMovements(workouts: Workout[]): TrainedMove[] {
  const ids = new Set<string>();
  for (const w of workouts) {
    if (w.deleted) continue;
    for (const e of w.exercises || []) if (isTracked(e.exId)) ids.add(e.exId);
    if (w.source === 'hyrox-sim' && w.splits?.length) for (const s of w.splits) if (SIM_LABEL[s.label]) ids.add(SIM_LABEL[s.label]);
  }
  const out: TrainedMove[] = [];
  for (const id of ids) {
    const ex = exById(id)!; const history = movementHistory(workouts, id);
    if (!history.length) continue;
    out.push({ exId: id, name: ex.name, cat: ex.cat, kind: kindOf(id)!, sessions: history.length, lastDay: history[history.length - 1].day, history });
  }
  return out.sort((a, b) => b.lastDay.localeCompare(a.lastDay) || b.sessions - a.sessions);
}

/** A change counts only when it clears the noise: ≥ 1 rep / 1 s, and ≥ 1% for loads and times. */
export function compareValues(k: MetricKey, prev: number, cur: number): 'up' | 'same' | 'down' {
  const lower = !!M[k].lower;
  const d = lower ? prev - cur : cur - prev;
  const minAbs = M[k].fmt === 'reps' || M[k].fmt === 'sec' ? 1 : 0;
  const minRel = M[k].fmt === 'reps' ? 0 : 0.01 * prev;
  const thr = Math.max(minAbs, minRel);
  return d >= thr && d > 0 ? 'up' : -d >= thr && d < 0 ? 'down' : 'same';
}

export interface SignalItem { exId: string; name: string; metric: MetricDef; prev: number; cur: number; verdict: 'up' | 'same' | 'down' }
export interface StrengthSignal { from: string; to: string; prevFrom: string; prevTo: string; tracked: number; up: number; same: number; down: number; items: SignalItem[] }
/**
 * Strength progress over a period: for each movement trained in BOTH the period and the one before it, compare the best
 * primary-metric value. Movements you only did once are left out (nothing to compare).
 */
export function strengthSignal(workouts: Workout[], from: string, to: string): StrengthSignal {
  const len = Math.round((new Date(to + 'T12:00:00').getTime() - new Date(from + 'T12:00:00').getTime()) / 86400000) + 1;
  const prevTo = addDays(from, -1), prevFrom = addDays(from, -len);
  const items: SignalItem[] = [];
  for (const ex of EXERCISES) {
    if (!isTracked(ex.id)) continue;
    if (!isTracked(ex.id)) continue;
    const h = movementHistory(workouts, ex.id); if (h.length < 2) continue;
    const m = primaryFor(ex.id, h); if (!m) continue;
    const bestIn = (a: string, b: string) => { const v = h.filter((p) => p.day >= a && p.day <= b).map((p) => valueOf(p, m.key)).filter((x): x is number => x != null); return v.length ? (m.lower ? Math.min(...v) : Math.max(...v)) : null; };
    const cur = bestIn(from, to), prev = bestIn(prevFrom, prevTo);
    if (cur == null || prev == null) continue;
    items.push({ exId: ex.id, name: ex.name, metric: m, prev, cur, verdict: compareValues(m.key, prev, cur) });
  }
  const c = (v: SignalItem['verdict']) => items.filter((i) => i.verdict === v).length;
  return { from, to, prevFrom, prevTo, tracked: items.length, up: c('up'), same: c('same'), down: c('down'), items };
}

/** Display a metric value in the user's units (wU = weight units, u = distance units). */
export function fmtMetric(v: number, def: MetricDef, wU: Units, u: Units): string {
  if (def.fmt === 'kg') return `${Math.round(toW(v, wU) * 10) / 10} ${wUnit(wU)}`;
  if (def.fmt === 'kgvol') return `${Math.round(toW(v, wU)).toLocaleString()} ${wUnit(wU)}`;
  if (def.fmt === 'reps') return `${Math.round(v)} rep${Math.round(v) === 1 ? '' : 's'}`;
  if (def.fmt === 'sec') return fmtTime(Math.round(v));
  return fmtShort(v, u);
}
/** Signed change, e.g. "+2.5 kg", "+3 reps", "−0:12" (for times, minus = faster). */
export function fmtDelta(d: number, def: MetricDef, wU: Units, u: Units): string {
  return (d > 0 ? '+' : d < 0 ? '−' : '±') + fmtMetric(Math.abs(d), def, wU, u);
}
