// Monthly Challenges & Trophies. Pure logic (no React): the monthly lineup, progress from the user's own logged
// workouts, tier upgrades and trophy awards. Everything is computed from real data — no invented stats or counts.
import type { Workout } from './types';

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary' | 'mythic';
export const RARITIES: { id: Rarity; label: string; rank: number; material: string; blurb: string }[] = [
  { id: 'common', label: 'Common', rank: 1, material: 'Bronze · brushed steel', blurb: 'Accessible starter milestones.' },
  { id: 'rare', label: 'Rare', rank: 2, material: 'Silver · cobalt', blurb: 'Solid monthly dedication.' },
  { id: 'epic', label: 'Epic', rank: 3, material: 'Gold · solar', blurb: 'High-output training.' },
  { id: 'legendary', label: 'Legendary', rank: 4, material: 'Obsidian · HYBRD electric', blurb: 'Elite monthly feats.' },
  { id: 'mythic', label: 'Mythic', rank: 5, material: 'Prismatic · crowned apex', blurb: 'Ultra-rare prestige for the hardest months.' },
];
export const rarityRank = (r: Rarity) => RARITIES.find((x) => x.id === r)!.rank;
export const rarityLabel = (r: Rarity) => RARITIES.find((x) => x.id === r)!.label;
export const TIER_RARITIES: Rarity[] = ['common', 'rare', 'epic', 'legendary'];

/** Discipline families every month covers. `glyph` is the emblem drawn inside the trophy. */
export type Family = 'running' | 'strength' | 'cycling' | 'engine' | 'rucking' | 'consistency' | 'apex';
export const FAMILIES: Record<Family, { label: string; glyph: string }> = {
  running: { label: 'Running', glyph: 'run' },
  strength: { label: 'Calisthenics & Strength', glyph: 'train' },
  cycling: { label: 'Cycling', glyph: 'bike' },
  engine: { label: 'HYROX & Hybrid Engine', glyph: 'bolt' },
  rucking: { label: 'Rucking & Walking', glyph: 'walk' },
  consistency: { label: 'Consistency', glyph: 'calendar' },
  apex: { label: 'Prestige', glyph: 'crown' },
};

// ---------- Month keys ----------
export const monthKeyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
export const monthOfIso = (iso: string) => monthKeyOf(new Date(iso));
const parseMonth = (key: string) => { const [y, m] = key.split('-').map(Number); return { y, m: m - 1 }; };
export const monthName = (key: string, opts: Intl.DateTimeFormatOptions = { month: 'long' }) => { const { y, m } = parseMonth(key); return new Date(y, m, 15).toLocaleDateString('en-US', opts); };
export const monthLabel = (key: string) => monthName(key, { month: 'long', year: 'numeric' });
export const daysInMonth = (key: string) => { const { y, m } = parseMonth(key); return new Date(y, m + 1, 0).getDate(); };
/** Time left until local midnight at the end of the month. */
export function timeLeft(now: Date) {
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1, 0, 0, 0, 0);
  const ms = Math.max(0, end.getTime() - now.getTime());
  const days = Math.floor(ms / 86400000), hours = Math.floor((ms % 86400000) / 3600000), minutes = Math.floor((ms % 3600000) / 60000);
  return { ms, days, hours, minutes, calendarDaysLeft: daysInMonth(monthKeyOf(now)) - now.getDate() + 1 };
}

// ---------- Monthly stats from real workouts ----------
export interface MonthStats {
  month: string; workouts: number;
  runKm: number; runs: number; longestRunKm: number;
  rideKm: number; rideMin: number; rides: number; longestRideKm: number;
  strengthSessions: number; reps: number;
  engineSessions: number; engineMin: number; hyroxSessions: number;
  walkKm: number; ruckKm: number; rucks: number;
  activeDays: number; longestStreak: number; totalMin: number; hardSessions: number;
  /** Sessions per discipline group (run, ride, strength, engine, walk) — for "every pillar" feats. */
  groups: Record<'run' | 'ride' | 'strength' | 'engine' | 'walk', number>;
}
const dayKey = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const isRuck = (w: Pick<Workout, 'type' | 'title' | 'source'>) => (w.type === 'walk' || w.type === 'hybrid' || w.type === 'cardio') && /ruck/i.test(`${w.title || ''} ${w.source || ''}`);
/** Reps logged: sets marked done count; if a workout marks none as done (imports, quick logs), all sets with reps count. */
export function repsOf(w: Pick<Workout, 'exercises'>) {
  const sets = (w.exercises || []).flatMap((e) => e.sets || []);
  const anyDone = sets.some((s) => s.done);
  return sets.reduce((a, s) => a + ((!anyDone || s.done) && s.reps && s.reps > 0 ? Math.round(s.reps) : 0), 0);
}
const r1 = (n: number) => Math.round(n * 10) / 10;

