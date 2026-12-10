// Voice countdown (last 10 s of every timer) + distance announcements (every mi / km): scheduling, splits, wiring.
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-voicecues.ts
import { readFileSync } from 'node:fs';
import { countdownTick, countdownMem, simulateCountdown, countWord, distanceCrossing, splitPhrase, spokenDuration, paceClock, voicePrefsOf, MILE_M, type CountdownIn } from '../src/lib/voiceCues.ts';
import { splitsFromTrack } from '../src/lib/calc.ts';
import { searchSettings } from '../src/lib/settingsIndex.ts';

let failed = 0, n = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { n++; if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok  ', name); };
const read = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const TEN = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1];

/** ticks for one phase of durMs, every stepMs, starting offsetMs into the phase */
const phase = (key: string, durMs: number, stepMs: number, offsetMs = 0, running = true): CountdownIn[] => {
  const out: CountdownIn[] = [];
  for (let el = offsetMs; el <= durMs; el += stepMs) out.push({ key, remainMs: durMs - el, running });
  return out;
};

// ---------- countdown
check('30 s phase @100 ms: 10…1 exactly once', eq(simulateCountdown(phase('a', 30000, 100)), TEN));
check('30 s phase @47 ms (stopwatch tick): 10…1 once', eq(simulateCountdown(phase('a', 30000, 47)), TEN));
for (const off of [0, 130, 260, 499]) check('logger rest @500 ms, offset ' + off + ': 10…1 once', eq(simulateCountdown(phase('r', 90000, 500, off)), TEN), simulateCountdown(phase('r', 90000, 500, off)));
check('250 ms tick (Mind routine / backyard): 10…1', eq(simulateCountdown(phase('m', 45000, 250, 30)), TEN));
{
  let m = countdownMem(); const at: { n: number; remain: number }[] = [];
  for (const t of phase('s', 20000, 100, 37)) { const r = countdownTick(m, t); m = r.mem; if (r.say != null) at.push({ n: r.say, remain: t.remainMs }); }
  check('spoken number == displayed ceil(remain)', at.every((x) => Math.ceil(x.remain / 1000) === x.n), at);
  check('spoken within the first 250 ms of its second (in sync)', at.every((x) => x.remain - (x.n - 1) * 1000 >= 750), at);
}
check('phase under 10 s: 5 s get-ready counts 4…1 (first tick = phase start, no talk over the label)', eq(simulateCountdown(phase('p', 5000, 100)), [4, 3, 2, 1]));
check('exactly 10 s rest (Tabata): 9…1', eq(simulateCountdown(phase('t', 10000, 100)), [9, 8, 7, 6, 5, 4, 3, 2, 1]));
check('Tabata 20/10 × 2: work 10…1, rest 9…1, work 10…1', eq(simulateCountdown([...phase('w1', 20000, 100), ...phase('r1', 10000, 100), ...phase('w2', 20000, 100)]), [...TEN, 9, 8, 7, 6, 5, 4, 3, 2, 1, ...TEN]));
{
  const ticks: CountdownIn[] = phase('x', 30000, 100).filter((t) => t.remainMs >= 6400);
  const paused = Array.from({ length: 50 }, () => ({ key: 'x', remainMs: 6400, running: false }));
  const rest = phase('x', 6400, 100);
  let m = countdownMem(); const said: number[] = []; let cancels = 0;
  for (const t of [...ticks, ...paused, ...rest]) { const r = countdownTick(m, t); m = r.mem; if (r.say != null) said.push(r.say); if (r.cancel) cancels++; }
  check('pause at 6.4 s then resume: 10…1 once, no repeat of 7', eq(said, TEN), said);
  check('pause cancels speech exactly once', cancels === 1, cancels);
}
{
  let m = countdownMem(); let cancels = 0;
  for (const t of [...phase('y', 30000, 100).filter((t) => t.remainMs >= 20000), { key: 'y', remainMs: 20000, running: false }]) { const r = countdownTick(m, t); m = r.mem; if (r.cancel) cancels++; }
  check('pause outside the last 10 s: nothing to cancel', cancels === 0);
}
{
  const a = phase('A', 30000, 100).filter((t) => t.remainMs >= 6500);
  const b = phase('B', 20000, 100);
  check('skip after 7 → next phase counts fresh 10…1 (no carry-over, no double)', eq(simulateCountdown([...a, ...b]), [10, 9, 8, 7, ...TEN]));
}
{
  const ticks = [...phase('L', 30000, 100).filter((t) => t.remainMs >= 8500), { key: 'L', remainMs: 3200, running: true }, ...phase('L', 3100, 100)];
  const said = simulateCountdown(ticks);
  check('background gap 8.5 s → 3.2 s: skips 7…4, never says a stale number', eq(said, [10, 9, 3, 2, 1]), said);
  check('numbers strictly decreasing', said.every((x, i) => i === 0 || x < said[i - 1]));
}
check('restored mid-count (reload at 6.7 s): starts at the next number, no catch-up', eq(simulateCountdown(phase('R', 6700, 100)), [6, 5, 4, 3, 2, 1]));
check('time jumps back (Previous move): counts again', eq(simulateCountdown([...phase('J', 30000, 100).filter((t) => t.remainMs >= 3000), ...phase('J', 30000, 100)]), [...TEN.slice(0, 8), ...TEN]), simulateCountdown([...phase('J', 30000, 100).filter((t) => t.remainMs >= 3000), ...phase('J', 30000, 100)]));
{
  let m = countdownMem(); let ends = 0;
  for (const t of [...phase('T', 15000, 100), { key: 'T', remainMs: -200, running: true }, { key: 'T', remainMs: -900, running: true }]) { const r = countdownTick(m, t); m = r.mem; if (r.end) ends++; }
  check('count-up target: reaching zero flags the end cue once', ends === 1, ends);
}
check('from=3 option', eq(simulateCountdown(phase('f', 8000, 100).map((t) => ({ ...t, from: 3 }))), [3, 2, 1]));
check('numbers spoken as words', countWord(10) === 'ten' && countWord(1) === 'one');

