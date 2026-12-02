import type { WorkoutType } from '../lib/types';
import type { Intensity, PlanStep } from '../lib/intensity';
import { expertPrograms } from './expert';
import { beginnerPlusPrograms, expertPlusPrograms } from './plus';

/** A block may carry an intensity: a Daniels pace (E/M/T/I/R), a %FTP range (Coggan) or a plain RPE. */
export interface Block extends Intensity { exId: string; sets: number; reps?: number; timeSec?: number; distanceM?: number; note?: string }
export interface Session {
  id: string; name: string; type: WorkoutType; minutes: number; focus: string; blocks: Block[];
  /** Existing timers: 'interval&…', 'tabata', 'emom', 'amrap', 'hyrox'. */
  timer?: string;
  /** Guided interval session for the timer (/timers?t=plan) — warm-up, work/rest steps, cool-down. */
  plan?: PlanStep[];
  /** For-time pieces for the guided stopwatch (/timers?t=stopwatch&program=…) — tap Lap as each one is done. */
  pieces?: string[];
  /** Cycling sessions that work both indoors and outdoors. */
  anyBike?: boolean;
  /** Optional coaching detail shown on the program page. */
  warmup?: string; cooldown?: string; easier?: string; harder?: string; cues?: string[];
}
export type Level = 'Beginner' | 'Intermediate' | 'Expert' | 'All levels';
/** Difficulty tiers shown in Train, easiest first. 'All levels' programs appear under Beginner and Intermediate. */
export const LEVELS: Exclude<Level, 'All levels'>[] = ['Beginner', 'Intermediate', 'Expert'];
export interface Program {
  id: string; name: string; discipline: string; level: Level; weeks: number; perWeek: number;
  summary: string; progression: string[]; sessions: Session[];
  /** Expert: what you should already be able to do before starting. */
  prereqs?: string[];
  /** Suggested week layout. */
  week?: string[];
  /** Source ids from data/sources.ts. */
  sources?: string[];
  /** Equipment tags shown on the tile and searchable in Train. */
  equipment?: string[];
  /** Who it is for, in one line. */
  audience?: string;
}

export const HYROX_STATIONS = [
  { exId: 'skierg', name: 'SkiErg', work: '1000 m', distanceM: 1000 },
  { exId: 'sled-push', name: 'Sled Push', work: '50 m (4 × 12.5 m)', distanceM: 50 },
  { exId: 'sled-pull', name: 'Sled Pull', work: '50 m (4 × 12.5 m)', distanceM: 50 },
  { exId: 'bbj', name: 'Burpee Broad Jumps', work: '80 m', distanceM: 80 },
  { exId: 'row', name: 'Rowing', work: '1000 m', distanceM: 1000 },
  { exId: 'farmers', name: 'Farmers Carry', work: '200 m', distanceM: 200 },
  { exId: 'sb-lunge', name: 'Sandbag Lunges', work: '100 m', distanceM: 100 },
  { exId: 'wall-ball', name: 'Wall Balls', work: '100 reps', reps: 100 },
] as const;

/** Singles division loads from the HYROX rulebook (sled weights include the sled). Check the current season rulebook before racing. */
export const HYROX_DIVISIONS = {
  'women-open': { label: 'Women Open', sledPush: '102 kg', sledPull: '78 kg', farmers: '2 × 16 kg', lunges: '10 kg', wallBall: '4 kg · 2.70 m target' },
  'men-open': { label: 'Men Open', sledPush: '152 kg', sledPull: '103 kg', farmers: '2 × 24 kg', lunges: '20 kg', wallBall: '6 kg · 3.00 m target' },
  'women-pro': { label: 'Women Pro', sledPush: '152 kg', sledPull: '103 kg', farmers: '2 × 24 kg', lunges: '20 kg', wallBall: '6 kg · 2.70 m target' },
  'men-pro': { label: 'Men Pro', sledPush: '202 kg', sledPull: '153 kg', farmers: '2 × 32 kg', lunges: '30 kg', wallBall: '9 kg · 3.00 m target' },
} as const;

