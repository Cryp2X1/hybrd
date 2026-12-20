// Post-workout records and milestones: which personal records a saved workout beat (or set for the first time), and
// honest milestones (workout count, weekly goal, distance). Everything is computed from the user's own history.
import { addDays, dayKeyOf, fmtTime, personalRecords, toDist, distUnit, type PR } from './calc';
import { kindOf, movementHistory, valueOf } from './overload';
import { exById } from '../data/exercises';
import type { DataState, Profile, Units, Workout } from './types';

export interface RecordHit { key: string; label: string; value: string; prev?: string; prevDate?: string; first: boolean }

/** Workouts that count as "before" w: earlier start, or same start with a smaller id (stable for imports). */
const before = (x: Workout, w: Workout) => x.id !== w.id && !x.deleted && (x.date < w.date || (x.date === w.date && x.id < w.id));

/**
 * Records this workout set. beaten = improved on an existing record; firsts = the first time that record exists (a
 * baseline, not celebrated as a PR). Daily steps are left out (they belong to a day, not a workout).
 */
export function workoutRecords(d: DataState, w: Workout, u: Units, wU: Units): { beaten: RecordHit[]; firsts: RecordHit[] } {
  const prior = d.workouts.filter((x) => before(x, w));
  const base = { ...d, workouts: prior, steps: [] } as DataState;
  const was = new Map(personalRecords(base, u, wU).map((p) => [p.key, p]));
  const now = personalRecords({ ...base, workouts: [...prior, w] }, u, wU);
  const beaten: RecordHit[] = [], firsts: RecordHit[] = [];
  const add = (p: Pick<PR, 'key' | 'label' | 'value'>, prev?: { value: string; date: string }) =>
    (prev ? beaten : firsts).push({ key: p.key, label: p.label, value: p.value, prev: prev?.value, prevDate: prev?.date, first: !prev });
  for (const p of now) {
    if (p.wid !== w.id) continue;
    const old = was.get(p.key);
    if (!old) add(p);
    else if (p.lower ? p.raw < old.raw : p.raw > old.raw) add(p, old);
  }
  // HYROX stations: fastest race-distance piece and fastest Sim split (not part of the general PR board).
  const stationIds = new Set<string>([...(w.exercises || []).map((e) => e.exId), ...(w.source === 'hyrox-sim' ? ['skierg', 'sled-push', 'sled-pull', 'bbj', 'row', 'farmers', 'sb-lunge'] : [])]);
  for (const id of stationIds) {
    if (kindOf(id) !== 'station') continue;
    const h = movementHistory([...prior, w], id);
    const mine = h.find((p) => p.wid === w.id); if (!mine) continue;
    for (const k of ['race', 'sim'] as const) {
      const v = valueOf(mine, k); if (v == null) continue;
      const prev = h.filter((p) => p.wid !== w.id && valueOf(p, k) != null).sort((a, b) => valueOf(a, k)! - valueOf(b, k)!)[0];
      const name = exById(id)?.name || id;
      const label = k === 'race' ? `${name} — fastest race distance${mine.raceEst ? ' (est.)' : ''}` : `${name} — fastest HYROX Sim split`;
      const hit = { key: `${k}:${id}`, label, value: fmtTime(v) };
      if (!prev) add(hit); else if (v < valueOf(prev, k)!) add(hit, { value: fmtTime(valueOf(prev, k)!), date: prev.date });
    }
  }
  const rank = (k: string) => (k.startsWith('e:') ? 0 : k.startsWith('w:') ? 1 : k.startsWith('race:') || k.startsWith('sim:') || k === 'hyrox' ? 2 : k.startsWith('r:') || k.startsWith('t:') ? 3 : 4);
  beaten.sort((a, b) => rank(a.key) - rank(b.key));
  firsts.sort((a, b) => rank(a.key) - rank(b.key));
  return { beaten, firsts };
}

export interface Milestone { key: string; title: string; detail: string }
const COUNT_MARKS = [1, 5, 10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000];
const ord = (n: number) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const mondayOf = (key: string) => { const d = new Date(key + 'T12:00:00'); return addDays(key, -((d.getDay() + 6) % 7)); };

/** Milestones this workout reached. Only exact facts from the history — no streak guesses, no comparisons with others. */
export function workoutMilestones(d: DataState, w: Workout, p: Pick<Profile, 'weeklySessions' | 'units'>): Milestone[] {
  if (w.type === 'rest') return [];
  const out: Milestone[] = [];
  const prior = d.workouts.filter((x) => before(x, w) && x.type !== 'rest');
  const n = prior.length + 1;
  if (COUNT_MARKS.includes(n)) out.push({ key: 'count', title: n === 1 ? 'Your first workout in HYBRD' : `Your ${ord(n)} workout`, detail: n === 1 ? 'Every PR starts here.' : `${n} sessions logged since ${new Date(prior[0] ? [...prior].sort((a, b) => a.date.localeCompare(b.date))[0].date : w.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}.` });
  // Weekly goal: this workout's day is the one that reached the goal (Mon–Sun week).
  const day = dayKeyOf(w.date), mon = mondayOf(day);
  const inWeek = (x: Workout) => { const k = dayKeyOf(x.date); return k >= mon && k <= addDays(mon, 6); };
  const daysBefore = new Set(prior.filter(inWeek).map((x) => dayKeyOf(x.date)));
  const goal = Math.max(1, p.weeklySessions || 0);
  if (!daysBefore.has(day) && daysBefore.size + 1 === goal) out.push({ key: 'week', title: 'Weekly goal reached', detail: `${goal} training day${goal === 1 ? '' : 's'} this week, as planned.` });
  // Lifetime distance for this activity type, in the user's units
  if (w.distanceM && ['run', 'walk', 'cycle'].includes(w.type)) {
    const tot = (xs: Workout[]) => toDist(xs.filter((x) => x.type === w.type).reduce((a, x) => a + (x.distanceM || 0), 0), p.units);
    const a = tot(prior), b = a + toDist(w.distanceM, p.units);
    const marks = w.type === 'cycle' ? [100, 250, 500, 1000, 2500, 5000, 10000] : [50, 100, 250, 500, 1000, 2500, 5000];
    const crossed = marks.filter((m) => a < m && b >= m).pop();
    const noun = w.type === 'run' ? 'running' : w.type === 'walk' ? 'walking' : 'riding';
    if (crossed) out.push({ key: 'dist', title: `${crossed.toLocaleString()} ${distUnit(p.units)} of ${noun}`, detail: `Lifetime total in HYBRD: ${b.toFixed(1)} ${distUnit(p.units)}.` });
  }
  return out;
}

/** What to call the "best" of a metric in plain words (used by the badges). */
export const prKind = (key: string) => (key.startsWith('e:') ? 'Strength' : key.startsWith('w:') ? 'Load' : key.startsWith('r:') ? 'Reps' : key.startsWith('t:') ? 'Hold' : key.startsWith('race:') || key.startsWith('sim:') || key === 'hyrox' ? 'HYROX' : key.startsWith('p:') || key === '5k' ? 'Speed' : key.startsWith('d:') ? 'Distance' : 'Record');
