// Train › Meditation — pure, Node-testable logic (no DOM). Content lives in src/data/meditation.ts.
// General wellness only: no treatment, diagnosis or clinical claims anywhere in this feature.
import type { Rec } from './types';

export type MedLevel = 'beginner' | 'intermediate' | 'expert';
export const MED_LEVELS: { v: MedLevel; label: string; range: string; blurb: string }[] = [
  { v: 'beginner', label: 'Beginner', range: '3–10 min', blurb: 'Short, fully guided sessions: breath, body, kindness. Start here if you’re new.' },
  { v: 'intermediate', label: 'Intermediate', range: '10–20 min', blurb: 'Less talking, new skills: noting, open awareness, loving-kindness, race-day focus, walking.' },
  { v: 'expert', label: 'Expert', range: '20–45 min', blurb: 'Long sits with minimal guidance: silent timer with bells, choiceless awareness, deep rest.' },
];
export const levelLabel = (l: MedLevel) => MED_LEVELS.find((x) => x.v === l)!.label;

/** When a cue appears: seconds from the start (s), seconds before the end (e) or a fraction of the session (f). */
export type Anchor = { s: number } | { e: number } | { f: number };
export interface MedCue { at: Anchor; text: string; /** Spoken version if different (shorter). */ say?: string }
/** Repeated gentle reminders through the middle of long sessions. */
export interface MedRepeat { from: number; untilEnd: number; every: number; texts: string[] }
export type PacerId = 'box' | 'sigh' | 'calm' | 'even';
export interface PacerPhase { kind: 'in' | 'top' | 'hold' | 'out'; sec: number; label: string }
export const PACERS: Record<PacerId, { name: string; phases: PacerPhase[]; holds: boolean }> = {
  box: { name: 'Box breathing 4·4·4·4', holds: true, phases: [{ kind: 'in', sec: 4, label: 'Breathe in' }, { kind: 'hold', sec: 4, label: 'Hold' }, { kind: 'out', sec: 4, label: 'Breathe out' }, { kind: 'hold', sec: 4, label: 'Hold' }] },
  sigh: { name: 'Cyclic sighing', holds: false, phases: [{ kind: 'in', sec: 2.5, label: 'In through the nose' }, { kind: 'top', sec: 1, label: 'Sip in a little more' }, { kind: 'out', sec: 6.5, label: 'Long, slow breath out' }] },
  calm: { name: 'Long exhale 4·6', holds: false, phases: [{ kind: 'in', sec: 4, label: 'Breathe in' }, { kind: 'out', sec: 6, label: 'Breathe out slowly' }] },
  even: { name: 'Even breathing 5·5', holds: false, phases: [{ kind: 'in', sec: 5, label: 'Breathe in' }, { kind: 'out', sec: 5, label: 'Breathe out' }] },
};
export interface PacerWindow { pacer: PacerId; from: Anchor; to: Anchor }

export type Posture = 'sit' | 'lie' | 'walk' | 'sit-or-lie';
export interface MedSession {
  id: string; level: MedLevel; name: string; technique: string;
  minutes: number; lengths?: number[];
  summary: string; bestFor: string; posture: Posture;
  cues: MedCue[]; repeat?: MedRepeat; pacer?: PacerWindow[];
  /** Default interval bell (minutes, 0 = none). */
  bellEvery?: number;
  note?: string; src: string[];
}
export interface ResolvedCue { t: number; text: string; say: string }