export function monthStats(workouts: Workout[], month: string): MonthStats {
  const s: MonthStats = { month, workouts: 0, runKm: 0, runs: 0, longestRunKm: 0, rideKm: 0, rideMin: 0, rides: 0, longestRideKm: 0, strengthSessions: 0, reps: 0, engineSessions: 0, engineMin: 0, hyroxSessions: 0, walkKm: 0, ruckKm: 0, rucks: 0, activeDays: 0, longestStreak: 0, totalMin: 0, hardSessions: 0, groups: { run: 0, ride: 0, strength: 0, engine: 0, walk: 0 } };
  const days = new Set<string>();
  for (const w of workouts) {
    if (!w || w.deleted || w.type === 'rest' || !w.date || monthOfIso(w.date) !== month) continue;
    const km = (w.distanceM || 0) / 1000, min = (w.durationSec || 0) / 60;
    if (min <= 0 && km <= 0 && !(w.exercises || []).length) continue; // empty entries don't count
    s.workouts++; s.totalMin += min; days.add(dayKey(w.date));
    if ((w.rpe || 0) >= 8) s.hardSessions++;
    switch (w.type) {
      case 'run': s.runKm += km; s.runs++; s.longestRunKm = Math.max(s.longestRunKm, km); s.groups.run++; break;
      case 'cycle': case 'indoor-cycle': s.rideKm += km; s.rideMin += min; s.rides++; s.longestRideKm = Math.max(s.longestRideKm, km); s.groups.ride++; break;
      case 'strength': case 'calisthenics': s.strengthSessions++; s.groups.strength++; break;
      case 'hyrox': case 'hybrid': s.engineSessions++; s.engineMin += min; s.groups.engine++; if (w.type === 'hyrox') s.hyroxSessions++; break;
      case 'cardio': s.engineMin += min; s.groups.engine++; break;
      case 'walk': s.walkKm += km; s.groups.walk++; break;
    }
    s.reps += repsOf(w);
    if (isRuck(w)) { s.rucks++; s.ruckKm += km; if (w.type !== 'walk') s.walkKm += km; }
  }
  s.activeDays = days.size;
  const sorted = [...days].sort(); let run = 0, prev = '';
  for (const d of sorted) { const p = new Date(d + 'T12:00:00'); p.setDate(p.getDate() - 1); const pk = dayKey(p.toISOString()); run = prev === pk ? run + 1 : 1; s.longestStreak = Math.max(s.longestStreak, run); prev = d; }
  for (const k of ['runKm', 'longestRunKm', 'rideKm', 'rideMin', 'longestRideKm', 'engineMin', 'walkKm', 'ruckKm', 'totalMin'] as const) s[k] = r1(s[k]);
  return s;
}

