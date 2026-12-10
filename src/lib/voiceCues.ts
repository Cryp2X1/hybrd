// Shared voice engine for HYBRD: the last-10-seconds countdown on every timer and the distance announcements
// (every mile / km) on GPS recordings. Web Speech API only — no recordings, nothing leaves the device.
//
// Honest platform notes (also in Help):
//  - iOS Safari only lets a page speak after a tap, so every Start / Resume button calls primeVoice() (via unlockAudio).
//  - The web can't duck other apps' audio; Spotify (if connected) is lowered with setDucker in cues.ts.
//  - When the screen locks, iOS suspends the page (no JS, no GPS, no speech). Android Chrome throttles timers and
//    usually stops speech in the background. HYBRD keeps the screen awake (Wake Lock) while a timer or recording runs.
import { useEffect, useRef } from 'react';
import type { Profile } from './types';

// ---------------------------------------------------------------- prefs
export interface VoicePrefs { countdown: boolean; distance: boolean; calm: boolean }
/** Defaults: countdown ON, distance ON, calm sessions (meditation + breathwork) OFF — a spoken count would break the stillness. */
export const voicePrefsOf = (p: Pick<Profile, 'voiceCues'> | null | undefined): VoicePrefs => ({
  countdown: p?.voiceCues?.countdown !== false,
  distance: p?.voiceCues?.distance !== false,
  calm: p?.voiceCues?.calm === true,
});
let prefs: VoicePrefs = { countdown: true, distance: true, calm: false };
export function setVoicePrefs(p: VoicePrefs) { prefs = { ...p }; }
export const getVoicePrefs = () => prefs;

// ---------------------------------------------------------------- speech
export const speechOk = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
let voicePick: SpeechSynthesisVoice | null | undefined;
/** A clear English voice: the good built-ins first (iOS Samantha / Ava, Google US English on Android / Chrome). */
export function pickVoice(): SpeechSynthesisVoice | null {
  if (voicePick) return voicePick;
  try {
    const vs = speechSynthesis.getVoices().filter((v) => /^en(-|_|$)/i.test(v.lang));
    const pref = [/samantha/i, /ava/i, /allison/i, /google us english/i, /serena/i, /karen/i, /moira/i, /daniel/i];
    voicePick = pref.map((r) => vs.find((v) => r.test(v.name))).find(Boolean) || vs.find((v) => v.localService) || vs[0] || null;
  } catch { voicePick = null; }
  return voicePick;
}
if (speechOk()) { try { speechSynthesis.addEventListener?.('voiceschanged', () => { voicePick = undefined; }); } catch { /* ignore */ } }

let ducker: ((ms: number) => void) | null = null;
/** cues.ts forwards its Spotify ducker here so voice cues lower Spotify too. */
export function setVoiceDucker(fn: ((ms: number) => void) | null) { ducker = fn; }

/** Speak now, replacing whatever is still being spoken (cues never pile up or lag behind the clock). */
export function speakNow(text: string, o: { rate?: number; pitch?: number; volume?: number } = {}) {
  if (!speechOk() || !text) return;
  try {
    speechSynthesis.cancel();
    ducker?.(700 + text.length * 70);
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
    u.rate = o.rate ?? 1.1; u.pitch = o.pitch ?? 1; u.volume = o.volume ?? 1;
    speechSynthesis.speak(u);
  } catch { /* ignore */ }
}
export function cancelVoice() { try { if (speechOk()) speechSynthesis.cancel(); } catch { /* ignore */ } }
/** Call inside a tap (Start / Resume): iOS only allows speech that a gesture unlocked. */
export function primeVoice() {
  if (!speechOk()) return;
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch { /* ignore */ }
}

// ---------------------------------------------------------------- countdown (pure)
export const COUNT_FROM = 10;
/** Speak a number only if at least this much of its second is left — a late tick never says a stale number. */
export const LATE_MS = 250;
export interface CountdownMem { key: string; last: number; running: boolean; spokeAt: number }
export const countdownMem = (): CountdownMem => ({ key: '', last: Infinity, running: false, spokeAt: 0 });
export interface CountdownIn { key: string; remainMs: number; running: boolean; from?: number }
export interface CountdownOut { mem: CountdownMem; say: number | null; cancel: boolean; end?: boolean }
/**
 * One tick of the countdown. Rules:
 *  - each number 10…1 is spoken at most once per phase key, at the moment the displayed clock (ceil seconds) shows it;
 *  - the first tick of a new phase never speaks (its own label / end cue plays there), so a phase shorter than
 *    10 s counts only the seconds after it starts (a 5 s get-ready says 4, 3, 2, 1);
 *  - a missed or late tick (background, slow phone) never catches up — it skips to the current number;
 *  - pausing cancels anything still being spoken; resuming never repeats the number already said.
 */
