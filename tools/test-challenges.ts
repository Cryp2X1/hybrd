// Monthly Challenges & Trophies: lineup rotation, workout → progress mapping, tier upgrades, trophy awards and
// persistence, rarity ordering, wiring and the no-personal-name rule. Run:
//   node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-challenges.ts
import { readFileSync, existsSync } from 'node:fs';
import {
  RARITIES, TIER_RARITIES, TIER_POOL, ELITE_POOL, MYTHIC_POOL, THEMES, FAMILIES, monthlyLineup, monthStats, lineupProgress, tierProgress, award,
  emptyChallengeState, normalizeState, setJoined, isJoined, sortTrophies, countByRarity, rarityRank, timeLeft, daysInMonth, monthKeyOf, repsOf, isRuck, fmtMetric,
} from '../src/lib/challenges.ts';
import type { Workout } from '../src/lib/types.ts';

let failed = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok', name); };
const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
let n = 0;
const W = (date: string, w: Partial<Workout>): Workout => ({ id: `w${n++}`, updatedAt: 1, date: new Date(date).toISOString(), type: 'run', title: 'Run', durationSec: 1800, ...w } as Workout);

// ---- Rarity tiers ----
check('5 rarity tiers in order', RARITIES.map((r) => r.id).join() === 'common,rare,epic,legendary,mythic');
check('rarity ranks strictly ascend', RARITIES.every((r, i) => r.rank === i + 1) && rarityRank('mythic') > rarityRank('legendary') && rarityRank('legendary') > rarityRank('epic') && rarityRank('epic') > rarityRank('rare') && rarityRank('rare') > rarityRank('common'));
check('materials: bronze/steel, silver/cobalt, gold/solar, obsidian/electric, prismatic', /bronze/i.test(RARITIES[0].material) && /cobalt/i.test(RARITIES[1].material) && /gold/i.test(RARITIES[2].material) && /obsidian/i.test(RARITIES[3].material) && /prismatic/i.test(RARITIES[4].material));
check('tier ladder = Common → Legendary', TIER_RARITIES.join() === 'common,rare,epic,legendary');

// ---- Catalog sanity ----
for (const [fam, pool] of Object.entries(TIER_POOL)) for (const t of pool) {
  check(`${fam}/${t.id}: 4 strictly ascending targets`, t.targets.length === 4 && t.targets.every((v, i) => i === 0 || v > t.targets[i - 1]), t.targets);
}
check('elite pool has Epic + Legendary feats', ELITE_POOL.some((e) => e.rarity === 'epic') && ELITE_POOL.some((e) => e.rarity === 'legendary'));
check('named elite feats exist', ['Hybrid Apex Month', 'HYROX Engine Crucible', 'Calisthenics Grind'].every((t) => ELITE_POOL.some((e) => e.title === t)));
check('mythic pool is all Mythic', MYTHIC_POOL.every((e) => e.rarity === 'mythic'));
const allIds = [...Object.values(TIER_POOL).flat().map((t) => t.id), ...ELITE_POOL.map((e) => e.id), ...MYTHIC_POOL.map((e) => e.id), 'mythic-triple-crown'];
check('challenge ids are unique', new Set(allIds).size === allIds.length);
check('12 distinct monthly themes', THEMES.length === 12 && new Set(THEMES.map((t) => t.name)).size === 12);

