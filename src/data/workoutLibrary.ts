// Built-in workout templates: one-off HYROX and hybrid sessions you can start in one tap (no program to follow).
// Same block shape as program sessions, so the logger, overload tracking and PRs work the same way.
import type { WorkoutType } from '../lib/types';
import type { Block } from './programs';

export type LibKind = 'hyrox' | 'hybrid' | 'recovery';
export interface LibWorkout {
  id: string; name: string; kind: LibKind; type: WorkoutType; level: 'Beginner' | 'Intermediate' | 'Advanced';
  minutes: number; focus: string; equipment: string[]; summary: string; how: string[]; blocks: Block[];
  /** Optional: an existing timer that fits (opens alongside the logger). */
  timer?: string;
}

const run = (m: number, note?: string): Block => ({ exId: 'run-easy', sets: 1, distanceM: m, note });
/** A race-pace 1 km run inside a HYROX rehearsal. */
const raceRun = (n: number): Block => ({ exId: 'run-tempo', sets: 1, distanceM: 1000, note: `Run ${n} · race pace` });

export const LIBRARY: LibWorkout[] = [
  {
    id: 'hx-front-half', name: 'HYROX Front-Half Sim', kind: 'hyrox', type: 'hyrox', level: 'Intermediate', minutes: 40, focus: 'Race rehearsal · runs 1–4',
    equipment: ['SkiErg', 'Sled', 'Open floor'], summary: 'The first half of a HYROX race in order: 4 × (1 km run + station). Rehearse pacing and transitions.',
    how: ['Run each 1 km at the pace you plan to race, not faster.', 'Go straight from run to station, like race day.', 'Log each station time in the Seconds column to track it.', 'Loads: use your division (Settings › HYROX division), or lighter while you learn the movements.'],
    blocks: [raceRun(1), { exId: 'skierg', sets: 1, distanceM: 1000 }, raceRun(2), { exId: 'sled-push', sets: 1, distanceM: 50, note: '4 × 12.5 m' }, raceRun(3), { exId: 'sled-pull', sets: 1, distanceM: 50, note: '4 × 12.5 m' }, raceRun(4), { exId: 'bbj', sets: 1, distanceM: 80 }],
  },
  {
    id: 'hx-back-half', name: 'HYROX Back-Half Sim', kind: 'hyrox', type: 'hyrox', level: 'Intermediate', minutes: 45, focus: 'Race rehearsal · runs 5–8',
    equipment: ['Rower', 'Kettlebells', 'Sandbag', 'Wall ball'], summary: 'The second half of the race: 4 × (1 km run + row, farmers carry, sandbag lunges, wall balls). Where races are won or lost.',
    how: ['Start the first run at race pace even though you feel fresh.', 'Break wall balls into planned sets (for example 5 × 20) before you start.', 'Log station times in Seconds to compare next time.'],
    blocks: [raceRun(5), { exId: 'row', sets: 1, distanceM: 1000 }, raceRun(6), { exId: 'farmers', sets: 1, distanceM: 200 }, raceRun(7), { exId: 'sb-lunge', sets: 1, distanceM: 100 }, raceRun(8), { exId: 'wall-ball', sets: 1, reps: 100 }],
  },
  {
    id: 'hx-compromised', name: 'Compromised Running Ladder', kind: 'hyrox', type: 'hyrox', level: 'Intermediate', minutes: 40, focus: 'Running on tired legs',
    equipment: ['Wall ball', 'Sled or kettlebells'], summary: 'Run 1 km straight off a station, four times. Teaches you to find race pace when your legs are loaded.',
    how: ['Hold one steady pace for every 1 km; note how long the first 200 m takes to settle.', 'Rest 2 min after each run.', 'No sled? Swap in 40 m of heavy farmers carry.'],
    blocks: [{ exId: 'wall-ball', sets: 1, reps: 30 }, raceRun(1), { exId: 'sled-push', sets: 1, distanceM: 50 }, raceRun(2), { exId: 'wall-ball', sets: 1, reps: 30 }, raceRun(3), { exId: 'sb-lunge', sets: 1, distanceM: 50 }, raceRun(4)],
  },
  {
    id: 'hx-sled-carry', name: 'Sled & Carry Strength', kind: 'hyrox', type: 'hyrox', level: 'Intermediate', minutes: 45, focus: 'Station strength',
    equipment: ['Sled', 'Kettlebells', 'Sandbag'], summary: 'Heavy, short pieces on the strength stations. Build them up over the weeks and watch your sled and carry loads climb.',
    how: ['Pick a load you can move with good form for each piece; add weight when every piece feels smooth.', 'Rest 90–120 s between pieces.', 'Log the load (kg/lb) and time for each piece.'],
    blocks: [{ exId: 'sled-push', sets: 6, distanceM: 25 }, { exId: 'sled-pull', sets: 6, distanceM: 25 }, { exId: 'farmers', sets: 4, distanceM: 50 }, { exId: 'sb-lunge', sets: 3, distanceM: 25 }],
  },
  {
    id: 'hx-erg-engine', name: 'Erg Engine Intervals', kind: 'hyrox', type: 'hyrox', level: 'Intermediate', minutes: 40, focus: 'SkiErg + rower',
    equipment: ['SkiErg', 'Rower'], summary: 'Alternate 500 m on the SkiErg and the rower. Builds the engine for two of the eight stations.',
    how: ['Each 500 m a little faster than your race pace for 1000 m.', 'Rest 1 min between pieces.', 'Log each time in Seconds; your race-distance times update from them (marked est.).'],
    blocks: [{ exId: 'skierg', sets: 5, distanceM: 500 }, { exId: 'row', sets: 5, distanceM: 500 }],
  },
  {
    id: 'hx-wall-balls', name: 'Wall Ball + Run Repeats', kind: 'hyrox', type: 'hyrox', level: 'Beginner', minutes: 30, focus: 'The last station',
    equipment: ['Wall ball', 'Target'], summary: 'Five rounds of 20 wall balls and a 200 m run. Gets you used to the finish of a race.',
    how: ['Use a lighter ball or lower target while learning; full depth on every squat.', 'Run the 200 m easy enough to start the next set without a long break.'],
    blocks: [{ exId: 'wall-ball', sets: 5, reps: 20 }, { exId: 'run-easy', sets: 5, distanceM: 200 }],
  },
  {
    id: 'hy-legs-run', name: 'Legs + Run Brick', kind: 'hybrid', type: 'hybrid', level: 'Intermediate', minutes: 60, focus: 'Strength, then aerobic',
    equipment: ['Barbell', 'Rack'], summary: 'Squat and hinge strength, then an easy run on the same day. A classic hybrid pairing that keeps hard days hard and easy days easy.',
    how: ['Squat: work up to 4 sets of 5 with 1–2 reps in reserve.', 'Rest 2–3 min between heavy sets.', 'Then run easy: you should be able to talk.'],
    blocks: [{ exId: 'back-squat', sets: 4, reps: 5 }, { exId: 'rdl', sets: 3, reps: 8 }, { exId: 'walk', sets: 1, distanceM: 400, note: 'Transition walk' }, run(4000, 'Easy, conversational')],
  },
  {
    id: 'hy-upper-engine', name: 'Upper Strength + Bike Engine', kind: 'hybrid', type: 'hybrid', level: 'Intermediate', minutes: 55, focus: 'Push, pull, then intervals',
    equipment: ['Barbell', 'Pull-up bar', 'Air or indoor bike'], summary: 'Bench, pull-ups and overhead press, finished with short hard bike intervals.',
    how: ['Strength first, while you are fresh.', 'Bike: 30 s hard, 90 s easy, 6 times.', 'Stop the intervals early if your form or power drops a lot.'],
    blocks: [{ exId: 'bench', sets: 4, reps: 6 }, { exId: 'pull-up', sets: 4, reps: 6 }, { exId: 'ohp', sets: 3, reps: 8 }, { exId: 'assault-bike', sets: 6, timeSec: 30, note: '30 s hard / 90 s easy' }],
  },
  {
    id: 'hy-cali-run', name: 'Calisthenics + Run Intervals', kind: 'hybrid', type: 'hybrid', level: 'Beginner', minutes: 45, focus: 'Bodyweight + speed',
    equipment: ['Pull-up bar'], summary: 'A bodyweight strength block and 6 × 400 m. Nothing but a bar and somewhere to run.',
    how: ['Stop each strength set 1–2 reps before failure.', 'Run the 400s at a hard but even pace; walk 90 s between them.'],
    blocks: [{ exId: 'push-up', sets: 4, reps: 12 }, { exId: 'pull-up', sets: 4, reps: 5, note: 'Band or negatives if needed' }, { exId: 'lunge', sets: 3, reps: 10, note: 'per leg' }, { exId: 'plank', sets: 3, timeSec: 45 }, { exId: 'run-intervals', sets: 6, distanceM: 400 }],
  },
  {
    id: 'hy-full-body', name: 'Full-Body Hybrid Circuit', kind: 'hybrid', type: 'hybrid', level: 'Intermediate', minutes: 35, focus: 'Strength-endurance',
    equipment: ['Kettlebell', 'Rower'], summary: 'Four rounds of swings, thrusters, burpees and a 250 m row. Works on every-minute style or for time.',
    how: ['Pick weights you can move for every rep without stopping for long.', 'Rest 1 min between rounds, or race it for time with the stopwatch.'],
    blocks: [{ exId: 'kb-swing', sets: 4, reps: 15 }, { exId: 'thruster', sets: 4, reps: 10 }, { exId: 'burpee', sets: 4, reps: 10 }, { exId: 'row', sets: 4, distanceM: 250 }],
  },
  {
    id: 'rc-flush', name: 'Easy Recovery Flush', kind: 'recovery', type: 'cardio', level: 'Beginner', minutes: 30, focus: 'Easy day',
    equipment: ['Bike or walk'], summary: 'Easy spin or walk plus a little core and glute work. For the day after a hard session.',
    how: ['Keep it truly easy: you could breathe through your nose the whole time.', 'Follow with the post-run / ride stretch if you like.'],
    blocks: [{ exId: 'stationary-bike', sets: 1, timeSec: 1200, note: 'Easy · or a 20 min walk' }, { exId: 'dead-bug', sets: 2, reps: 10 }, { exId: 'glute-bridge', sets: 2, reps: 15 }],
  },
];
export const libById = (id: string) => LIBRARY.find((x) => x.id === id);
export const LIB_KINDS: { v: LibKind | 'all'; label: string }[] = [{ v: 'all', label: 'All' }, { v: 'hyrox', label: 'HYROX' }, { v: 'hybrid', label: 'Hybrid' }, { v: 'recovery', label: 'Easy day' }];
