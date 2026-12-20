// Progressive overload tracking (src/lib/overload.ts): per-movement history, metrics, trends, HYROX Sim splits,
// the strength-progress signal, and the Epley / PR helpers it shares with calc.ts. Also checks the demo data has history.
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-overload.ts
import { readFileSync } from 'node:fs';
import { movementHistory, metricsFor, kindOf, trendOf, valueOf, trainedMovements, strengthSignal, compareValues, fmtMetric, fmtDelta, inRange, primaryMetric, primaryFor, metricDef } from '../src/lib/overload.ts';
import { epley1RM, e1rmOk, personalRecords } from '../src/lib/calc.ts';
import type { Workout, DataState } from '../src/lib/types.ts';

let failed = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok', name); };
const near = (a: number | undefined, b: number, eps = 0.01) => a != null && Math.abs(a - b) < eps;
let n = 0;
const W = (day: string, ex: Workout['exercises'], extra: Partial<Workout> = {}): Workout => ({ id: 'w' + (++n), updatedAt: 1, date: day + 'T10:00:00.000Z', type: 'strength', title: 'S' + n, durationSec: 3600, rpe: 7, exercises: ex, ...extra });

// ---------- kinds + metrics ----------
check('back squat = load; metrics e1RM, top set, volume', kindOf('back-squat') === 'load' && metricsFor('back-squat').map((m) => m.key).join() === 'e1rm,top,volume');
check('weighted pull-up: no 1RM estimate (added load)', metricsFor('weighted-pull-up').map((m) => m.key).join() === 'top,volume' && !e1rmOk('weighted-pull-up', 5));
check('push-up = bodyweight; best set first', kindOf('push-up') === 'bodyweight' && primaryMetric('push-up')!.key === 'best');
check('plank = hold', kindOf('plank') === 'hold' && primaryMetric('plank')!.key === 'hold');
check('sled push = station; race-distance time is lower-is-better', kindOf('sled-push') === 'station' && primaryMetric('sled-push')!.key === 'race' && metricDef('race').lower === true);
check('cardio moves are not overload-tracked', kindOf('run-easy') === null && metricsFor('jump-rope').length === 0);

// ---------- Epley ----------
check('Epley: 100 kg × 5 ≈ 116.7', near(epley1RM(100, 5), 116.667));
check('Epley: a single is the weight itself', epley1RM(140, 1) === 140);
check('1RM only from 1–12 reps', e1rmOk('bench', 12) && !e1rmOk('bench', 13) && !e1rmOk('bench', 0));

// ---------- history + values ----------
const ws: Workout[] = [
  W('2026-09-01', [{ exId: 'back-squat', name: 'Back squat', sets: [{ reps: 5, weightKg: 100 }, { reps: 5, weightKg: 100 }, { reps: 15, weightKg: 80 }] }]),
  W('2026-09-08', [{ exId: 'back-squat', name: 'Back squat', sets: [{ reps: 5, weightKg: 105 }, { reps: 3, weightKg: 110 }] }]),
  W('2026-09-15', [{ exId: 'back-squat', name: 'Back squat', sets: [{ reps: 5, weightKg: 107.5 }, { reps: 0, weightKg: 0 }] }, { exId: 'push-up', name: 'Push-up', sets: [{ reps: 20 }, { reps: 18 }, {}] }]),
  W('2026-09-20', [{ exId: 'push-up', name: 'Push-up', sets: [{ reps: 22 }, { reps: 20, weightKg: 10 }] }, { exId: 'plank', name: 'Plank', sets: [{ timeSec: 60 }, { timeSec: 75 }] }], { type: 'calisthenics' }),
  W('2026-09-22', [{ exId: 'sled-push', name: 'Sled push', sets: [{ distanceM: 25, timeSec: 100, weightKg: 120 }, { distanceM: 5, timeSec: 4 }] }], { type: 'hyrox' }),
  W('2026-09-24', [{ exId: 'run-easy', name: 'Easy run', sets: [{ distanceM: 5000 }] }], { type: 'run' }),
  { ...W('2026-09-25', []), deleted: true, exercises: [{ exId: 'back-squat', name: 'x', sets: [{ reps: 1, weightKg: 300 }] }] },
];
const sq = movementHistory(ws, 'back-squat');
check('history: 3 sessions, oldest first, deleted ignored', sq.length === 3 && sq[0].day === '2026-09-01' && sq.every((p) => (p.top || 0) < 300));
check('top set = heaviest weight', sq[0].top === 100 && sq[1].top === 110 && sq[1].topReps === 3);
check('volume = Σ weight × reps (empty sets skipped)', sq[0].volume === 100 * 5 * 2 + 80 * 15 && sq[2].volume === 537.5);
check('e1RM ignores the 15-rep set', near(sq[0].e1rm, epley1RM(100, 5)) && near(sq[1].e1rm, Math.max(epley1RM(105, 5), epley1RM(110, 3))));
const pu = movementHistory(ws, 'push-up');
check('bodyweight: best set, total reps, added load', pu[0].best === 20 && pu[0].total === 38 && pu[1].best === 22 && pu[1].added === 10 && valueOf(pu[0], 'added') === undefined);
const pl = movementHistory(ws, 'plank');
check('hold: longest + total', pl[0].hold === 75 && pl[0].holdTotal === 135);
const sp = movementHistory(ws, 'sled-push');
check('station: race time scaled from a 25 m piece (est.), 5 m piece ignored', sp.length === 1 && sp[0].race === 200 && sp[0].raceEst === true && sp[0].load === 120 && sp[0].dist === 30);
check('cardio exercises produce no history', movementHistory(ws, 'run-easy').length === 0);