// ---- Monthly lineup ----
const L = monthlyLineup('2026-12');
check('lineup is deterministic', JSON.stringify(L) === JSON.stringify(monthlyLineup('2026-12')));
check('December 2026 = Winter Forge', L.theme === 'Winter Forge' && L.name === 'December' && L.label === 'December 2026', L.theme);
check('lineup has 6 tier + 5 elite (incl. 2 Mythic)', L.challenges.filter((c) => c.kind === 'tier').length === 6 && L.challenges.filter((c) => c.kind === 'elite').length === 5 && L.challenges.filter((c) => c.rarity === 'mythic').length === 2);
check('every discipline family covered each month', ['running', 'strength', 'cycling', 'engine', 'rucking', 'consistency'].every((f) => L.challenges.some((c) => c.kind === 'tier' && c.family === f)));
check('Mythic Triple Crown in every month', Array.from({ length: 24 }, (_, i) => monthlyLineup(`${2026 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`)).every((l) => l.challenges.some((c) => c.id === 'mythic-triple-crown')));
const year = Array.from({ length: 12 }, (_, i) => monthlyLineup(`2027-${String(i + 1).padStart(2, '0')}`));
const sig = (l: ReturnType<typeof monthlyLineup>) => l.challenges.map((c) => c.id).join('|');
check('12 months → 12 different lineups', new Set(year.map(sig)).size === 12, year.map(sig));
check('12 months → 12 different themes', new Set(year.map((l) => l.theme)).size === 12);
check('consecutive months never repeat the same tier set', year.every((l, i) => i === 0 || l.challenges.filter((c) => c.kind === 'tier').map((c) => c.id).join() !== year[i - 1].challenges.filter((c) => c.kind === 'tier').map((c) => c.id).join()));
check('every tier variant appears within a year', Object.values(TIER_POOL).flat().every((t) => year.some((l) => l.challenges.some((c) => c.id === t.id))));
check('every elite & mythic feat appears within a year', [...ELITE_POOL, ...MYTHIC_POOL].every((e) => year.some((l) => l.challenges.some((c) => c.id === e.id))));
check('lineup ids unique within a month', year.every((l) => new Set(l.challenges.map((c) => c.id)).size === l.challenges.length));
const feb = monthlyLineup('2027-02').challenges.find((c) => c.metric === 'activeDays');
check('active-day targets never exceed days in month (Feb)', !feb || feb.targets!.every((t) => t <= 28), feb?.targets);
check('daysInMonth', daysInMonth('2026-12') === 31 && daysInMonth('2028-02') === 29 && daysInMonth('2027-02') === 28);
const tl = timeLeft(new Date(2026, 11, 20, 18, 30));
check('countdown on Dec 20 6:30 PM = 11 d 5 h 30 min', tl.days === 11 && tl.hours === 5 && tl.minutes === 30 && tl.calendarDaysLeft === 12, tl);
check('countdown at month end is 0', timeLeft(new Date(2026, 11, 31, 23, 59, 59, 999)).days === 0);
check('monthKeyOf', monthKeyOf(new Date(2026, 0, 1)) === '2026-01' && monthKeyOf(new Date(2026, 11, 31)) === '2026-12');

// ---- Workouts → stats mapping ----
const ws: Workout[] = [
  W('2026-12-01T07:00:00', { type: 'run', distanceM: 10000, durationSec: 3000, rpe: 8 }),
  W('2026-12-02T07:00:00', { type: 'run', distanceM: 21500, durationSec: 7200 }),
  W('2026-12-02T18:00:00', { type: 'calisthenics', durationSec: 2400, exercises: [{ exId: 'push-up', name: 'Push-up', sets: [{ reps: 20, done: true }, { reps: 20, done: true }, { reps: 20 }] }] }),
  W('2026-12-03T18:00:00', { type: 'strength', durationSec: 3000, exercises: [{ exId: 'squat', name: 'Squat', sets: [{ reps: 5, weightKg: 100 }, { reps: 5, weightKg: 100 }] }] }),
  W('2026-12-04T09:00:00', { type: 'cycle', distanceM: 102000, durationSec: 4 * 3600 }),
  W('2026-12-05T09:00:00', { type: 'indoor-cycle', distanceM: 30000, durationSec: 3600 }),
  W('2026-12-06T12:00:00', { type: 'hyrox', durationSec: 5400, rpe: 9 }),
  W('2026-12-07T12:00:00', { type: 'hybrid', durationSec: 3600 }),
  W('2026-12-08T12:00:00', { type: 'cardio', durationSec: 1800 }),
  W('2026-12-09T12:00:00', { type: 'walk', title: 'Weighted ruck', distanceM: 8000, durationSec: 5400 }),
  W('2026-12-10T12:00:00', { type: 'walk', title: 'Walk', distanceM: 4000, durationSec: 2400, source: 'program:ruck-starter:a' }),
  W('2026-12-11T12:00:00', { type: 'walk', title: 'Evening walk', distanceM: 3000, durationSec: 1800 }),
  W('2026-12-12T12:00:00', { type: 'rest', title: 'Rest day', durationSec: 0 }),
  W('2026-11-30T12:00:00', { type: 'run', distanceM: 50000, durationSec: 18000 }), // other month
  { ...W('2026-12-13T12:00:00', { type: 'run', distanceM: 99000 }), deleted: true },
];
const S = monthStats(ws, '2026-12');
check('run distance + count + longest (only this month, not deleted)', S.runKm === 31.5 && S.runs === 2 && S.longestRunKm === 21.5, S);
check('cycling outdoor + indoor distance/time/longest', S.rideKm === 132 && S.rides === 2 && S.rideMin === 300 && S.longestRideKm === 102, S);
check('strength + calisthenics sessions', S.strengthSessions === 2);
check('reps: only done sets when some are marked; all sets otherwise', S.reps === 40 + 10, S.reps);
check('engine: HYROX + hybrid sessions, cardio adds minutes only', S.engineSessions === 2 && S.hyroxSessions === 1 && S.engineMin === 90 + 60 + 30, S);
check('rucking: title "ruck" or rucking program source', S.rucks === 2 && S.ruckKm === 12, S);
check('walking distance includes rucks', S.walkKm === 15);
check('active days exclude rest days', S.activeDays === 11, S.activeDays);
check('longest streak = 11 (Dec 1–11)', S.longestStreak === 11, S.longestStreak);
check('hard sessions (RPE 8+)', S.hardSessions === 2);
check('discipline groups', S.groups.run === 2 && S.groups.ride === 2 && S.groups.strength === 2 && S.groups.engine === 3 && S.groups.walk === 3, S.groups);
check('repsOf / isRuck helpers', repsOf({ exercises: [{ exId: 'x', name: 'x', sets: [{ reps: 3 }, { reps: 4 }] }] }) === 7 && isRuck({ type: 'walk', title: 'Ruck', source: '' }) && !isRuck({ type: 'run', title: 'Ruck run', source: '' }));
check('empty month → zeros', monthStats([], '2026-12').workouts === 0 && monthStats([], '2026-12').runKm === 0);

