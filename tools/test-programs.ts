// Checks for the Dec 2026 program expansion (Beginner + Expert): schema, ids, exercises, sources, timers, counts. Run:
//   node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-programs.ts
import { PROGRAMS, LEVELS } from '../src/data/programs.ts';
import { EXERCISES, exById } from '../src/data/exercises.ts';
import { SOURCES, sourceById } from '../src/data/sources.ts';
import { readFileSync } from 'node:fs';

let failed = 0;
const check = (name: string, cond: boolean, detail?: string) => { if (!cond) { failed++; console.error('FAIL', name, detail || ''); } else console.log('ok', name); };

const NEW_B = ['hyrox-first', 'ruck-starter', 'hybrid-start', 'cardio-start', 'cali-first-pull-up', 'run-skills'];
const NEW_E = ['ruck-expert', 'hyrox-pace', 'hybrid-double', 'cali-weighted', 'run-hills-speed', 'ride-polarized', 'cardio-expert'];
const NEW = [...NEW_B, ...NEW_E];

check('unique program ids', new Set(PROGRAMS.map((p) => p.id)).size === PROGRAMS.length);
check('unique exercise ids', new Set(EXERCISES.map((e) => e.id)).size === EXERCISES.length);
check('unique source ids', new Set(SOURCES.map((s) => s.id)).size === SOURCES.length);
check('all new programs exist', NEW.every((id) => PROGRAMS.some((p) => p.id === id)));
check('new beginner programs are Beginner, new expert are Expert', NEW_B.every((id) => PROGRAMS.find((p) => p.id === id)!.level === 'Beginner') && NEW_E.every((id) => PROGRAMS.find((p) => p.id === id)!.level === 'Expert'));
const sessionsOf = (ids: string[]) => ids.flatMap((id) => PROGRAMS.find((p) => p.id === id)!.sessions);
check('≥ 20 new beginner workouts', sessionsOf(NEW_B).length >= 20, String(sessionsOf(NEW_B).length));
check('≥ 25 new expert workouts', sessionsOf(NEW_E).length >= 25, String(sessionsOf(NEW_E).length));
for (const l of LEVELS) check(`level ${l} has programs`, PROGRAMS.some((p) => p.level === l));
for (const d of ['Calisthenics', 'Running', 'Walking', 'Rucking', 'Cycling', 'Cardio', 'HYROX', 'Hybrid']) {
  check(`discipline ${d} exists`, PROGRAMS.some((p) => p.discipline === d));
  if (d !== 'Walking' && d !== 'Cycling') { check(`${d} has Beginner + Expert`, PROGRAMS.some((p) => p.discipline === d && p.level === 'Beginner') && PROGRAMS.some((p) => p.discipline === d && p.level === 'Expert')); }
}