export function anchorSec(a: Anchor, total: number): number {
  if ('s' in a) return a.s;
  if ('e' in a) return total - a.e;
  return Math.round(a.f * total);
}
/** Cue timeline for a chosen length: sorted, inside the session, at least MIN_GAP s apart (crowded cues are nudged later, never dropped unless they'd run past the end; fixed cues win over repeats). */
export const MIN_GAP = 8;
export function resolveCues(s: MedSession, totalSec: number): ResolvedCue[] {
  const fixed = s.cues.map((c) => ({ t: Math.max(0, anchorSec(c.at, totalSec)), text: c.text, say: c.say ?? c.text }))
    .filter((c) => c.t >= 0 && c.t <= totalSec - 3);
  const out = [...fixed].sort((a, b) => a.t - b.t);
  // drop fixed cues that collide (shorter sessions): keep the earlier one, unless it's the opening cue
  const dedup: ResolvedCue[] = [];
  for (const c of out) { const last = dedup[dedup.length - 1]; const t = last && c.t - last.t < MIN_GAP ? last.t + MIN_GAP : c.t; if (t <= totalSec - 3) dedup.push({ ...c, t }); }
  if (s.repeat) {
    const r = s.repeat; let i = 0;
    for (let t = r.from; t <= totalSec - r.untilEnd; t += r.every) {
      if (dedup.some((c) => Math.abs(c.t - t) < 30)) continue;
      const txt = r.texts[i++ % r.texts.length];
      dedup.push({ t, text: txt, say: txt });
    }
    dedup.sort((a, b) => a.t - b.t);
  }
  return dedup;
}
/** Index of the cue showing at time t (-1 before the first). */
export function cueIndexAt(cues: ResolvedCue[], t: number): number {
  let idx = -1; for (let i = 0; i < cues.length; i++) { if (cues[i].t <= t) idx = i; else break; } return idx;
}
/** Interval bells (seconds) — never in the first or last minute; the end bell is separate. */
export function bellTimes(totalSec: number, everyMin: number): number[] {
  if (!everyMin || everyMin <= 0) return [];
  const out: number[] = []; for (let t = everyMin * 60; t <= totalSec - 60; t += everyMin * 60) out.push(t); return out;
}
/** Swap a breath-hold pattern for even 5·5 breathing when holds aren’t advised (pregnancy, heart, lung, epilepsy, panic). */
export const safePacer = (p: PacerId, holdsOk: boolean): PacerId => (!holdsOk && PACERS[p].holds ? 'even' : p);
export interface PacerState { pacer: PacerId; phase: PacerPhase; idx: number; left: number; progress: number; cycle: number }
export function pacerAt(s: MedSession, totalSec: number, t: number, holdsOk: boolean): PacerState | null {
  if (!s.pacer) return null;
  for (const w of s.pacer) {
    const a = anchorSec(w.from, totalSec), b = Math.min(totalSec, anchorSec(w.to, totalSec));
    if (t < a || t >= b) continue;
    const id = safePacer(w.pacer, holdsOk), ph = PACERS[id].phases, cyc = ph.reduce((x, p) => x + p.sec, 0);
    const into = t - a, cycle = Math.floor(into / cyc); let r = into - cycle * cyc;
    for (let i = 0; i < ph.length; i++) { if (r < ph[i].sec) return { pacer: id, phase: ph[i], idx: i, left: ph[i].sec - r, progress: r / ph[i].sec, cycle }; r -= ph[i].sec; }
  }
  return null;
}
/** Orb scale 0.55 → 1 while breathing in, holds stay, breathing out shrinks. */
export function orbScale(st: PacerState | null, t = 0): number {
  if (!st) return 0.78 + 0.06 * Math.sin((t / 10) * Math.PI * 2); // gentle idle "breath" (10 s)
  const ph = PACERS[st.pacer].phases, lo = 0.55, hi = 1, mid = 0.88;
  const hasTop = ph.some((x) => x.kind === 'top'), k = st.phase.kind, p = ease(st.progress);
  if (k === 'in') return lo + ((hasTop ? mid : hi) - lo) * p;
  if (k === 'top') return mid + (hi - mid) * p;
  if (k === 'out') return hi - (hi - lo) * p;
  const prev = ph[st.idx - 1]?.kind;
  return prev === 'in' || prev === 'top' ? hi : lo;
}
const ease = (p: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, p)));

// ---------------------------------------------------------------- logging + stats
/** A logged meditation lives in the Mind sessions collection (kind 'meditate'), so it syncs with mind_sessions. */
export interface MedLog extends Rec { date: string; kind: 'meditate'; ref: string; minutes: number; secs?: number; level?: MedLevel; path?: string; partial?: boolean; sample?: boolean }
export const isMedLog = (r: unknown): r is MedLog => !!r && typeof r === 'object' && (r as MedLog).kind === 'meditate' && !(r as MedLog).deleted;
/** Minutes to log: whole minutes, at least 1 once you’ve sat 60 s; under 60 s nothing is logged. */
export const minutesFor = (secs: number) => (secs < 60 ? 0 : Math.max(1, Math.round(secs / 60)));