// ---------- prefs / defaults
check('defaults: countdown ON, distance ON, meditation/breathwork OFF', eq(voicePrefsOf({}), { countdown: true, distance: true, calm: false }));
check('toggles persist from the profile', eq(voicePrefsOf({ voiceCues: { countdown: false, distance: false, calm: true } }), { countdown: false, distance: false, calm: true }));

// ---------- distance announcements
function announceRun(totalM: number, unitM: number, seed = 7) {
  let r = seed; const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  let d = 0, count = 0; const said: number[] = [];
  while (d < totalM) {
    const step = rnd() < 0.2 ? 0 : 3 + rnd() * 9; // 20 % of fixes are jitter (not added by the recorder)
    d += step;
    const x = distanceCrossing(count, d, unitM); count = x.count; if (x.announce != null) said.push(x.announce);
    if (Math.abs(d % unitM) < 5) for (let k = 0; k < 5; k++) { const y = distanceCrossing(count, d, unitM); count = y.count; if (y.announce != null) said.push(y.announce); }
  }
  return said;
}
check('3.2 mi run: announces 1, 2, 3 miles once each', eq(announceRun(3.2 * MILE_M, MILE_M), [1, 2, 3]));
check('5.3 km run (metric): 1…5 km once each', eq(announceRun(5300, 1000), [1, 2, 3, 4, 5]));
check('float edge: exactly 1609.344 m counts as 1 mile', distanceCrossing(0, MILE_M, MILE_M).announce === 1);
check('never goes down (count is monotonic)', distanceCrossing(3, 2 * MILE_M, MILE_M).count === 3 && distanceCrossing(3, 2 * MILE_M, MILE_M).announce === null);
check('mi → km switch mid-run: recorder resets the counter to completed units (no burst)', read('src/lib/recorder.tsx').includes('n.announced = Math.floor((x.distanceM + 0.01) / p.splitUnitM)'));
check('a GPS gap can’t skip a mark: max added per fix (25 m/s × 25 s) < 1 km', 25 * 25 < 1000 && /GAP_SEC = 25/.test(read('src/lib/recorder.tsx')) && /cycle: 25/.test(read('src/lib/recorder.tsx')));