// ---------- Challenge catalog ----------
export type Metric = keyof Omit<MonthStats, 'month' | 'groups'> | 'groupsAtLeast2' | 'legendaryTiers' | 'hardTiers';
export const METRIC_INFO: Record<Metric, { label: string; unit: 'km' | 'min' | 'h' | 'count'; noun?: string }> = {
  workouts: { label: 'Workouts', unit: 'count', noun: 'workouts' },
  runKm: { label: 'Running distance', unit: 'km' }, runs: { label: 'Runs', unit: 'count', noun: 'runs' }, longestRunKm: { label: 'Longest single run', unit: 'km' },
  rideKm: { label: 'Cycling distance', unit: 'km' }, rideMin: { label: 'Ride time', unit: 'h' }, rides: { label: 'Rides', unit: 'count', noun: 'rides' }, longestRideKm: { label: 'Longest single ride', unit: 'km' },
  strengthSessions: { label: 'Strength & calisthenics sessions', unit: 'count', noun: 'sessions' }, reps: { label: 'Total reps logged', unit: 'count', noun: 'reps' },
  engineSessions: { label: 'HYROX & hybrid sessions', unit: 'count', noun: 'sessions' }, engineMin: { label: 'Engine minutes (HYROX, hybrid, cardio)', unit: 'min' }, hyroxSessions: { label: 'HYROX sessions', unit: 'count', noun: 'sessions' },
  walkKm: { label: 'Walking & rucking distance', unit: 'km' }, ruckKm: { label: 'Rucking distance', unit: 'km' }, rucks: { label: 'Rucks', unit: 'count', noun: 'rucks' },
  activeDays: { label: 'Active days', unit: 'count', noun: 'days' }, longestStreak: { label: 'Longest daily streak', unit: 'count', noun: 'days' }, totalMin: { label: 'Training time', unit: 'h' }, hardSessions: { label: 'Hard sessions (RPE 8+)', unit: 'count', noun: 'sessions' },
  groupsAtLeast2: { label: 'Disciplines with 2+ sessions', unit: 'count', noun: 'of 5' },
  legendaryTiers: { label: 'Tier challenges at Legendary', unit: 'count', noun: 'challenges' },
  hardTiers: { label: 'Tier challenges at Epic or higher', unit: 'count', noun: 'challenges' },
};

export interface Req { metric: Metric; target: number }
interface TierDef { id: string; family: Family; title: string; blurb: string; metric: Metric; targets: [number, number, number, number] }
interface EliteDef { id: string; family: Family; title: string; blurb: string; rarity: Rarity; reqs: Req[] }

/** Tiered progressive challenges: Common → Rare → Epic → Legendary. Going further upgrades the same trophy. */
export const TIER_POOL: Record<Exclude<Family, 'apex'>, TierDef[]> = {
  running: [
    { id: 'run-distance', family: 'running', title: 'Distance Ladder', blurb: 'Stack running kilometres all month — every run counts.', metric: 'runKm', targets: [25, 60, 120, 200] },
    { id: 'run-long', family: 'running', title: 'Long Run Summit', blurb: 'Build one long run this month — each step up the distance upgrades your trophy.', metric: 'longestRunKm', targets: [8, 15, 25, 42.2] },
    { id: 'run-frequency', family: 'running', title: 'Run Club Rhythm', blurb: 'Lace up often. Short or long, each run moves you up.', metric: 'runs', targets: [6, 12, 18, 26] },
  ],
  strength: [
    { id: 'strength-sessions', family: 'strength', title: 'Iron Sessions', blurb: 'Log strength or calisthenics sessions — consistency builds the frame.', metric: 'strengthSessions', targets: [4, 8, 12, 18] },
    { id: 'strength-reps', family: 'strength', title: 'Rep Mountain', blurb: 'Every logged rep counts toward the summit: push-ups, pull-ups, squats, lifts.', metric: 'reps', targets: [1000, 2500, 5000, 9000] },
  ],
  cycling: [
    { id: 'ride-distance', family: 'cycling', title: 'Road Miles', blurb: 'Outdoor or indoor — rack up cycling distance this month.', metric: 'rideKm', targets: [60, 150, 300, 500] },
    { id: 'ride-time', family: 'cycling', title: 'Saddle Hours', blurb: 'Time in the saddle, any bike. Steady hours build the engine.', metric: 'rideMin', targets: [180, 360, 720, 1200] },
  ],
  engine: [
    { id: 'engine-sessions', family: 'engine', title: 'Hybrid Engine', blurb: 'HYROX sims, hybrid bricks and station work — log the sessions.', metric: 'engineSessions', targets: [2, 4, 8, 12] },
    { id: 'engine-minutes', family: 'engine', title: 'Engine Minutes', blurb: 'Minutes of HYROX, hybrid and conditioning work this month.', metric: 'engineMin', targets: [120, 300, 600, 900] },
  ],
  rucking: [
    { id: 'walk-distance', family: 'rucking', title: 'Trail & Ruck Miles', blurb: 'Walks, hikes and rucks — distance under your own feet.', metric: 'walkKm', targets: [20, 50, 100, 160] },
    { id: 'ruck-sessions', family: 'rucking', title: 'Loaded Marches', blurb: 'Strap on a pack. Log rucks (any walk titled “ruck” or a rucking program).', metric: 'rucks', targets: [2, 4, 8, 12] },
  ],
  consistency: [
    { id: 'active-days', family: 'consistency', title: 'Show-Up Days', blurb: 'Train on as many days as you can. Any logged workout makes the day active.', metric: 'activeDays', targets: [8, 14, 20, 26] },
    { id: 'total-time', family: 'consistency', title: 'Time Under Work', blurb: 'Total training time across every discipline this month.', metric: 'totalMin', targets: [600, 1200, 2100, 3000] },
  ],
};