// ---- Tier progress & upgrades ----
const tgt = [25, 60, 120, 200];
check('0 → no tier, next Common', (() => { const t = tierProgress(0, tgt); return t.tier === 0 && t.rarity === null && t.next === 25 && t.nextRarity === 'common'; })());
check('25 → Common, next Rare 60', (() => { const t = tierProgress(25, tgt); return t.rarity === 'common' && t.next === 60 && t.nextRarity === 'rare' && t.pctToNext === 0; })());
check('130 → Epic, next Legendary', tierProgress(130, tgt).rarity === 'epic' && tierProgress(130, tgt).nextRarity === 'legendary');
check('200+ → Legendary, maxed', tierProgress(240, tgt).rarity === 'legendary' && tierProgress(240, tgt).next === null && tierProgress(240, tgt).pct === 1);

// A synthetic lineup check using whatever December offers
const prog = lineupProgress(L, S);
check('progress for every challenge', prog.length === L.challenges.length);
check('elite requirement progress capped at 100%', prog.every((p) => !p.reqs || p.reqs.every((r) => r.pct >= 0 && r.pct <= 1)));

// ---- Awards, persistence & upgrades ----
const dist = { month: '2026-12' };
const runIds = L.challenges.filter((c) => c.kind === 'tier').map((c) => c.id);
let st = emptyChallengeState();
check('no joined challenges → no trophies', award(st, ws, dist.month).unlocked.length === 0);
const runChallenge = L.challenges.find((c) => c.family === 'running')!;
st = setJoined(st, '2026-12', runChallenge.id, true);
check('join/leave toggles', isJoined(st, '2026-12', runChallenge.id) && !isJoined(setJoined(st, '2026-12', runChallenge.id, false), '2026-12', runChallenge.id));
// Build workouts that clear a running challenge's Common, then Epic
const runOf = (km: number, day: number) => W(`2026-12-${String(day).padStart(2, '0')}T07:00:00`, { type: 'run', distanceM: km * 1000, durationSec: km * 330 });
const target = (i: number) => runChallenge.targets![i];
const runsFor = (tier: number) => {
  if (runChallenge.metric === 'runs') return Array.from({ length: target(tier) }, (_, i) => runOf(5, 1 + (i % 28)));
  if (runChallenge.metric === 'longestRunKm') return [runOf(target(tier), 3)];
  return Array.from({ length: Math.ceil(target(tier) / 10) }, (_, i) => runOf(10, 1 + (i % 28)));
};
const r1 = award(st, runsFor(0), '2026-12', new Date(2026, 11, 5));
check(`${runChallenge.title}: Common unlocked`, r1.unlocked.length === 1 && r1.unlocked[0].rarity === 'common' && r1.state.trophies.length === 1, r1.unlocked);
check('trophy carries month, title, family, stats', r1.unlocked[0].month === '2026-12' && r1.unlocked[0].title === runChallenge.title && r1.unlocked[0].family === 'running' && r1.unlocked[0].stats.length === 1 && r1.unlocked[0].stats[0].target === target(0));
const r1b = award(r1.state, runsFor(0), '2026-12');
check('no duplicate award on re-run (same state object)', r1b.unlocked.length === 0 && r1b.state === r1.state);
const r2 = award(r1.state, runsFor(2), '2026-12', new Date(2026, 11, 18));
check('pushing harder upgrades the same trophy to Epic', r2.unlocked.length === 1 && r2.unlocked[0].rarity === 'epic' && r2.state.trophies.length === 1 && r2.state.trophies[0].tier === 3);
check('upgrade keeps first earnedAt, adds upgradedAt', r2.state.trophies[0].earnedAt === r1.state.trophies[0].earnedAt && !!r2.state.trophies[0].upgradedAt);
const r3 = award(r2.state, runsFor(0), '2026-12');
check('never downgraded when workouts are removed', r3.unlocked.length === 0 && r3.state.trophies[0].rarity === 'epic');
const left = setJoined(r2.state, '2026-12', runChallenge.id, false);
check('leaving keeps earned trophies', left.trophies.length === 1);
const persisted = normalizeState(JSON.parse(JSON.stringify(r2.state)));
check('state round-trips through JSON (profile sync)', JSON.stringify(persisted) === JSON.stringify(r2.state));
check('normalizeState tolerates missing/old data', normalizeState(undefined).trophies.length === 0 && normalizeState({} as never).v === 1 && normalizeState({ joined: { '2026-11': ['x'] } } as never).joined['2026-11'][0] === 'x');
check('other month workouts never award this month', award(st, ws.map((w) => ({ ...w, date: '2026-10-10T12:00:00.000Z' })), '2026-12').unlocked.length === 0);