check('run phrase (imperial)', splitPhrase({ n: 1, imperial: true, bike: false, totalSec: 572, lastSec: 572 }) === '1 mile. Time 9 minutes 32 seconds. Last mile pace 9:32 per mile.', splitPhrase({ n: 1, imperial: true, bike: false, totalSec: 572, lastSec: 572 }));
check('walk phrase (metric, plural)', splitPhrase({ n: 2, imperial: false, bike: false, totalSec: 1205, lastSec: 601 }) === '2 kilometers. Time 20 minutes 5 seconds. Last kilometer pace 10:01 per kilometer.');
check('bike phrase uses average speed', splitPhrase({ n: 3, imperial: true, bike: true, totalSec: 710, lastSec: 230 }) === '3 miles. Time 11 minutes 50 seconds. Average 15.2 miles per hour.', splitPhrase({ n: 3, imperial: true, bike: true, totalSec: 710, lastSec: 230 }));
check('bike metric km/h', splitPhrase({ n: 10, imperial: false, bike: true, totalSec: 1200, lastSec: 120 }).endsWith('Average 30.0 kilometers per hour.'));
check('durations: hours / singular / zero', spokenDuration(3725) === '1 hour 2 minutes 5 seconds' && spokenDuration(60) === '1 minute' && spokenDuration(0) === '0 seconds');
check('pace clock pads seconds', paceClock(545) === '9:05');
{
  const seg1 = [{ lat: 0, lng: 0, t: 0, d: 0, e: 0 }, { lat: 0, lng: 0, t: 300000, d: 800, e: 300000 }];
  const seg2 = [{ lat: 0, lng: 0, t: 420000, d: 800, e: 300000 }, { lat: 0, lng: 0, t: 645000, d: 1700, e: 525000 }];
  const sp = splitsFromTrack([seg1, seg2] as never, 1000);
  check('pause excluded from split time (350 s moving, not 470 s wall clock)', sp.length === 1 && Math.abs(sp[0].sec - 350) <= 1, sp);
}

// ---------- wiring
const src = (f: string) => read(f);
check('interval/countdown/tabata/EMOM/AMRAP/plan/ultra use the shared countdown (useSequence)', src('src/lib/timer.ts').includes('useVoiceCountdown({ key: startedForThis'));
check('sequence pause + stop cancel speech', src('src/lib/timer.ts').includes('pause: () => { cancelVoice()') && src('src/lib/timer.ts').includes('reset: () => { cancelVoice()'));
check('end cues Go / Rest / Time', ["'Time'", "'Rest'", "'Go'"].every((x) => src('src/lib/timer.ts').includes(x)));
check('logger rest timer counts + skip cancels', src('src/pages/Logger.tsx').includes('useVoiceCountdown({ key: restLeft') && src('src/pages/Logger.tsx').includes('cancelVoice(); setD'));
check('backyard bell + scheduled start', src('src/components/BackyardTimer.tsx').includes("pending ? 'start'"));
check('HYROX sim target time', src('src/pages/HyroxSim.tsx').includes("endPhrase: 'Target time'"));
check('Recover routines (timed holds) + breathwork (calm)', src('src/pages/MindPlayer.tsx').includes("inMove ? 'move' : 'next'") && src('src/pages/MindPlayer.tsx').includes("kind: 'calm'"));
check('meditation uses the calm (default-off) countdown', src('src/pages/MeditateSession.tsx').includes("kind: 'calm'"));
check('recorder announces from filtered distance via distanceCrossing', src('src/lib/recorder.tsx').includes('distanceCrossing(announced, dist, x.splitUnitM)') && !src('src/lib/recorder.tsx').includes("'Mile' : 'Kilometer'"));
check('one voice picker shared with meditation', src('src/lib/meditateAudio.ts').includes("from './voiceCues'") && !src('src/lib/meditateAudio.ts').includes('function pickVoice'));
check('iOS unlock primes speech when either toggle is on', src('src/lib/cues.ts').includes('primeVoice()'));
check('Spotify ducking forwarded to voice cues', src('src/lib/cues.ts').includes('setVoiceDucker(fn)'));
const settings = src('src/pages/Settings.tsx');
check('Settings: two separate toggles + calm toggle + anchors', ['set-voice-countdown', 'set-voice-distance', 'set-voice-calm', 'id="voice-countdown"', 'id="distance-announcements"'].every((x) => settings.includes(x)));
check('timer quick toggle', src('src/pages/Timers.tsx').includes('VoiceChip which="countdown"'));
check('Record quick toggle (map More sheet + classic screen)', src('src/pages/Record.tsx').includes('rm-voice-distance') && src('src/pages/Record.tsx').includes('rec-voice-distance'));
check('toggles persist to the profile', src('src/components/VoiceToggles.tsx').includes('setProfile({ voiceCues:') && src('src/lib/types.ts').includes('voiceCues?: { countdown?: boolean; distance?: boolean; calm?: boolean }'));
check('settings search: countdown', searchSettings('countdown').items.some((i) => i.anchor === 'voice-countdown'));
check('settings search: mile announcements', searchSettings('mile').items.some((i) => i.anchor === 'distance-announcements'));
check('Help explains lock-screen limits', src('src/pages/Help.tsx').includes('id="voice-cues"') && src('src/pages/Help.tsx').includes('iOS pauses the page'));
check('build tag (voicecues or a later build)', /APP_BUILD = '2026\.1[2-9]\.\d\d-[a-z]+'/.test(src('src/lib/version.ts')));

console.log('\n' + (n - failed) + '/' + n + ' passed');
if (failed) process.exit(1);