/** Elite standalone feats with a fixed rarity. A rotating set appears each month. */
export const ELITE_POOL: EliteDef[] = [
  { id: 'hybrid-apex', family: 'engine', title: 'Hybrid Apex Month', blurb: 'Run, lift and race the engine in one month — the full hybrid athlete.', rarity: 'legendary', reqs: [{ metric: 'runKm', target: 60 }, { metric: 'strengthSessions', target: 10 }, { metric: 'engineSessions', target: 4 }, { metric: 'activeDays', target: 20 }] },
  { id: 'hyrox-crucible', family: 'engine', title: 'HYROX Engine Crucible', blurb: 'A month built around race-pace engine work.', rarity: 'legendary', reqs: [{ metric: 'engineSessions', target: 10 }, { metric: 'engineMin', target: 600 }, { metric: 'runKm', target: 40 }] },
  { id: 'cali-grind', family: 'strength', title: 'Calisthenics Grind', blurb: 'High-volume bodyweight month: sessions and reps.', rarity: 'epic', reqs: [{ metric: 'strengthSessions', target: 12 }, { metric: 'reps', target: 6000 }] },
  { id: 'half-marathon-long', family: 'running', title: 'Half Marathon Long Run', blurb: 'One continuous run of at least 21.1 km this month.', rarity: 'epic', reqs: [{ metric: 'longestRunKm', target: 21.1 }] },
  { id: 'century-ride', family: 'cycling', title: 'Century Ride', blurb: 'A single ride of 100 km or more.', rarity: 'epic', reqs: [{ metric: 'longestRideKm', target: 100 }] },
  { id: 'ruck-march', family: 'rucking', title: 'Ruck March', blurb: 'Carry the load: rucking distance plus loaded sessions.', rarity: 'epic', reqs: [{ metric: 'ruckKm', target: 40 }, { metric: 'rucks', target: 6 }] },
  { id: 'five-pillar', family: 'consistency', title: 'Five-Pillar Month', blurb: 'Two or more sessions in every discipline: run, ride, strength, engine and walk/ruck.', rarity: 'epic', reqs: [{ metric: 'groupsAtLeast2', target: 5 }] },
  { id: 'iron-streak', family: 'consistency', title: 'Iron Streak', blurb: 'Train 14 days in a row without a gap.', rarity: 'legendary', reqs: [{ metric: 'longestStreak', target: 14 }] },
  { id: 'red-line', family: 'engine', title: 'Red Line', blurb: 'Hard sessions (RPE 8 or more) — the month you went to the edge.', rarity: 'legendary', reqs: [{ metric: 'hardSessions', target: 12 }, { metric: 'activeDays', target: 18 }] },
];
/** Mythic prestige feats. The Triple Crown is in every month; one more rotates. */
export const TRIPLE_CROWN: EliteDef = { id: 'mythic-triple-crown', family: 'apex', title: 'Mythic Triple Crown', blurb: 'Reach Legendary in three tier challenges in the same month. The rarest trophy in HYBRD.', rarity: 'mythic', reqs: [{ metric: 'legendaryTiers', target: 3 }] };
export const MYTHIC_POOL: EliteDef[] = [
  { id: 'mythic-apex-ascendant', family: 'apex', title: 'Apex Ascendant', blurb: 'Elite volume on every axis: 200 km running, 18 strength sessions, 26 active days.', rarity: 'mythic', reqs: [{ metric: 'runKm', target: 200 }, { metric: 'strengthSessions', target: 18 }, { metric: 'activeDays', target: 26 }] },
  { id: 'mythic-engine-immortal', family: 'apex', title: 'Engine Immortal', blurb: '16 HYROX/hybrid sessions and 20 hours of engine work in one month.', rarity: 'mythic', reqs: [{ metric: 'engineSessions', target: 16 }, { metric: 'engineMin', target: 1200 }] },
  { id: 'mythic-grand-tour', family: 'apex', title: 'Grand Tour', blurb: '800 km on the bike plus a 160 km single ride.', rarity: 'mythic', reqs: [{ metric: 'rideKm', target: 800 }, { metric: 'longestRideKm', target: 160 }] },
  { id: 'mythic-hybrid-sovereign', family: 'apex', title: 'Hybrid Sovereign', blurb: 'Epic or higher in five tier challenges in one month.', rarity: 'mythic', reqs: [{ metric: 'hardTiers', target: 5 }] },
];

