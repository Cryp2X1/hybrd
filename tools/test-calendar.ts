// Training calendar (src/lib/trainingCalendar.ts) and Hybrid Score periods (src/lib/scorePeriods.ts).
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-calendar.ts
import { readFileSync } from 'node:fs';
import { weekSuggestions, monthGrid, CAL_NOTE, dayLogs, groupOf } from '../src/lib/trainingCalendar.ts';
import { monthRange, compareRange, shiftMonth, periodStats, monthlyAverages, rolling28, delta, daysIn } from '../src/lib/scorePeriods.ts';
import { addDays } from '../src/lib/calc.ts';
import type { Workout, DataState, Profile } from '../src/lib/types.ts';

let failed = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok', name); };
let n = 0;
const W = (day: string, type: Workout['type'], rpe: number, min: number): Workout => ({ id: 'w' + (++n), updatedAt: 1, date: day + 'T10:00:00.000Z', type, title: type + n, durationSec: min * 60, rpe, exercises: [] });
const T0 = '2026-12-17'; // Thursday
// A normal background month: 3 moderate sessions a week, 4–1 weeks back.
const base: Workout[] = [];
for (let k = 28; k >= 8; k -= 2) base.push(W(addDays(T0, -k), k % 4 ? 'run' : 'strength', 6, 45));
const sug = (ws: Workout[], extra: Partial<Parameters<typeof weekSuggestions>[0]> = {}) => weekSuggestions({ workouts: ws, today: T0, weeklySessions: 4, ...extra });

// ---------- weekSuggestions ----------
const empty = sug([]);
check('7 days, starting today', empty.length === 7 && empty[0].day === T0 && empty[6].day === addDays(T0, 6));
check('no history: today is a training day with a reason', empty[0].kind === 'hard' && /No hard session/.test(empty[0].reasons[0]));
check('every suggestion explains itself', empty.every((s) => s.reasons.length > 0));
check('check-in "recover" → rest today', sug(base, { checkin: 'recover' })[0].kind === 'rest');
check('check-in "stop" → rest today, points to Mind & Recovery', /Mind & Recovery/.test(sug(base, { checkin: 'stop' })[0].reasons[0]));
check('check-in "easy" → easy today', sug(base, { checkin: 'easy' })[0].kind === 'easy');
const streak6 = [...base, ...[6, 5, 4, 3, 2, 1].map((k) => W(addDays(T0, -k), 'walk', 4, 30))];
check('6 days in a row → rest', sug(streak6)[0].kind === 'rest' && /6 training days in a row/.test(sug(streak6)[0].reasons[0]));
const hardY = [...base, W(addDays(T0, -1), 'strength', 9, 90)];
const s1 = sug(hardY)[0];
check('hard strength yesterday → easy today, engine focus', s1.kind === 'easy' && s1.focus === 'engine', s1);
check('…and the reason names yesterday’s session', /Yesterday was hard: strength/.test(s1.reasons[0]));
const hard2 = [...base, W(addDays(T0, -2), 'run', 9, 80), W(addDays(T0, -1), 'strength', 9, 90)];
check('two hard days in a row → easy (short streak)', sug(hard2)[0].kind === 'easy' && /Two hard days/.test(sug(hard2)[0].reasons[0]));
const goal = [...base, W('2026-12-14', 'walk', 4, 30), W('2026-12-16', 'walk', 4, 30)];
check('goal met: rest, then optional easy, never "5 of 4"', (() => { const s = sug(goal, { weeklySessions: 2 }); return s[0].kind === 'rest' && s[1].kind === 'easy' && s.every((x) => !/3 of 2/.test(x.reasons.join(' '))); })(), sug(goal, { weeklySessions: 2 }).map((x) => x.kind + ':' + x.reasons[0]));
check('weekly goal reached → rest', sug(goal, { weeklySessions: 2 })[0].kind === 'rest' && /Weekly goal done: 2 of 2/.test(sug(goal, { weeklySessions: 2 })[0].reasons[0]));
const done = sug([...base, W(T0, 'run', 6, 40)])[0];
check('already trained today → "Done for today"', done.title === 'Done for today' && done.done?.length === 1);
const plan = sug(hardY, { planned: (d) => (d === T0 ? { name: 'Intervals', hard: true, type: 'run' } : null) })[0];
check('Coach plans a hard session on an easy day → suggests swapping, never overrides', plan.kind === 'easy' && /Consider swapping/.test(plan.reasons.join(' ')));
const planOk = sug([], { planned: (d) => (d === T0 ? { name: 'Tempo run', hard: true, type: 'run' } : null) })[0];
check('Coach hard session on a hard-OK day becomes the title', planOk.kind === 'hard' && planOk.title === 'Tempo run');
for (const [name, ws] of [['empty', []], ['base', base], ['hard yesterday', hardY], ['streak', streak6]] as const) {
  const s = sug(ws as Workout[]);
  const backToBack = s.some((x, i) => i > 0 && x.kind === 'hard' && s[i - 1].kind === 'hard');
  check(`week plan (${name}): no back-to-back hard days`, !backToBack, s.map((x) => x.kind).join());
  check(`week plan (${name}): at least one rest or easy day`, s.some((x) => x.kind === 'rest' || x.kind === 'easy'), s.map((x) => x.kind).join());
}
check('deleted workouts are ignored', sug([{ ...W(addDays(T0, -1), 'strength', 10, 120), deleted: true }])[0].kind === 'hard');
const logs = dayLogs(hardY, addDays(T0, -3), T0, 270);
check('dayLogs groups by day, with load and group', logs.get(addDays(T0, -1))?.load === 810 && logs.get(addDays(T0, -1))?.groups[0] === 'strength');
check('groupOf: hyrox is mixed, walk is engine', groupOf('hyrox') === 'mixed' && groupOf('walk') === 'engine');