for (const p of PROGRAMS) {
  check(`${p.id}: unique session ids`, new Set(p.sessions.map((s) => s.id)).size === p.sessions.length);
  check(`${p.id}: basics`, !!p.name && !!p.summary && p.weeks > 0 && p.perWeek > 0 && p.progression.length >= 3 && p.sessions.length >= 2);
  for (const sid of p.sources || []) check(`${p.id}: source ${sid} exists`, !!sourceById(sid));
  for (const s of p.sessions) {
    const tag = `${p.id}/${s.id}`;
    check(`${tag}: fields`, !!s.name && !!s.type && s.minutes > 0 && !!s.focus && s.blocks.length > 0);
    for (const b of s.blocks) {
      if (!exById(b.exId)) check(`${tag}: exercise ${b.exId} exists`, false);
      if (!(b.sets >= 1) || !(b.reps || b.timeSec || b.distanceM)) check(`${tag}: block ${b.exId} has sets + reps/time/distance`, false);
    }
    if (s.plan) {
      check(`${tag}: plan valid`, s.plan.every((x) => x.sec > 0 && (x.kind === 'work' || x.kind === 'rest')) && s.plan.some((x) => x.kind === 'work'));
      const mins = s.plan.reduce((a, x) => a + x.sec, 0) / 60;
      check(`${tag}: plan ≈ minutes (${mins.toFixed(0)} vs ${s.minutes})`, Math.abs(mins - s.minutes) <= s.minutes * 0.35);
    }
    if (s.pieces) check(`${tag}: pieces non-empty`, s.pieces.length > 0 && s.pieces.every((x) => x.length > 0));
  }
}
for (const id of NEW) {
  const p = PROGRAMS.find((x) => x.id === id)!;
  check(`${id}: audience, equipment, sources, prereqs, week`, !!p.audience && !!p.equipment?.length && !!p.sources?.length && !!p.prereqs?.length && !!p.week?.length);
  check(`${id}: every source id resolves + new sources cited`, (p.sources || []).every((s) => !!sourceById(s)));
  for (const s of p.sessions) {
    const tag = `${id}/${s.id}`;
    check(`${tag}: warm-up, cool-down, easier, harder, cues`, !!s.warmup && !!s.cooldown && !!s.easier && !!s.harder && (s.cues?.length || 0) >= 2);
    check(`${tag}: has a timer/plan/pieces or a GPS-able type`, !!(s.plan || s.pieces || s.timer) || ['strength', 'calisthenics', 'walk', 'run', 'cycle', 'hyrox', 'hybrid', 'cardio', 'indoor-cycle'].includes(s.type));
    check(`${tag}: intensity on at least one block`, s.blocks.some((b) => b.rpe || b.pace || b.ftp) || !!s.plan?.some((x) => x.rpe || x.pace || x.ftp));
  }
}
// interval-timer strings must carry work/rest/rounds
for (const p of PROGRAMS.filter((x) => NEW.includes(x.id))) for (const s of p.sessions) if (s.timer?.startsWith('interval')) check(`${p.id}/${s.id}: interval timer params`, /work=\d+/.test(s.timer) && /rest=\d+/.test(s.timer) && /rounds=\d+/.test(s.timer));
// new exercises
for (const id of ['ruck', 'incline-walk', 'step-up', 'neg-pull-up', 'bird-dog', 'side-plank', 'hill-sprint']) { const e = exById(id); check(`exercise ${id} complete`, !!e && e.cues.length >= 3 && !!e.easier && !!e.harder && !!e.equipment && !!e.muscles); }
// HYROX beginner/expert half blocks use official station order
const fh = PROGRAMS.find((p) => p.id === 'hyrox-pace')!.sessions;
check('half blocks are 8 blocks each', fh.find((s) => s.id === 'first-half')!.blocks.length === 8 && fh.find((s) => s.id === 'second-half')!.blocks.length === 8);
check('first half = skierg, sled push, sled pull, bbj', fh.find((s) => s.id === 'first-half')!.blocks.filter((b) => b.exId !== 'run-intervals').map((b) => b.exId).join() === 'skierg,sled-push,sled-pull,bbj');
check('second half = row, farmers, lunges, wall balls', fh.find((s) => s.id === 'second-half')!.blocks.filter((b) => b.exId !== 'run-intervals').map((b) => b.exId).join() === 'row,farmers,sb-lunge,wall-ball');
// No personal full name anywhere in the new content
const text = ['plus.ts', 'plusBeginner.ts', 'plusExpert.ts', 'programs.ts', 'sources.ts', 'exercises.ts'].map((f) => readFileSync(new URL(`../src/data/${f}`, import.meta.url), 'utf8')).join('\n');
check('no personal name', !/Cruz|Jos[ée]\s+Manuel|Ortiz\s*,?\s*(?!AL)/.test(text.replace(/Ortiz AL/g, '')));
check('no invented guarantees', !/guarantee|clinically proven|100% /i.test(JSON.stringify(PROGRAMS)));

if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
console.log('\nall program checks passed');