/** Twelve monthly themes — one per calendar month. */
export const THEMES: { name: string; tagline: string }[] = [
  { name: 'New Engine', tagline: 'Start the year with a bigger aerobic base.' },
  { name: 'Iron Heart', tagline: 'Short days, strong lungs, stronger habits.' },
  { name: 'Spring Thaw', tagline: 'Shake off winter and open up the stride.' },
  { name: 'Momentum', tagline: 'Stack the weeks — consistency compounds.' },
  { name: 'Race Season', tagline: 'Sharpen the engine for the start line.' },
  { name: 'Solstice Surge', tagline: 'Longest days, longest efforts.' },
  { name: 'Heat Forge', tagline: 'Summer volume, forged under pressure.' },
  { name: 'Peak Block', tagline: 'Your hardest month of the year starts here.' },
  { name: 'Second Wind', tagline: 'Reset, rebuild and come back faster.' },
  { name: 'Hunter’s Engine', tagline: 'Cool air, fast miles, heavy carries.' },
  { name: 'Grit Month', tagline: 'When the weather turns, the hybrids show up.' },
  { name: 'Winter Forge', tagline: 'Close the year with your strongest month.' },
];

export interface Challenge {
  id: string; // stable within the month, e.g. "run-distance"
  kind: 'tier' | 'elite';
  family: Family; title: string; blurb: string;
  /** Tier challenges: one metric with 4 ascending targets (Common → Legendary). */
  metric?: Metric; targets?: number[];
  /** Elite: fixed rarity, all requirements must be met. */
  rarity?: Rarity; reqs?: Req[];
}
export interface Lineup { month: string; name: string; label: string; theme: string; tagline: string; challenges: Challenge[] }

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** Deterministic lineup for a month: one tier challenge per discipline family, three elite feats and two Mythics. */
export function monthlyLineup(month: string): Lineup {
  const { y, m } = parseMonth(month);
  const idx = y * 12 + m; // absolute month number → rotates cleanly through every variant
  const challenges: Challenge[] = [];
  const fams = Object.keys(TIER_POOL) as (keyof typeof TIER_POOL)[];
  fams.forEach((f, i) => {
    const pool = TIER_POOL[f];
    const t = pool[(idx + i) % pool.length];
    challenges.push({ id: t.id, kind: 'tier', family: t.family, title: t.title, blurb: t.blurb, metric: t.metric, targets: [...t.targets].map((v) => (t.metric === 'activeDays' ? Math.min(v, daysInMonth(month)) : v)) });
  });
  // Three elite feats: a different window of the pool each month (stride 3 over 9 → all 12 months differ with the tier mix).
  const off = (idx * 2 + (hash(month) % 3)) % ELITE_POOL.length;
  for (let k = 0; k < 3; k++) { const e = ELITE_POOL[(off + k * 3) % ELITE_POOL.length]; challenges.push({ id: e.id, kind: 'elite', family: e.family, title: e.title, blurb: e.blurb, rarity: e.rarity, reqs: e.reqs }); }
  const myth = MYTHIC_POOL[idx % MYTHIC_POOL.length];
  for (const e of [myth, TRIPLE_CROWN]) challenges.push({ id: e.id, kind: 'elite', family: e.family, title: e.title, blurb: e.blurb, rarity: e.rarity, reqs: e.reqs });
  const th = THEMES[m];
  return { month, name: monthName(month), label: monthLabel(month), theme: th.name, tagline: th.tagline, challenges };
}

