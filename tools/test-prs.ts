// Post-workout PRs, milestones, cool-down prompts (src/lib/prs.ts, src/lib/cooldown.ts) and the built-in template
// library (src/data/workoutLibrary.ts). Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-prs.ts
import { readFileSync } from 'node:fs';
import { workoutRecords, workoutMilestones, prKind } from '../src/lib/prs.ts';
import { cooldownFor, COOLDOWN_NOTE } from '../src/lib/cooldown.ts';
import { LIBRARY, libById, LIB_KINDS } from '../src/data/workoutLibrary.ts';
import { exById, blocksToExercises } from '../src/data/exercises.ts';
import type { DataState, Workout } from '../src/lib/types.ts';

let failed = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok', name); };
let n = 0;
const W = (day: string, ex: Workout['exercises'], extra: Partial<Workout> = {}): Workout => ({ id: 'w' + String(++n).padStart(3, '0'), updatedAt: 1, date: day + 'T15:00:00.000Z', type: 'strength', title: 'S' + n, durationSec: 3000, rpe: 6, exercises: ex, ...extra });
const D = (ws: Workout[]): DataState => ({ workouts: ws, routes: [], foods: [], water: [], body: [], templates: [], steps: [] } as unknown as DataState);
const sq = (kg: number, reps = 5) => [{ exId: 'back-squat', name: 'Back squat', sets: [{ reps, weightKg: kg }] }];

// ---------- records ----------
const a = W('2026-11-02', sq(100)), b = W('2026-11-09', sq(105)), c = W('2026-11-16', sq(102.5));
const d = D([a, b, c]);
const ra = workoutRecords(d, a, 'metric', 'metric');
check('first ever session: records are baselines, not PRs', ra.beaten.length === 0 && ra.firsts.some((r) => r.key === 'e:back-squat') && ra.firsts.every((r) => r.first));
const rb = workoutRecords(d, b, 'metric', 'metric');
const e1 = rb.beaten.find((r) => r.key === 'e:back-squat');
check('heavier squat beats the previous est. 1RM and shows the old value', !!e1 && !!e1.prev && /116\.7 kg/.test(e1.prev) && /122\.5 kg/.test(e1.value), rb);
check('heaviest-set PR too', rb.beaten.some((r) => r.key === 'w:back-squat' && r.prev === '100 kg × 5'));
check('strength PRs listed first', rb.beaten[0].key.startsWith('e:'));
check('a lighter session sets no PR', workoutRecords(d, c, 'metric', 'metric').beaten.length === 0);
check('records judged only against earlier workouts (later ones ignored)', workoutRecords(D([a, b, c, W('2026-12-01', sq(150))]), b, 'metric', 'metric').beaten.length >= 2);
check('equal value is not a new PR', workoutRecords(D([a, W('2026-11-03', sq(100))]), { ...a, id: 'zz', date: '2026-11-03T15:00:00.000Z' }, 'metric', 'metric').beaten.length === 0);
check('deleted workouts never count as the old record', workoutRecords(D([{ ...W('2026-10-01', sq(200)), deleted: true }, a]), a, 'metric', 'metric').firsts.some((r) => r.key === 'e:back-squat'));
check('imperial users see lb', /lb/.test(workoutRecords(d, b, 'imperial', 'imperial').beaten[0].value));
// runs: faster pace is a PR (lower is better)
const r1 = W('2026-11-01', [], { type: 'run', distanceM: 5000, durationSec: 1650 }), r2 = W('2026-11-05', [], { type: 'run', distanceM: 5000, durationSec: 1560 });
const rr = workoutRecords(D([r1, r2]), r2, 'metric', 'metric');
check('faster 5K = pace and 5K PRs', rr.beaten.some((r) => r.key === 'p:run') && rr.beaten.some((r) => r.key === '5k'));
// HYROX stations: race-distance pieces and sim splits
const s1 = W('2026-11-01', [{ exId: 'sled-push', name: 'Sled push', sets: [{ distanceM: 25, timeSec: 100, weightKg: 120 }] }], { type: 'hyrox' });
const s2 = W('2026-11-08', [{ exId: 'sled-push', name: 'Sled push', sets: [{ distanceM: 25, timeSec: 92, weightKg: 120 }] }], { type: 'hyrox' });
const rs = workoutRecords(D([s1, s2]), s2, 'metric', 'metric').beaten.find((r) => r.key === 'race:sled-push');
check('faster sled piece → station PR, labelled est. when scaled', !!rs && rs.value === '3:04' && rs.prev === '3:20' && /\(est\.\)/.test(rs.label), rs);
const sim = (day: string, sec: number): Workout => ({ id: 'sim' + day, updatedAt: 1, date: day + 'T09:00:00.000Z', type: 'hyrox', title: 'HYROX Simulation', durationSec: 4500, source: 'hyrox-sim', splits: [{ label: 'Run 1', sec: 300 }, { label: 'SkiErg', sec }] });
const rsim = workoutRecords(D([sim('2026-10-01', 310), sim('2026-11-01', 295)]), sim('2026-11-01', 295), 'metric', 'metric');
check('faster SkiErg in a sim → Sim split PR', rsim.beaten.some((r) => r.key === 'sim:skierg' && r.value === '4:55'));
check('prKind names', prKind('e:bench') === 'Strength' && prKind('race:row') === 'HYROX' && prKind('p:run') === 'Speed');