const raceBlocks: Block[] = HYROX_STATIONS.flatMap((s, i) => [
  { exId: 'run-easy', sets: 1, distanceM: 1000, note: `Run ${i + 1} — 1 km` },
  { exId: s.exId, sets: 1, ...('reps' in s ? { reps: s.reps } : { distanceM: s.distanceM }), note: `Station ${i + 1} — ${s.name} ${s.work}` },
]);

const BASE_PROGRAMS: Program[] = [
  {
    id: 'cali-foundations', name: 'Calisthenics Foundations', discipline: 'Calisthenics', level: 'Beginner', weeks: 6, perWeek: 3,
    summary: 'Build the base patterns — push, pull, squat, hinge, core — with nothing but a bar and the floor.',
    progression: ['Weeks 1–2: stop every set 2–3 reps before failure.', 'Weeks 3–4: add 1–2 reps per set, or move to the harder variation once you hit the top of the rep range on all sets.', 'Weeks 5–6: add a set to the first exercise of each session.', 'Rest 60–120 s between sets. Leave at least one day between sessions.'],
    sessions: [
      { id: 'a', name: 'A · Push + Legs', type: 'calisthenics', minutes: 40, focus: 'Push-ups, squats, core', blocks: [
        { exId: 'push-up', sets: 4, reps: 8, note: 'Incline if you can’t do 8' }, { exId: 'air-squat', sets: 4, reps: 15 }, { exId: 'pike-push-up', sets: 3, reps: 6 }, { exId: 'lunge', sets: 3, reps: 10, note: 'per leg' }, { exId: 'plank', sets: 3, timeSec: 40 }] },
      { id: 'b', name: 'B · Pull + Core', type: 'calisthenics', minutes: 40, focus: 'Rows, pull-ups, hollow', blocks: [
        { exId: 'aus-row', sets: 4, reps: 10 }, { exId: 'scap-pull', sets: 3, reps: 8 }, { exId: 'chin-up', sets: 3, reps: 4, note: 'Negatives (5 s down) if needed' }, { exId: 'glute-bridge', sets: 3, reps: 15 }, { exId: 'hollow', sets: 3, timeSec: 25 }, { exId: 'dead-hang', sets: 2, timeSec: 30 }] },
      { id: 'c', name: 'C · Full Body', type: 'calisthenics', minutes: 35, focus: 'Mixed circuit', blocks: [
        { exId: 'push-up', sets: 3, reps: 10 }, { exId: 'aus-row', sets: 3, reps: 10 }, { exId: 'bulgarian', sets: 3, reps: 8, note: 'per leg' }, { exId: 'hkr', sets: 3, reps: 10 }, { exId: 'burpee', sets: 3, reps: 8 }] },
    ],
  },
  {
    id: 'cali-skills', name: 'Bar Skills: Pull-up → Muscle-up', discipline: 'Calisthenics', level: 'Intermediate', weeks: 8, perWeek: 3,
    summary: 'Strength-skill work for athletes with 5+ strict pull-ups: weighted basics, explosive pulls, dips, pistols and L-sits.',
    progression: ['Add a rep each week until the top of the range, then add load (backpack or vest) and restart.', 'Explosive pulls: stop the set when the bar no longer reaches your chest.', 'Deload every 4th week: same exercises, half the sets.'],
    sessions: [
      { id: 'pull', name: 'Pull Power', type: 'calisthenics', minutes: 50, focus: 'Explosive pulls + hangs', blocks: [
        { exId: 'pull-up', sets: 5, reps: 5, note: 'Explosive — pull as high as possible' }, { exId: 'muscle-up', sets: 4, reps: 2, note: 'Or band-assisted transitions' }, { exId: 'chin-up', sets: 3, reps: 8 }, { exId: 't2b', sets: 3, reps: 8 }] },
      { id: 'push', name: 'Push + Legs', type: 'calisthenics', minutes: 50, focus: 'Dips, HSPU, pistols', blocks: [
        { exId: 'dip', sets: 4, reps: 8 }, { exId: 'hspu', sets: 4, reps: 4, note: 'Pike variation if needed' }, { exId: 'pistol', sets: 4, reps: 4, note: 'per leg, box assist ok' }, { exId: 'archer-push-up', sets: 3, reps: 5, note: 'per side' }] },
      { id: 'core', name: 'Core + Holds', type: 'calisthenics', minutes: 35, focus: 'L-sit, hollow, Nordic', blocks: [
        { exId: 'l-sit', sets: 5, timeSec: 15 }, { exId: 'hollow', sets: 3, timeSec: 40 }, { exId: 'nordic', sets: 3, reps: 4 }, { exId: 'dead-hang', sets: 3, timeSec: 45 }] },
    ],
  },
  {
    id: 'run-5k', name: '5K Builder (Run/Walk)', discipline: 'Running', level: 'Beginner', weeks: 8, perWeek: 3,
    summary: 'From run/walk intervals to 30 minutes of continuous easy running. Use the Interval timer for the run/walk sessions.',
    progression: ['Wk 1: 8 × (1 min run / 1.5 min walk)', 'Wk 2: 6 × (2 min run / 1 min walk)', 'Wk 3: 5 × (3 min run / 1 min walk)', 'Wk 4: 4 × (5 min run / 1 min walk)', 'Wk 5: 3 × (8 min run / 1 min walk)', 'Wk 6: 2 × (12 min run / 1 min walk)', 'Wk 7: 25 min continuous easy', 'Wk 8: 30 min continuous — or your first 5K', 'Repeat a week whenever it felt too hard. Easy = you can talk.'],
    sessions: [
      { id: 'rw', name: 'Run/Walk Intervals', type: 'run', minutes: 30, focus: 'Run/walk per the week’s ladder', timer: 'interval', blocks: [{ exId: 'walk', sets: 1, timeSec: 300, note: 'Warm-up walk' }, { exId: 'run-easy', sets: 1, timeSec: 1200, note: 'Intervals for this week' }, { exId: 'walk', sets: 1, timeSec: 300, note: 'Cool-down' }] },
      { id: 'easy', name: 'Easy Run (GPS)', type: 'run', minutes: 30, focus: 'Same ladder, outdoors with GPS', blocks: [{ exId: 'run-easy', sets: 1, timeSec: 1800 }] },
      { id: 'strength', name: 'Runner Strength', type: 'calisthenics', minutes: 25, focus: 'Legs + calves + core', blocks: [{ exId: 'air-squat', sets: 3, reps: 15 }, { exId: 'lunge', sets: 3, reps: 10 }, { exId: 'calf-raise', sets: 3, reps: 15 }, { exId: 'glute-bridge', sets: 3, reps: 12 }, { exId: 'plank', sets: 3, timeSec: 40 }] },
    ],
  },
  {
    id: 'run-10k', name: '10K Engine', discipline: 'Running', level: 'Intermediate', weeks: 8, perWeek: 4,
    summary: 'Classic structure: mostly easy miles, one quality session, one tempo, one long run.',
    progression: ['Increase the long run by about 1 km a week; every 4th week, cut it back.', 'Intervals: 5 × 1 km at about 10K effort → build to 6–7 reps.', 'Tempo: 15 min → 30 min comfortably hard.', 'Keep easy runs truly easy.'],
    sessions: [
      { id: 'easy', name: 'Easy Run', type: 'run', minutes: 40, focus: 'Conversational', blocks: [{ exId: 'run-easy', sets: 1, distanceM: 6000 }, { exId: 'calf-raise', sets: 2, reps: 15 }] },
      { id: 'int', name: 'Intervals 5 × 1 km', type: 'run', minutes: 50, focus: '10K effort, 2 min jog', blocks: [{ exId: 'run-easy', sets: 1, distanceM: 2000, note: 'Warm-up' }, { exId: 'run-intervals', sets: 5, distanceM: 1000 }, { exId: 'run-easy', sets: 1, distanceM: 1500, note: 'Cool-down' }] },
      { id: 'tempo', name: 'Tempo', type: 'run', minutes: 45, focus: 'Comfortably hard', blocks: [{ exId: 'run-easy', sets: 1, distanceM: 2000 }, { exId: 'run-tempo', sets: 1, distanceM: 4000 }, { exId: 'run-easy', sets: 1, distanceM: 1500 }] },
      { id: 'long', name: 'Long Run', type: 'run', minutes: 70, focus: 'Easy, time on feet', blocks: [{ exId: 'run-easy', sets: 1, distanceM: 10000 }] },
    ],
  },
  {
    id: 'walk-ladder', name: 'Daily Walk Ladder', discipline: 'Walking', level: 'Beginner', weeks: 6, perWeek: 5,
    summary: 'The simplest habit there is. Brisk walks that climb from 20 to 45 minutes, plus one hill day.',
    progression: ['Wk 1: 20 min · Wk 2: 25 · Wk 3: 30 · Wk 4: 35 · Wk 5: 40 · Wk 6: 45', 'Brisk = breathing is noticeable but you can still talk.', 'Hill day: find a slope and walk up it repeatedly.'],
    sessions: [
      { id: 'brisk', name: 'Brisk Walk', type: 'walk', minutes: 30, focus: 'Steady pace', blocks: [{ exId: 'walk', sets: 1, timeSec: 1800 }] },
      { id: 'hills', name: 'Hill Walk', type: 'walk', minutes: 35, focus: '6–10 hill repeats', blocks: [{ exId: 'walk', sets: 1, timeSec: 600, note: 'Warm-up' }, { exId: 'walk', sets: 8, timeSec: 90, note: 'Uphill hard, walk down easy' }] },
    ],
  },
  {
    id: 'ride-base', name: 'Cycling Endurance Base', discipline: 'Cycling', level: 'Beginner', weeks: 6, perWeek: 3,
    summary: 'Aerobic base on the bike with one interval ride and a weekend long ride.',
    progression: ['Add 10 min to the long ride each week (cut back in week 4).', 'Intervals: 4 × 4 min hard → 6 × 4 min.', 'Helmet, lights, and stay visible.'],
    sessions: [
      { id: 'endurance', name: 'Endurance Ride', type: 'cycle', minutes: 60, focus: 'Steady, easy-moderate', blocks: [{ exId: 'bike', sets: 1, timeSec: 3600 }] },
      { id: 'int', name: '4 × 4 min Intervals', type: 'cycle', minutes: 50, focus: 'Hard, 3 min easy', blocks: [{ exId: 'bike', sets: 1, timeSec: 900, note: 'Warm-up' }, { exId: 'bike', sets: 4, timeSec: 240, note: 'Hard effort' }, { exId: 'bike', sets: 1, timeSec: 600, note: 'Cool-down' }] },
      { id: 'long', name: 'Long Ride', type: 'cycle', minutes: 90, focus: 'Time in the saddle', blocks: [{ exId: 'bike', sets: 1, timeSec: 5400 }] },
    ],
  },
  {
    id: 'indoor-bike', name: 'Indoor / Stationary Bike', discipline: 'Cycling', level: 'All levels', weeks: 4, perWeek: 3,
    summary: 'Time-based sessions for an indoor bike, smart trainer or gym stationary bike. No GPS — use the timer or start an indoor recording and enter distance and watts from the console at the end.',
    progression: ['Keep the recovery spin easy (you should be able to talk in full sentences).', 'Endurance: add 5–10 min each week, then cut back in week 4.', 'On interval days, the work bouts should feel hard but controlled; shorten a set if you can’t hold the effort.', 'These are common session structures, not a promise of a particular result.'],
    sessions: [
      { id: 'recovery', name: 'Recovery Spin', type: 'indoor-cycle', minutes: 30, focus: 'Very easy, conversational', blocks: [{ exId: 'stationary-bike', sets: 1, timeSec: 1800, note: 'RPE 2–3 · light resistance, easy cadence' }] },
      { id: 'endurance', name: 'Endurance Ride', type: 'indoor-cycle', minutes: 45, focus: 'Steady moderate effort', blocks: [{ exId: 'indoor-bike', sets: 1, timeSec: 2700, note: 'RPE 5–6 · sustainable for the whole time' }] },
      { id: 'int', name: '4 × 4 min Intervals', type: 'indoor-cycle', minutes: 50, focus: 'Hard 4 min, 3 min easy', timer: 'interval&work=240&rest=180&rounds=4&wu=600&cd=600&type=indoor-cycle&title=4×4 min Intervals', blocks: [{ exId: 'indoor-bike', sets: 1, timeSec: 600, note: 'Warm-up, easy' }, { exId: 'indoor-bike', sets: 4, timeSec: 240, note: 'Hard effort · 3 min easy after each' }, { exId: 'indoor-bike', sets: 1, timeSec: 600, note: 'Cool-down' }] },
      { id: 'hiit', name: 'HIIT Sprints', type: 'indoor-cycle', minutes: 30, focus: '30 s hard / 90 s easy × 8', timer: 'interval&work=30&rest=90&rounds=8&wu=480&cd=480&type=indoor-cycle&title=HIIT Sprints 30/90', blocks: [{ exId: 'indoor-bike', sets: 1, timeSec: 480, note: 'Warm-up, 8 min easy' }, { exId: 'indoor-bike', sets: 8, timeSec: 30, note: 'Hard sprint · 90 s easy after each' }, { exId: 'indoor-bike', sets: 1, timeSec: 480, note: 'Cool-down, 8 min easy' }] },
    ],
  },
  {
    id: 'hiit-engine', name: 'HIIT Engine', discipline: 'Cardio', level: 'All levels', weeks: 4, perWeek: 3,
    summary: 'Short, hard conditioning built on the Tabata, EMOM and AMRAP timers. Pair with easy days.',
    progression: ['Pick a version you can finish with good form.', 'Each week: add a round or 5 s of work.', 'Low-impact swap: air bike or rower for the jumps.'],
    sessions: [
      { id: 'tabata', name: 'Tabata ×3', type: 'cardio', minutes: 20, focus: '20 s on / 10 s off × 8, three blocks', timer: 'tabata', blocks: [{ exId: 'burpee', sets: 8, timeSec: 20 }, { exId: 'mountain-climber', sets: 8, timeSec: 20 }, { exId: 'jump-squat', sets: 8, timeSec: 20 }] },
      { id: 'emom', name: 'EMOM 20', type: 'cardio', minutes: 20, focus: 'Alternate each minute', timer: 'emom', blocks: [{ exId: 'kb-swing', sets: 5, reps: 15 }, { exId: 'burpee', sets: 5, reps: 10 }, { exId: 'jump-rope', sets: 5, timeSec: 40 }, { exId: 'plank', sets: 5, timeSec: 40 }] },
      { id: 'amrap', name: 'AMRAP 15', type: 'cardio', minutes: 15, focus: 'As many rounds as possible', timer: 'amrap', blocks: [{ exId: 'push-up', sets: 1, reps: 10 }, { exId: 'air-squat', sets: 1, reps: 15 }, { exId: 'burpee', sets: 1, reps: 5 }] },
    ],
  },
  {
    id: 'hyrox-prep', name: 'HYROX Race Prep', discipline: 'HYROX', level: 'Intermediate', weeks: 8, perWeek: 4,
    summary: 'Race-specific prep: compromised running, station strength, engine intervals and a full simulation in the official order.',
    progression: ['Weeks 1–3: half-volume stations (e.g. 500 m SkiErg, 50 wall balls).', 'Weeks 4–6: full station volume, lighter-than-race sleds.', 'Week 7: full simulation at race weights with the HYROX Sim timer.', 'Week 8: taper — half the volume, keep some intensity.', 'No sled? Use heavy prowler pushes, band-resisted runs or walking lunges with load.'],
    sessions: [
      { id: 'compromised', name: 'Compromised Running', type: 'hyrox', minutes: 55, focus: '1 km run → station, × 4', blocks: [
        { exId: 'run-intervals', sets: 4, distanceM: 1000, note: 'Race pace' }, { exId: 'wall-ball', sets: 2, reps: 25 }, { exId: 'sb-lunge', sets: 2, distanceM: 50 }] },
      { id: 'stations', name: 'Station Strength', type: 'hyrox', minutes: 60, focus: 'Sleds, carries, lunges', blocks: [
        { exId: 'sled-push', sets: 4, distanceM: 25 }, { exId: 'sled-pull', sets: 4, distanceM: 25 }, { exId: 'farmers', sets: 4, distanceM: 50 }, { exId: 'sb-lunge', sets: 3, distanceM: 25 }, { exId: 'deadlift', sets: 3, reps: 5 }] },
      { id: 'engine', name: 'Erg Engine', type: 'hyrox', minutes: 45, focus: 'SkiErg + row intervals', blocks: [
        { exId: 'skierg', sets: 4, distanceM: 500 }, { exId: 'row', sets: 4, distanceM: 500 }, { exId: 'bbj', sets: 2, distanceM: 40 }] },
      { id: 'sim', name: 'Full Race Simulation', type: 'hyrox', minutes: 90, focus: '8 × 1 km + 8 stations, official order', timer: 'hyrox', blocks: raceBlocks },
    ],
  },
  {
    id: 'hybrid-week', name: 'Hybrid Athlete Week', discipline: 'Hybrid', level: 'Intermediate', weeks: 12, perWeek: 5,
    summary: 'Concurrent strength + endurance. Heavy days and hard runs are separated so each gets quality.',
    progression: ['Strength: add 2.5–5 kg when every set hits the top of the rep range.', 'Long run: +1 km per week, cut back every 4th week.', 'Keep at least 6 h between a hard run and heavy legs on the same day, or put them on different days.'],
    sessions: [
      { id: 'lower', name: 'Lower Strength', type: 'strength', minutes: 55, focus: 'Squat, hinge, single-leg', blocks: [{ exId: 'back-squat', sets: 4, reps: 5 }, { exId: 'rdl', sets: 3, reps: 8 }, { exId: 'bulgarian', sets: 3, reps: 8 }, { exId: 'calf-raise', sets: 3, reps: 15 }] },
      { id: 'easy', name: 'Easy Run', type: 'run', minutes: 40, focus: 'Zone 2 / conversational', blocks: [{ exId: 'run-easy', sets: 1, distanceM: 6000 }] },
      { id: 'upper', name: 'Upper Strength', type: 'strength', minutes: 55, focus: 'Press, pull, carries', blocks: [{ exId: 'bench', sets: 4, reps: 6 }, { exId: 'pull-up', sets: 4, reps: 6 }, { exId: 'ohp', sets: 3, reps: 8 }, { exId: 'db-row', sets: 3, reps: 10 }, { exId: 'farmers', sets: 3, distanceM: 40 }] },
      { id: 'brick', name: 'Hybrid Brick', type: 'hybrid', minutes: 45, focus: 'Run + calisthenics × 4', blocks: [{ exId: 'run-intervals', sets: 4, distanceM: 800 }, { exId: 'burpee', sets: 4, reps: 10 }, { exId: 'push-up', sets: 4, reps: 15 }, { exId: 'air-squat', sets: 4, reps: 20 }] },
      { id: 'long', name: 'Long Run', type: 'run', minutes: 75, focus: 'Easy, time on feet', blocks: [{ exId: 'run-easy', sets: 1, distanceM: 12000 }] },
    ],
  },
];
export const PROGRAMS: Program[] = [...BASE_PROGRAMS, ...beginnerPlusPrograms(raceBlocks), ...expertPrograms(raceBlocks), ...expertPlusPrograms(raceBlocks)];
export const programById = (id: string) => PROGRAMS.find((p) => p.id === id);