// ---------- Progress ----------
export interface TierProgress { tier: number; rarity: Rarity | null; value: number; next: number | null; nextRarity: Rarity | null; pct: number; pctToNext: number }
export interface ReqProgress extends Req { value: number; done: boolean; pct: number }
export interface Progress { challenge: Challenge; earned: Rarity | null; pct: number; tier?: TierProgress; reqs?: ReqProgress[] }

export function metricValue(s: MonthStats, metric: Metric, tierCtx?: { legendary: number; hard: number }): number {
  if (metric === 'groupsAtLeast2') return Object.values(s.groups).filter((n) => n >= 2).length;
  if (metric === 'legendaryTiers') return tierCtx?.legendary || 0;
  if (metric === 'hardTiers') return tierCtx?.hard || 0;
  return (s[metric] as number) || 0;
}
export function tierProgress(value: number, targets: number[]): TierProgress {
  let tier = 0; while (tier < targets.length && value >= targets[tier]) tier++;
  const next = tier < targets.length ? targets[tier] : null;
  const prev = tier > 0 ? targets[tier - 1] : 0;
  const top = targets[targets.length - 1];
  return { tier, rarity: tier ? TIER_RARITIES[tier - 1] : null, value, next, nextRarity: next == null ? null : TIER_RARITIES[tier], pct: Math.min(1, value / top), pctToNext: next == null ? 1 : Math.max(0, Math.min(1, (value - prev) / (next - prev))) };
}
/** Progress for every challenge in the lineup. `joined` limits which tier challenges count toward the Crown feats. */
export function lineupProgress(lineup: Lineup, s: MonthStats, joined?: string[]): Progress[] {
  const out: Progress[] = [];
  const inJoined = (id: string) => !joined || joined.includes(id);
  let legendary = 0, hard = 0;
  for (const c of lineup.challenges) if (c.kind === 'tier') {
    const tp = tierProgress(metricValue(s, c.metric!), c.targets!);
    out.push({ challenge: c, earned: tp.rarity, pct: tp.pct, tier: tp });
    if (inJoined(c.id)) { if (tp.tier >= 4) legendary++; if (tp.tier >= 3) hard++; }
  }
  for (const c of lineup.challenges) if (c.kind === 'elite') {
    const reqs = c.reqs!.map((r) => { const v = metricValue(s, r.metric, { legendary, hard }); return { ...r, value: v, done: v >= r.target, pct: Math.min(1, v / r.target) }; });
    const done = reqs.every((r) => r.done);
    out.push({ challenge: c, earned: done ? c.rarity! : null, pct: reqs.reduce((a, r) => a + r.pct, 0) / reqs.length, reqs });
  }
  return out;
}

// ---------- Trophies & persistence (stored in profile.challenges, synced with the profile) ----------
export interface Trophy {
  key: string; // `${month}:${challengeId}`
  month: string; challengeId: string; title: string; family: Family; kind: 'tier' | 'elite';
  rarity: Rarity; tier?: number;
  earnedAt: string; // first unlock (ISO)
  upgradedAt?: string; // last rarity upgrade (ISO)
  /** Qualifying stats at the moment it was earned / last upgraded. */
  stats: { label: string; value: number; unit: string; target: number }[];
}
export interface ChallengeState { v: 1; joined: Record<string, string[]>; trophies: Trophy[] }
export const emptyChallengeState = (): ChallengeState => ({ v: 1, joined: {}, trophies: [] });
export const normalizeState = (s?: Partial<ChallengeState> | null): ChallengeState => ({ v: 1, joined: { ...(s?.joined || {}) }, trophies: Array.isArray(s?.trophies) ? [...s!.trophies] : [] });