// Mythic Triple Crown: 3 joined tier challenges at Legendary
const big: Workout[] = [];
for (let d = 1; d <= 31; d++) {
  const day = `2026-12-${String(d).padStart(2, '0')}`;
  big.push(W(`${day}T06:00:00`, { type: 'run', distanceM: 9000, durationSec: 2800 }));
  big.push(W(`${day}T08:00:00`, { type: 'run', distanceM: 43000, durationSec: 14000 }));
  big.push(W(`${day}T12:00:00`, { type: 'calisthenics', durationSec: 3600, exercises: [{ exId: 'p', name: 'P', sets: Array.from({ length: 10 }, () => ({ reps: 40, done: true })) }] }));
  big.push(W(`${day}T15:00:00`, { type: d % 2 ? 'hyrox' : 'hybrid', durationSec: 3600 }));
  big.push(W(`${day}T17:00:00`, { type: 'cycle', distanceM: 40000, durationSec: 5400 }));
  big.push(W(`${day}T19:00:00`, { type: 'walk', title: 'Ruck', distanceM: 6000, durationSec: 3600 }));
}
let all = emptyChallengeState();
for (const c of L.challenges) all = setJoined(all, '2026-12', c.id, true);
const rb = award(all, big, '2026-12');
const crown = rb.state.trophies.find((t) => t.challengeId === 'mythic-triple-crown');
check('Mythic Triple Crown unlocks with 3+ Legendary tiers', !!crown && crown.rarity === 'mythic', rb.state.trophies.map((t) => `${t.challengeId}:${t.rarity}`));
check('all tier challenges reach Legendary on an elite month', rb.state.trophies.filter((t) => t.kind === 'tier').every((t) => t.rarity === 'legendary') && rb.state.trophies.filter((t) => t.kind === 'tier').length === runIds.length);
let partial = emptyChallengeState();
for (const id of [...runIds.slice(0, 2), 'mythic-triple-crown']) partial = setJoined(partial, '2026-12', id, true);
check('Triple Crown needs three JOINED Legendary tiers', !award(partial, big, '2026-12').state.trophies.some((t) => t.challengeId === 'mythic-triple-crown'));