// ---------- milestones ----------
const many = Array.from({ length: 9 }, (_, i) => W('2026-10-' + String(i + 1).padStart(2, '0'), sq(80)));
const tenth = W('2026-10-20', sq(80));
check('10th workout milestone', workoutMilestones(D([...many, tenth]), tenth, { weeklySessions: 9, units: 'metric' }).some((m) => m.key === 'count' && /10th/.test(m.title)));
check('no count milestone on the 11th', !workoutMilestones(D([...many, tenth, W('2026-10-21', sq(80))]), W('2026-10-21', sq(80)), { weeklySessions: 9, units: 'metric' }).some((m) => m.key === 'count'));
// Weekly goal: Mon 2026-11-09 … Sun 11-15; goal 3; third distinct day reaches it
const wk = [W('2026-11-09', sq(80)), W('2026-11-11', sq(80))];
const third = W('2026-11-13', sq(80));
check('weekly goal reached on the day that completes it', workoutMilestones(D([...wk, third]), third, { weeklySessions: 3, units: 'metric' }).some((m) => m.key === 'week'));
check('a 2nd session on an already-counted day is not the goal', !workoutMilestones(D([...wk, third, W('2026-11-13', sq(80), { date: '2026-11-13T20:00:00.000Z' })]), { ...third, id: 'w999', date: '2026-11-13T20:00:00.000Z' }, { weeklySessions: 3, units: 'metric' }).some((m) => m.key === 'week'));
const runs = Array.from({ length: 9 }, (_, i) => W('2026-09-' + String(i + 1).padStart(2, '0'), [], { type: 'run', distanceM: 10000 }));
const r10 = W('2026-09-20', [], { type: 'run', distanceM: 10000 });
check('100 km of running milestone', workoutMilestones(D([...runs, r10]), r10, { weeklySessions: 4, units: 'metric' }).some((m) => m.key === 'dist' && /100 km of running/.test(m.title)));
check('rest days get no milestones', workoutMilestones(D([]), W('2026-09-01', [], { type: 'rest' }), { weeklySessions: 4, units: 'metric' }).length === 0);

// ---------- cool-down ----------
const hard = cooldownFor(W('2026-11-01', [], { rpe: 8, durationSec: 3300 }), []);
check('hard session → cyclic sighing + downshift + stretch', hard.hard && hard.options.map((o) => o.to).join() === '/mind/breathe/sigh,/train/meditate/downshift,/mind/routine/upper' && /RPE 8/.test(hard.lead));
const easy = cooldownFor(W('2026-11-01', [], { type: 'run', rpe: 3, durationSec: 1800 }), []);
check('easy run → resonance breathing + post-run stretch', !easy.hard && easy.options[0].to === '/mind/breathe/resonance' && easy.options[2].to === '/mind/routine/post-run');
check('cool-down copy is general wellness, never clinical', /General wellness only, not medical advice/.test(COOLDOWN_NOTE) && !/clinical|validated|treat|therap|cure/i.test(JSON.stringify([hard, easy, COOLDOWN_NOTE]).replace(/not medical advice/g, '')));

// ---------- template library ----------
check('library has HYROX, hybrid and easy-day sessions', LIBRARY.length >= 10 && ['hyrox', 'hybrid', 'recovery'].every((k) => LIBRARY.some((t) => t.kind === k)) && LIB_KINDS.length === 4);
check('ids unique', new Set(LIBRARY.map((t) => t.id)).size === LIBRARY.length && !!libById('hx-back-half'));
check('every block uses a real exercise', LIBRARY.every((t) => t.blocks.every((b) => !!exById(b.exId))), LIBRARY.flatMap((t) => t.blocks.filter((b) => !exById(b.exId)).map((b) => b.exId)));
check('every block has a target (reps, time or distance)', LIBRARY.every((t) => t.blocks.every((b) => b.sets > 0 && (b.reps || b.timeSec || b.distanceM))));
check('front + back half sims cover all 8 stations in race order', ['skierg', 'sled-push', 'sled-pull', 'bbj', 'row', 'farmers', 'sb-lunge', 'wall-ball'].join() === [...libById('hx-front-half')!.blocks, ...libById('hx-back-half')!.blocks].filter((b) => b.exId !== 'run-tempo').map((b) => b.exId).join());
check('every template explains how to run it', LIBRARY.every((t) => t.how.length >= 2 && t.summary.length > 20 && t.minutes > 0));
check('no invented claims in library copy', !/guarantee|proven|clinically|scientifically|best in the world|\d+% (faster|stronger)/i.test(JSON.stringify(LIBRARY)));
const ex = blocksToExercises(libById('hx-erg-engine')!.blocks);
check('blocksToExercises: N sets pre-filled with targets', ex[0].sets.length === 5 && ex[0].sets[0].distanceM === 500 && ex[0].name === 'SkiErg');
const logger = readFileSync(new URL('../src/pages/Logger.tsx', import.meta.url), 'utf8');
check('logger starts library sessions (?lib=) and opens the post-workout summary', /sp\.get\('lib'\)/.test(logger) && /library:/.test(logger) && /\?saved=1/.test(logger));
for (const f of ['src/pages/HyroxSim.tsx', 'src/pages/Timers.tsx', 'src/components/BackyardTimer.tsx']) check(`${f} opens the summary after saving`, /\?saved=1/.test(readFileSync(new URL('../' + f, import.meta.url), 'utf8')));
const pw = readFileSync(new URL('../src/components/PostWorkout.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/train-progress.css', import.meta.url), 'utf8');
check('summary keeps the Share + Done actions and test ids', /data-testid="act-saved"/.test(pw) && /act-share-cta/.test(pw));
check('celebration respects Reduce Motion', /prefers-reduced-motion: reduce\) \{ \.pw-confetti \{ display: none; \}/.test(css));
check('roadmap CSS uses theme tokens only', !/#[0-9a-fA-F]{3,8}\b/.test(css));

console.log(failed ? `\n${failed} FAILED` : '\nall PR / milestone / cool-down / library checks passed');
if (failed) process.exit(1);