export function setJoined(state: ChallengeState, month: string, id: string, on: boolean): ChallengeState {
  const cur = new Set(state.joined[month] || []);
  if (on) cur.add(id); else cur.delete(id);
  return { ...state, joined: { ...state.joined, [month]: [...cur] } };
}
export const isJoined = (state: ChallengeState, month: string, id: string) => (state.joined[month] || []).includes(id);

const statRows = (p: Progress) => p.tier
  ? [{ label: METRIC_INFO[p.challenge.metric!].label, value: p.tier.value, unit: METRIC_INFO[p.challenge.metric!].unit, target: p.challenge.targets![Math.max(0, p.tier.tier - 1)] }]
  : p.reqs!.map((r) => ({ label: METRIC_INFO[r.metric].label, value: r.value, unit: METRIC_INFO[r.metric].unit, target: r.target }));

/**
 * Awards and upgrades trophies for joined challenges of `month`. Returns the new state (same object when nothing
 * changed) and the list of trophies that are new or upgraded — for the unlock banner. Trophies are never downgraded
 * or removed (deleting a workout later doesn't take a trophy away), and leaving a challenge keeps what you earned.
 */
export function award(state: ChallengeState, workouts: Workout[], month: string, now = new Date()): { state: ChallengeState; unlocked: Trophy[] } {
  const joined = state.joined[month] || [];
  if (!joined.length) return { state, unlocked: [] };
  const lineup = monthlyLineup(month);
  const prog = lineupProgress(lineup, monthStats(workouts, month), joined);
  const byKey = new Map(state.trophies.map((t) => [t.key, t]));
  const unlocked: Trophy[] = [];
  for (const p of prog) {
    if (!p.earned || !joined.includes(p.challenge.id)) continue;
    const key = `${month}:${p.challenge.id}`;
    const cur = byKey.get(key);
    if (cur && rarityRank(cur.rarity) >= rarityRank(p.earned)) continue;
    const t: Trophy = { key, month, challengeId: p.challenge.id, title: p.challenge.title, family: p.challenge.family, kind: p.challenge.kind, rarity: p.earned, tier: p.tier?.tier, earnedAt: cur?.earnedAt || now.toISOString(), ...(cur ? { upgradedAt: now.toISOString() } : {}), stats: statRows(p) };
    byKey.set(key, t); unlocked.push(t);
  }
  if (!unlocked.length) return { state, unlocked };
  return { state: { ...state, trophies: [...byKey.values()] }, unlocked };
}

/** Rarest first, then newest. */
export const sortTrophies = (ts: Trophy[]) => [...ts].sort((a, b) => rarityRank(b.rarity) - rarityRank(a.rarity) || (b.upgradedAt || b.earnedAt).localeCompare(a.upgradedAt || a.earnedAt));
export const countByRarity = (ts: Trophy[]) => Object.fromEntries(RARITIES.map((r) => [r.id, ts.filter((t) => t.rarity === r.id).length])) as Record<Rarity, number>;

// ---------- Formatting ----------
export function fmtMetric(v: number, unit: 'km' | 'min' | 'h' | 'count', units: 'metric' | 'imperial' = 'metric') {
  if (unit === 'km') { const d = units === 'imperial' ? v / 1.609344 : v; const u = units === 'imperial' ? 'mi' : 'km'; return `${d >= 100 ? Math.round(d) : Math.round(d * 10) / 10} ${u}`; }
  if (unit === 'min' || unit === 'h') { const mins = Math.round(v); if (unit === 'min' && mins < 120) return `${mins} min`; const h = Math.floor(mins / 60), m = mins % 60; return m ? `${h} h ${m} min` : `${h} h`; }
  return Math.round(v).toLocaleString('en-US');
}
export const fmtReq = (metric: Metric, target: number, units: 'metric' | 'imperial' = 'metric') => {
  const mi = METRIC_INFO[metric];
  return mi.unit === 'count' ? `${fmtMetric(target, 'count')} ${mi.noun || ''}`.trim() : fmtMetric(target, mi.unit, units);
};