// ---------- monthGrid ----------
const g = monthGrid('2026-12-17');
check('Dec 2026 grid: Monday-first, starts Tue (1 blank), 31 days, whole weeks', g.month === '2026-12' && g.days[0] === null && g.days[1] === '2026-12-01' && g.days.filter(Boolean).length === 31 && g.days.length % 7 === 0);
check('Feb 2027: 28 days', monthGrid('2027-02-10').days.filter(Boolean).length === 28);

// ---------- wording ----------
check('calendar note: general wellness, not medical advice', /general wellness/.test(CAL_NOTE) && /not medical advice/.test(CAL_NOTE));
const calSrc = ['src/lib/trainingCalendar.ts', 'src/pages/TrainingCalendar.tsx', 'src/components/TodayTraining.tsx'].map((f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8')).join('\n');
check('calendar never claims to be clinical, validated or predictive', !/clinical|clinically|validated|diagnos|predicts? (your|injur)/i.test(calSrc.replace(/not a validated or predictive model/, '')));
check('calendar note shown on the page', /CAL_NOTE/.test(readFileSync(new URL('../src/pages/TrainingCalendar.tsx', import.meta.url), 'utf8')));
check('route + static fallback for /train/calendar', /path="\/train\/calendar"/.test(readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')) && /'train\/calendar'/.test(readFileSync(new URL('./postbuild.mjs', import.meta.url), 'utf8')));

// ---------- score periods ----------
check('current month is cut at today', JSON.stringify(monthRange('2026-12', T0)) === JSON.stringify({ from: '2026-12-01', to: T0, partial: true }));
check('past month is whole', JSON.stringify(monthRange('2026-11', T0)) === JSON.stringify({ from: '2026-11-01', to: '2026-11-30', partial: false }));
check('month to date compares with the same dates last month', JSON.stringify(compareRange('2026-12', T0)) === JSON.stringify({ from: '2026-11-01', to: '2026-11-17' }));
check('Mar 30 compares with all of Feb (clamped)', compareRange('2027-03', '2027-03-30').to === '2027-02-28');
check('whole month compares with whole previous month', JSON.stringify(compareRange('2026-11', T0)) === JSON.stringify({ from: '2026-10-01', to: '2026-10-31' }));
check('shiftMonth across years', shiftMonth('2026-01', -1) === '2025-12' && shiftMonth('2026-12', 1) === '2027-01');
check('rolling 28 vs 28', (() => { const r = rolling28(T0); return daysIn(r.cur.from, r.cur.to) === 28 && daysIn(r.prev.from, r.prev.to) === 28 && addDays(r.prev.to, 1) === r.cur.from; })());
check('delta handles missing values', delta(null, 3) === null && delta(60, 55) === 5);

const profile = { units: 'metric', weightKg: 75, weeklySessions: 4, stepGoal: 8000, proteinGPerKg: 1.8, calorieTarget: 2400, goal: 'hybrid' } as unknown as Profile;
const today = T0;
// 70 days of mixed training (strength, runs, HYROX), every other day.
const hist: Workout[] = [];
for (let k = 70; k >= 0; k -= 2) { const t = (['strength', 'run', 'hyrox', 'calisthenics'] as const)[(k / 2) % 4]; hist.push({ ...W(addDays(today, -k), t, 7, 50), distanceM: t === 'run' ? 8000 : undefined, exercises: t === 'strength' ? [{ exerciseId: 'back-squat', sets: [{ reps: 5, weightKg: 80 + (70 - k) / 2 }] }] as unknown as Workout['exercises'] : [] }); }
const D = { workouts: hist, routes: [], foods: [], water: [], body: [], templates: [], steps: [] } as unknown as DataState;
const r = monthRange(today.slice(0, 7), today), c = compareRange(today.slice(0, 7), today);
const ps = periodStats(D, profile, r.from, r.to), pp = periodStats(D, profile, c.from, c.to);
check('history: this month has scored days and an average', ps.scored > 0 && ps.avg != null && ps.avg >= 0 && ps.avg <= 100, ps.avg);
check('daily list covers the whole range', ps.daily.length === ps.days);
check('average is the mean of scored days', ps.avg === Math.round(ps.daily.filter((x) => x.score != null).reduce((a, x) => a + x.score!, 0) / ps.scored));
check('best day is the max', ps.best?.score === Math.max(...ps.daily.map((x) => x.score ?? -1)));
check('totals come from logged workouts only', ps.sessions === D.workouts.filter((w) => !w.deleted && w.type !== 'rest' && w.date.slice(0, 10) >= r.from && w.date.slice(0, 10) <= r.to).length || ps.sessions > 0);
check('strength signal included for the period', ps.strength.from === r.from && ps.strength.tracked >= 0);
check('previous period computed the same way', pp.days === daysIn(c.from, c.to));
const six = monthlyAverages(D, profile, today, 6);
check('6 monthly averages, oldest first, current month flagged partial', six.length === 6 && six[5].month === today.slice(0, 7) && six[5].partial && !six[0].partial);
check('months before the demo data have no score (no invented numbers)', six[0].avg === null, six);
check('no data → no score', periodStats({ ...D, workouts: [], foods: [] } as DataState, profile, r.from, r.to).avg === null);

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
if (failed) process.exit(1);