// HYROX Sim splits feed station history at race distance
const sim: Workout = { id: 'sim1', updatedAt: 1, date: '2026-09-28T09:00:00.000Z', type: 'hyrox', title: 'HYROX Simulation', durationSec: 4400, source: 'hyrox-sim', splits: [{ label: 'Run 1', sec: 290 }, { label: 'SkiErg', sec: 300 }, { label: 'Run 2', sec: 300 }, { label: 'Sled Push', sec: 190 }] };
const sp2 = movementHistory([...ws, sim], 'sled-push');
check('sim split → its own Sim split metric (not mixed with fresh pieces)', sp2.length === 2 && sp2[1].sim === 190 && sp2[1].race === undefined && sp2[1].fromSim === true);
check('primaryFor falls back to Sim split when no pieces were timed', primaryFor('skierg', movementHistory([sim], 'skierg'))!.key === 'sim' && primaryFor('sled-push', sp2)!.key === 'race');
check('sim: SkiErg shows up as a trained movement', trainedMovements([sim]).some((m) => m.exId === 'skierg'));

// ---------- trends ----------
const t = trendOf(sq, 'top');
check('trend: first → last change and %', t.n === 3 && t.firstV === 100 && t.lastV === 107.5 && t.change === 7.5 && near(t.pct, 7.5) && t.improved === true && t.best === sq[1]);
const ts = trendOf([...sp2, { ...sp2[0], date: '2026-10-01T10:00:00.000Z', day: '2026-10-01', race: 180 }], 'race');
check('trend on a lower-is-better metric: faster = improved, best = lowest', ts.improved === true && ts.bestV === 180 && (ts.change || 0) < 0);
check('trend with one point: no direction', trendOf(pl, 'hold').improved === undefined && trendOf([], 'hold').n === 0);
check('inRange 12 wk keeps only recent points', inRange(sq, '12w', '2026-12-01').length === 1 && inRange(sq, 'all', '2026-12-01').length === 3);

// ---------- compare / signal ----------
check('compare: +1 rep is up, same reps is same', compareValues('best', 20, 21) === 'up' && compareValues('best', 20, 20) === 'same');
check('compare: < 1% load change is noise', compareValues('e1rm', 100, 100.5) === 'same' && compareValues('e1rm', 100, 102) === 'up' && compareValues('e1rm', 100, 97) === 'down');
check('compare: faster race time is up', compareValues('race', 200, 190) === 'up' && compareValues('race', 190, 200) === 'down');
const sig = strengthSignal(ws, '2026-09-08', '2026-09-30');
check('signal: only movements trained in both periods count', sig.tracked === 1 && sig.items[0].exId === 'back-squat' && sig.items[0].verdict === 'up', sig);
check('signal period is the same length just before', sig.prevTo === '2026-09-07' && sig.prevFrom === '2026-08-16');

// ---------- formatting ----------
check('fmt kg → lb in imperial', fmtMetric(100, metricDef('top'), 'imperial', 'imperial') === '220.5 lb' && fmtMetric(100, metricDef('top'), 'metric', 'metric') === '100 kg');
check('fmt reps / time / delta', fmtMetric(1, metricDef('best'), 'metric', 'metric') === '1 rep' && fmtMetric(80, metricDef('race'), 'metric', 'metric') === '1:20' && fmtDelta(-10, metricDef('race'), 'metric', 'metric') === '−0:10' && fmtDelta(2.5, metricDef('top'), 'metric', 'metric') === '+2.5 kg');

// ---------- PRs carry the workout id (used by post-workout badges) ----------
const prs = personalRecords({ workouts: ws, steps: [] } as unknown as DataState, 'metric');
const e1 = prs.find((p) => p.key === 'e:back-squat');
check('PR knows which workout set it', !!e1 && e1.wid === ws[2].id);
check('lower-is-better PRs are flagged', personalRecords({ workouts: [W('2026-09-01', [], { type: 'run', distanceM: 5000, durationSec: 1500 })], steps: [] } as unknown as DataState, 'metric').find((p) => p.key === 'p:run')?.lower === true);

// ---------- demo data has 12 weeks of progressive history ----------
const sample = readFileSync(new URL('../src/lib/sample.ts', import.meta.url), 'utf8');
check('demo data adds 8 earlier weeks + an earlier HYROX sim', /Eight earlier weeks/.test(sample) && /SAMPLE_TAG}-sim0/.test(sample));
check('demo strength progresses gently (no 60 → 120 kg jumps)', /85 \+ wk \* 2\.5/.test(sample));
const ui = readFileSync(new URL('../src/pages/ExerciseDetail.tsx', import.meta.url), 'utf8');
check('exercise page shows a progress chart with ranges and metric chips', /TrendChart/.test(ui) && /RANGES/.test(ui) && /aria-pressed/.test(ui));
check('est. 1RM is labelled as an estimate', /not a tested max/.test(readFileSync(new URL('../src/lib/overload.ts', import.meta.url), 'utf8')));

console.log(failed ? `\n${failed} FAILED` : '\nall overload checks passed');
if (failed) process.exit(1);