export function countdownTick(mem: CountdownMem, i: CountdownIn): CountdownOut {
  const from = i.from ?? COUNT_FROM;
  const remS = Math.ceil(Math.max(0, i.remainMs) / 1000);
  if (i.key !== mem.key) return { mem: { key: i.key, last: remS, running: i.running, spokeAt: 0 }, say: null, cancel: false };
  const paused = mem.running && !i.running;
  const recentlySpoke = mem.last <= from;
  if (!i.running) return { mem: { ...mem, running: false }, say: null, cancel: paused && recentlySpoke };
  if (remS > mem.last) return { mem: { ...mem, last: remS, running: true }, say: null, cancel: false }; // time went back (restart / jump back)
  if (remS === 0 && mem.last >= 1 && mem.last <= from) return { mem: { ...mem, last: 0, running: true }, say: null, cancel: false, end: true }; // reached zero on this key (count-up targets)
  if (remS >= 1 && remS <= from && remS < mem.last) {
    const intoSecond = i.remainMs - (remS - 1) * 1000; // ms of this displayed second still to go
    const next = { ...mem, last: remS, running: true };
    return intoSecond >= LATE_MS ? { mem: { ...next, spokeAt: remS }, say: remS, cancel: false } : { mem: next, say: null, cancel: false };
  }
  return { mem: { ...mem, last: Math.min(mem.last, remS), running: true }, say: null, cancel: false };
}
/** Run a whole schedule through countdownTick (used by the unit tests). */
export function simulateCountdown(ticks: CountdownIn[]): number[] {
  let m = countdownMem(); const out: number[] = [];
  for (const t of ticks) { const r = countdownTick(m, t); m = r.mem; if (r.say != null) out.push(r.say); }
  return out;
}
export const NUM_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** Spoken as words so every engine says "ten" not "one zero" and short utterances start fast. */
export const countWord = (n: number) => NUM_WORDS[n] ?? String(n);

/**
 * Hook used by every countdown timer. key identifies the phase (new key = new count); remainMs is the same value the
 * screen shows (ceil to seconds); kind 'calm' uses the meditation / breathwork toggle and a slower, softer voice.
 */
export function useVoiceCountdown(o: { key: string; remainMs: number; running: boolean; kind?: 'workout' | 'calm'; from?: number; enabled?: boolean; endPhrase?: string }) {
  const mem = useRef<CountdownMem>(countdownMem());
  const calm = o.kind === 'calm';
  const on = (o.enabled ?? true) && (calm ? prefs.calm : prefs.countdown);
  useEffect(() => {
    // Toggle switched off mid-count: stop talking. An empty key (finished / stopped) only resets — the caller's end
    // cue ("Time") may be speaking right now, and Stop / Skip buttons cancel explicitly.
    if (!on) { if (mem.current.running && mem.current.last <= (o.from ?? COUNT_FROM)) cancelVoice(); mem.current = countdownMem(); return; }
    if (!o.key) { mem.current = countdownMem(); return; }
    const r = countdownTick(mem.current, { key: o.key, remainMs: o.remainMs, running: o.running, from: o.from });
    mem.current = r.mem;
    if (r.cancel) cancelVoice();
    if (r.end && o.endPhrase) speakNow(o.endPhrase, { rate: 1.1 });
    if (r.say != null) speakNow(countWord(r.say), calm ? { rate: 0.85, pitch: 0.95, volume: 0.7 } : { rate: 1.15 });
  });
  useEffect(() => () => { if (mem.current.key && mem.current.running && mem.current.last <= COUNT_FROM) cancelVoice(); }, []);
}

// ---------------------------------------------------------------- distance announcements (pure)
export const MILE_M = 1609.344;
/**
 * Completed whole units in the filtered distance. A 1 cm epsilon absorbs float error, the recorder's distance is
 * monotonic (GPS jitter under max(3 m, 0.4 × accuracy) is never added), and the count never goes down.
 */
export function distanceCrossing(prevCount: number, distM: number, unitM: number): { count: number; announce: number | null } {
  const count = Math.floor((distM + 0.01) / unitM);
  if (count > prevCount) return { count, announce: count }; // a GPS gap that crosses two marks announces only the latest
  return { count: prevCount, announce: null };
}
const plural = (n: number, w: string) => (n === 1 ? n + ' ' + w : n + ' ' + w + 's');
/** "9 minutes 32 seconds", "1 hour 2 minutes 5 seconds". */
export function spokenDuration(sec: number) {
  const s = Math.max(0, Math.round(sec)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const parts = [h ? plural(h, 'hour') : '', m ? plural(m, 'minute') : '', x || (!h && !m) ? plural(x, 'second') : ''].filter(Boolean);
  return parts.join(' ');
}
/** Pace as the clock shows it: "9:32". */
export const paceClock = (sec: number) => { const s = Math.max(0, Math.round(sec)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
export interface SplitPhraseIn { n: number; imperial: boolean; bike: boolean; totalSec: number; lastSec: number }
/**
 * Run / walk: "1 mile. Time 9 minutes 32 seconds. Last mile pace 9:32 per mile."
 * Bike:       "3 miles. Time 11 minutes 50 seconds. Average 15.2 miles per hour."
 */
export function splitPhrase(o: SplitPhraseIn) {
  const unit = o.imperial ? 'mile' : 'kilometer';
  const head = plural(o.n, unit) + '. Time ' + spokenDuration(o.totalSec) + '.';
  if (o.bike) {
    const unitsPerHour = o.totalSec > 0 ? (o.n / o.totalSec) * 3600 : 0;
    return head + ' Average ' + unitsPerHour.toFixed(1) + (o.imperial ? ' miles per hour.' : ' kilometers per hour.');
  }
  return head + ' Last ' + unit + ' pace ' + paceClock(o.lastSec) + ' per ' + unit + '.';
}