const DAY = 86400000;
const toDay = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
export const addDaysKey = (d: string, n: number) => new Date(toDay(d) + n * DAY).toISOString().slice(0, 10);
export const daysApart = (a: string, b: string) => Math.round((toDay(b) - toDay(a)) / DAY);
export function streakOf(dates: string[], today: string): number {
  const s = new Set(dates); let d = s.has(today) ? today : addDaysKey(today, -1), n = 0;
  while (s.has(d)) { n++; d = addDaysKey(d, -1); } return n;
}
export function bestStreakOf(dates: string[]): number {
  const u = [...new Set(dates)].sort(); let best = 0, cur = 0, prev = '';
  for (const d of u) { cur = prev && addDaysKey(prev, 1) === d ? cur + 1 : 1; best = Math.max(best, cur); prev = d; } return best;
}
export interface MedStats { total: number; minutes: number; week: number; weekMinutes: number; streak: number; best: number; days: number; byLevel: Record<MedLevel, number>; last7: { day: string; minutes: number }[]; longest: number }
export function medStats(all: unknown[], today: string): MedStats {
  const logs = all.filter(isMedLog);
  const dates = logs.map((l) => l.date.slice(0, 10));
  const inWeek = logs.filter((l) => { const d = daysApart(l.date.slice(0, 10), today); return d >= 0 && d < 7; });
  const byLevel: Record<MedLevel, number> = { beginner: 0, intermediate: 0, expert: 0 };
  logs.forEach((l) => { if (l.level && l.level in byLevel) byLevel[l.level]++; });
  return {
    total: logs.length, minutes: logs.reduce((a, l) => a + (+l.minutes || 0), 0), week: inWeek.length, weekMinutes: inWeek.reduce((a, l) => a + (+l.minutes || 0), 0),
    streak: streakOf(dates, today), best: bestStreakOf(dates), days: new Set(dates).size, byLevel,
    last7: Array.from({ length: 7 }, (_, i) => { const day = addDaysKey(today, i - 6); return { day, minutes: logs.filter((l) => l.date.slice(0, 10) === day).reduce((a, l) => a + (+l.minutes || 0), 0) }; }),
    longest: logs.reduce((a, l) => Math.max(a, +l.minutes || 0), 0),
  };
}
/** Start-here path progress: days completed are logs with path 'start:N'. Days unlock in order; missing a day never resets anything. */
export function pathProgress(all: unknown[], days: number): { done: Set<number>; next: number | null; pct: number } {
  const done = new Set(all.filter(isMedLog).filter((l) => l.path?.startsWith('start:')).map((l) => +l.path!.split(':')[1]).filter((n) => n >= 1 && n <= days));
  let next: number | null = null; for (let d = 1; d <= days; d++) if (!done.has(d)) { next = d; break; }
  return { done, next, pct: Math.round((done.size / days) * 100) };
}

// ---------------------------------------------------------------- prefs (synced on the profile as profile.meditate)
/**
 * Seconds to wait before a cue's first word so it never talks over a bell that is ringing: a bowl strike rings for ~3 s
 * (the opening bell at t = 0 too). 0 when no bell was struck in the last margin seconds.
 */
export function guidanceDelay(t: number, bellTimes: readonly number[], opts: { startBell?: boolean; margin?: number } = {}): number {
  const margin = opts.margin ?? 3;
  const all = opts.startBell ? [0, ...bellTimes] : bellTimes;
  let d = 0;
  for (const b of all) if (b <= t + 0.001 && t < b + margin) d = Math.max(d, b + margin - t);
  return Math.round(d * 1000) / 1000;
}
/** After a pause only a cue that began moments ago is repeated; an old one would be confusing. */
export const REPLAY_WITHIN_S = 25;
export const shouldReplayOnResume = (t: number, cueT: number) => t - cueT >= 0 && t - cueT <= REPLAY_WITHIN_S;

export interface MeditatePrefs { voice?: boolean; bell?: boolean; bellEvery?: number; habitAfter?: string; habitMin?: number }
export const medPrefs = (p?: MeditatePrefs) => ({ voice: p?.voice ?? true, bell: p?.bell ?? true, bellEvery: p?.bellEvery, habitAfter: p?.habitAfter || '', habitMin: p?.habitMin || 5 });
export const HABIT_ANCHORS = ['I make my morning coffee', 'I finish my workout', 'I get home', 'I brush my teeth at night', 'I get into bed', 'my lunch break starts'];
export const mmss = (s: number) => { const v = Math.max(0, Math.round(s)); return Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0'); };

/** Wording guard used by the tests: no treatment/cure/diagnosis/guarantee claims. */
export const CLAIM_WORDS = /\b(cures?|cured|treats?|treatment for|heals?|diagnos\w*|guarantee\w*|clinically proven|proven to)\b/i;
export const MED_SAFETY_SHORT = 'Meditation is general wellness practice — not therapy, diagnosis or medical care. If a session stirs up anything distressing, open your eyes, move, and stop whenever you like.';
export const BREATH_CAUTION = 'Breathing drills: never in or near water, while driving, or anywhere fainting would be unsafe. Skip breath holds if you’re pregnant or have a heart or lung condition, epilepsy or panic attacks — HYBRD swaps them for even breathing when your Mind health answers say so. Stop if you feel dizzy or tingly.';