// ---- Ordering & counts ----
const sorted = sortTrophies(rb.state.trophies);
check('Trophy Case sorts rarest first', sorted.every((t, i) => i === 0 || rarityRank(sorted[i - 1].rarity) >= rarityRank(t.rarity)) && sorted[0].rarity === 'mythic');
const cnt = countByRarity(rb.state.trophies);
check('countByRarity totals', Object.values(cnt).reduce((a, b) => a + b, 0) === rb.state.trophies.length && RARITIES.every((r) => r.id in cnt));

// ---- Formatting ----
check('fmtMetric km/mi/min/h/count', fmtMetric(25, 'km') === '25 km' && fmtMetric(160.9344, 'km', 'imperial') === '100 mi' && fmtMetric(45, 'min') === '45 min' && fmtMetric(380, 'h') === '6 h 20 min' && fmtMetric(1200, 'count') === '1,200');
check('every family has a glyph', Object.values(FAMILIES).every((f) => !!f.glyph));

// ---- Wiring ----
const app = src('src/App.tsx');
check('/challenges route registered', /path="\/challenges" element={<Challenges \/>}/.test(app));
check('desktop sidebar links /challenges', /to: '\/challenges', icon: 'trophy', label: 'Challenges'/.test(app));
const bottom = app.slice(app.indexOf('<nav className="bottom-nav"'), app.indexOf('</nav>', app.indexOf('<nav className="bottom-nav"')));
check('mobile bottom nav untouched: 5 tabs, no challenges', (bottom.match(/<NavLink /g) || []).length === 5 && !/challenges/.test(bottom) && ['to="/"', 'to="/social"', 'to="/record"', 'to="/train"', 'to="/fuel"'].every((t) => bottom.includes(t)));
check('ChallengeWatcher mounted app-wide', /<ChallengeWatcher \/>/.test(app));
check('postbuild pre-generates /challenges/', /'challenges'/.test(src('tools/postbuild.mjs')));
if (existsSync(new URL('../dist/challenges/index.html', import.meta.url))) check('dist/challenges/index.html exists', true);
check('Home has the Challenges entry card', /<ChallengesCard where="home" \/>/.test(src('src/pages/Home.tsx')));
check('Train has the Challenges entry card', /<ChallengesCard where="train" \/>/.test(src('src/pages/Train.tsx')));
check('Me has the Trophy Case shelf + link', /<TrophyShelf \/>/.test(src('src/pages/Me.tsx')) && /to="\/challenges"/.test(src('src/pages/Me.tsx')));
const art = src('src/components/Trophy.tsx');
check('custom SVG trophy artwork for all 5 rarities (no emoji)', /<svg/.test(art) && ['common', 'rare', 'epic', 'legendary', 'mythic'].every((r) => new RegExp(`\\b${r}:`).test(art)) && !/\p{Extended_Pictographic}/u.test(art));
const page = src('src/pages/Challenges.tsx');
check('page: This Month + Trophy Case tabs, rarity filter, detail modal', /'This Month'/.test(page) && /Trophy Case/.test(page) && /rarity-filter/.test(page) && /<Sheet/.test(page) && /TrophyDetail/.test(page));
check('no emoji in challenge UI', ![page, src('src/components/Challenges.tsx')].some((t) => /\p{Extended_Pictographic}/u.test(t)));

// ---- Honesty + privacy ----
const lib = src('src/lib/challenges.ts');
check('no invented participant counts / leaderboards', !/participants?|athletes? (have )?joined|leaderboard/i.test(lib + page + src('src/components/Challenges.tsx')));
const files = ['src/lib/challenges.ts', 'src/components/Trophy.tsx', 'src/components/Challenges.tsx', 'src/pages/Challenges.tsx', 'tools/shoot-challenges.mjs'];
check('no personal full name in challenge files', files.every((f) => !/Cruz|Jos[ée]\s+Manuel|Ortiz/i.test(src(f))));

console.log(failed ? `\n${failed} FAILED` : '\nall challenge checks passed');
process.exit(failed ? 1 : 0);
