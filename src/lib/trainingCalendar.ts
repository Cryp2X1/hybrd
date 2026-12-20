// Training calendar: what you did each day, and simple, explainable suggestions for the next 7 days (rest, easy or
// train) from your recent effort, your weekly goal, today's Mind check-in and any HYBRD Coach plan.
// Suggestions only: general wellness guidance, not medical advice and not a validated or predictive model.
import { addDays, dayKeyOf } from './calc';
import { isHard, loadSummary, sessionLoad, typicalSession, type Rec4 } from './mind';
import type { Workout, WorkoutType } from './types';

export type DayKind = 'rest' | 'easy' | 'train' | 'hard';
export type Focus = 'any' | 'engine' | 'strength';
export interface PlannedSession { name: string; hard: boolean; type: WorkoutType }
export interface DaySuggestion { day: string; kind: DayKind; title: string; focus: Focus; reasons: string[]; planned?: PlannedSession | null; done?: Workout[] }
export interface CalendarInput {
  workouts: Workout[]; today: string; weeklySessions: number;
  /** Today's Mind & Recovery check-in recommendation, if there is one. */
  checkin?: Rec4 | null;
  /** The HYBRD Coach session planned for a day, if a plan is active. */
  planned?: (day: string) => PlannedSession | null;
}
export const CAL_NOTE = 'Suggestions use simple rules from your logged effort (session RPE × minutes), your weekly goal and your check-ins. They’re general wellness guidance, not medical advice. Listen to your body, and talk to a professional about pain, illness or injury.';

export const STRENGTH: WorkoutType[] = ['strength', 'calisthenics'];
export const ENGINE: WorkoutType[] = ['run', 'walk', 'cycle', 'indoor-cycle', 'cardio'];
export const MIXED: WorkoutType[] = ['hyrox', 'hybrid'];
export type DayGroup = 'strength' | 'engine' | 'mixed' | 'rest';
export const groupOf = (t: WorkoutType): DayGroup => (STRENGTH.includes(t) ? 'strength' : ENGINE.includes(t) ? 'engine' : MIXED.includes(t) ? 'mixed' : 'rest');

export interface DayLog { day: string; workouts: Workout[]; load: number; hard: boolean; groups: DayGroup[] }
const weekday = (k: string) => new Date(k + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long' });
const mondayOf = (k: string) => addDays(k, -((new Date(k + 'T12:00:00').getDay() + 6) % 7));

/** Logged training per day (oldest → newest) for [from, to]. */
export function dayLogs(workouts: Workout[], from: string, to: string, typical: number): Map<string, DayLog> {
  const m = new Map<string, DayLog>();
  for (const w of workouts) {
    if (w.deleted) continue;
    const k = dayKeyOf(w.date); if (k < from || k > to) continue;
    const d = m.get(k) || { day: k, workouts: [], load: 0, hard: false, groups: [] };
    d.workouts.push(w); d.load += sessionLoad(w).load; d.hard = d.hard || isHard(w, typical);
    const g = groupOf(w.type); if (!d.groups.includes(g)) d.groups.push(g);
    m.set(k, d);
  }
  return m;
}

const describe = (w: Workout) => `${w.title}${w.rpe ? ` (RPE ${w.rpe}, ${Math.round(w.durationSec / 60)} min)` : ` (${Math.round(w.durationSec / 60)} min)`}`;

/** Suggestions for today and the next 6 days. Each one carries the plain-language reasons behind it. */
export function weekSuggestions(inp: CalendarInput): DaySuggestion[] {
  const { workouts, today } = inp;
  const live = workouts.filter((w) => !w.deleted);
  const typical = typicalSession(live, today);
  const logs = dayLogs(live, addDays(today, -27), today, typical);
  const ls = loadSummary(live, today);
  const goal = Math.max(1, Math.min(7, inp.weeklySessions || 4));
  // Simulated state: past days are real; future days assume you follow the suggestion.
  const trained = new Map<string, boolean>(), hard = new Map<string, DayGroup | false>();
  // Days that count toward the weekly goal: real logged days, plus future days only when a training day is suggested.
  const counted = new Map<string, boolean>();
  for (const [k, d] of logs) { const t = d.workouts.some((w) => w.type !== 'rest'); trained.set(k, t); counted.set(k, t); hard.set(k, d.hard ? (d.groups.includes('strength') ? 'strength' : d.groups.includes('engine') ? 'engine' : 'mixed') : false); }
  const out: DaySuggestion[] = [];
  for (let i = 0; i < 7; i++) {
    const day = addDays(today, i);
    const y1 = addDays(day, -1), y2 = addDays(day, -2);
    const planned = inp.planned?.(day) ?? null;
    const reasons: string[] = [];
    let kind: DayKind = 'train'; let focus: Focus = 'any';
    // Today, already trained: show what was done.
    const doneToday = i === 0 ? (logs.get(today)?.workouts.filter((w) => w.type !== 'rest') || []) : [];
    if (doneToday.length) {
      out.push({ day, kind: logs.get(today)!.hard ? 'hard' : 'train', title: 'Done for today', focus: 'any', reasons: [`Logged: ${doneToday.map(describe).join(', ')}.`], planned, done: doneToday });
      continue;
    }
    let streak = 0; for (let k = 1; k <= 14 && trained.get(addDays(day, -k)); k++) streak++;
    const mon = mondayOf(day);
    let weekDays = 0; for (let k = mon; k < day; k = addDays(k, 1)) if (counted.get(k)) weekDays++;
    const daysLeft = 7 - Math.round((new Date(day + 'T12:00:00').getTime() - new Date(mon + 'T12:00:00').getTime()) / 86400000);
    const h1 = hard.get(y1), h2 = hard.get(y2);
    const y1Log = logs.get(y1);
    if (i === 0 && (inp.checkin === 'recover' || inp.checkin === 'stop')) { kind = 'rest'; reasons.push(inp.checkin === 'stop' ? 'Your check-in today flagged something to get checked: skip training and see the steps in Mind & Recovery.' : 'Your check-in today suggests a recovery day.'); }
    else if (streak >= 6) { kind = 'rest'; reasons.push(`${streak} training days in a row. A rest day lets the work sink in.`); }
    else if (h1 && h2) { kind = streak >= 3 ? 'rest' : 'easy'; reasons.push(`Hard sessions on ${weekday(y2)} and ${weekday(y1)}. Two hard days in a row call for an ${kind === 'rest' ? 'off' : 'easy'} day.`); }
    else if (weekDays >= goal) {
      // Goal met: alternate rest with optional easy movement rather than stacking rest days.
      kind = trained.get(y1) ? 'rest' : 'easy';
      reasons.push(`Weekly goal done: ${weekDays} of ${goal} training days this week.`);
      reasons.push(kind === 'rest' ? 'Anything extra is a bonus, so a rest day fits.' : 'Optional: an easy walk, spin or mobility if you feel like moving.');
    }
    else if (h1) {
      kind = 'easy';
      reasons.push(i === 0 && y1Log ? `Yesterday was hard: ${y1Log.workouts.filter((w) => w.type !== 'rest').map(describe).join(', ')}.` : `${weekday(y1)} is a hard day.`);
      reasons.push('Keep 24–48 h between hard sessions; easy movement is fine.');
      focus = h1 === 'strength' ? 'engine' : h1 === 'engine' ? 'strength' : 'any';
    } else if (i === 0 && inp.checkin === 'easy') { kind = 'easy'; reasons.push('Your check-in today suggests going easier.'); }
    else if (i <= 2 && (ls.band === 'spike' || ls.band === 'higher') && ls.ratio != null) {
      kind = 'easy'; reasons.push(`This week’s load is ${ls.band === 'spike' ? 'much ' : ''}higher than your recent normal (${ls.acute7} vs about ${ls.chronicWeekly} a week). Ease into big jumps.`);
    } else {
      // A training day. Hard is fine when the last hard day was 2+ days ago.
      const needed = goal - weekDays;
      if (needed < daysLeft && streak >= 3) { kind = 'rest'; reasons.push(`${streak} days in a row, and ${needed} training day${needed === 1 ? '' : 's'} left for your goal with ${daysLeft} days to go. A good spot for a rest day.`); }
      else {
        kind = 'hard';
        const lastHard = [1, 2, 3, 4, 5, 6, 7].find((k) => hard.get(addDays(day, -k)));
        reasons.push(lastHard ? `${lastHard} days since your last hard session, so a hard one fits.` : 'No hard session in the past week, so a hard one fits.');
        if (needed > 0) reasons.push(`${needed} of ${goal} training days left this week.`);
        const lastG = lastHard ? hard.get(addDays(day, -lastHard)) : false;
        focus = lastG === 'strength' ? 'engine' : lastG === 'engine' ? 'strength' : 'any';
        if (focus !== 'any') reasons.push(`Your last hard day was ${lastG === 'strength' ? 'strength' : 'running or riding'}, so ${focus === 'engine' ? 'an engine session (run, ride, erg)' : 'strength'} keeps things balanced.`);
      }
    }
    if (planned) {
      if (kind === 'hard') reasons.push(`HYBRD Coach planned: ${planned.name}.`);
      else if (planned.hard) reasons.push(`HYBRD Coach planned ${planned.name} here. Consider swapping it with an easier day this week (Coach › Week › Move).`);
      else reasons.push(`HYBRD Coach planned an easy session here (${planned.name}), which fits.`);
    }
    const title = kind === 'rest' ? 'Rest day' : kind === 'easy' ? (focus === 'engine' ? 'Easy cardio' : focus === 'strength' ? 'Easy or light strength' : 'Easy day') : planned ? planned.name : focus === 'engine' ? 'Train · engine' : focus === 'strength' ? 'Train · strength' : 'Train';
    out.push({ day, kind, title, focus, reasons, planned });
    // Assume the suggestion is followed for the following days.
    trained.set(day, kind !== 'rest');
    counted.set(day, kind === 'hard');
    hard.set(day, kind === 'hard' ? (focus === 'strength' ? 'strength' : focus === 'engine' ? 'engine' : 'mixed') : false);
  }
  return out;
}

export const KIND_LABEL: Record<DayKind, string> = { rest: 'Rest', easy: 'Easy', train: 'Train', hard: 'Train hard' };
export const KIND_ICON: Record<DayKind, string> = { rest: 'moon', easy: 'walk', train: 'train', hard: 'bolt' };

/** Month grid: Monday-first weeks covering the month of 'anyDay'. */
export function monthGrid(anyDay: string): { month: string; days: (string | null)[] } {
  const first = anyDay.slice(0, 8) + '01';
  const lead = (new Date(first + 'T12:00:00').getDay() + 6) % 7;
  const days: (string | null)[] = Array(lead).fill(null);
  for (let k = first; k.slice(0, 7) === first.slice(0, 7); k = addDays(k, 1)) days.push(k);
  while (days.length % 7) days.push(null);
  return { month: first.slice(0, 7), days };
}
