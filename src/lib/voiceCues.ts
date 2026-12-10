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
import { applyVoice, currentVoice } from './voices';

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
/** The voice that speaks right now: your Female / Male choice (Settings › Sounds & voice cues › Voice), best quality on this device. */
export function pickVoice(): SpeechSynthesisVoice | null { try { return (currentVoice().voice as SpeechSynthesisVoice) || null; } catch { return null; } }

let ducker: ((ms: number) => void) | null = null;
/** cues.ts forwards its Spotify ducker here so voice cues lower Spotify too. */
export function setVoiceDucker(fn: ((ms: number) => void) | null) { ducker = fn; }

/** Speak now, replacing whatever is still being spoken (cues never pile up or lag behind the clock). */
export function speakNow(text: string, o: { rate?: number; pitch?: number; volume?: number } = {}) {
  if (!speechOk() || !text) return;
  try {
    cancelVoice();
    ducker?.(700 + text.length * 70);
    const u = new SpeechSynthesisUtterance(text);
    applyVoice(u, o.pitch ?? 1);
    u.rate = o.rate ?? 1.1; u.volume = o.volume ?? 1;
    speechSynthesis.speak(u);
  } catch { /* ignore */ }
}
/** Stops everything: a single utterance, the guided-speech chain and anything queued behind it. */
export function cancelVoice() { stopGuide(); try { if (speechOk()) speechSynthesis.cancel(); } catch { /* ignore */ } }
/** Ends the guided-speech chain and its queue without touching the speech engine (so a just-primed iOS unlock survives). */
function stopGuide() { guideTok++; guideActive = false; guideQueue.length = 0; for (const t of guideTimers) clearTimeout(t); guideTimers = []; }
/** True while HYBRD is speaking (single utterance or guided chain). */
export function isSpeaking() { try { return guideActive || (speechOk() && (speechSynthesis.speaking || speechSynthesis.pending)); } catch { return guideActive; } }

// ---------------------------------------------------------------- calm guided speech (meditation cues, lesson "Listen")
/**
 * Split a cue into sentences so the voice breathes between them (and long utterances never stall Chrome).
 * Splits after . ! ? … only when whitespace follows (so "4.5" and "5·5" stay whole), merges tiny fragments into the next
 * sentence and breaks very long sentences at the comma / dash nearest the middle.
 */
export function splitGuidance(text: string): string[] {
  const parts = (text || '').replace(/\s+/g, ' ').trim().replace(/([.!?…]+["”’)]*)\s+/g, '$1\u0001').split('\u0001').map((x) => x.trim()).filter(Boolean);
  const merged: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    let c = parts[i];
    while (c.length < 14 && i + 1 < parts.length) { c += ' ' + parts[++i]; }
    merged.push(c);
  }
  const out: string[] = [];
  const cut = (c: string) => {
    if (c.length <= 150) { out.push(c); return; }
    const mid = c.length / 2; let best = -1, bd = 1e9;
    c.replace(/(?:, |; | — | – |: )/g, (m, off: number) => { const d = Math.abs(off + m.length / 2 - mid); if (d < bd && off > 25 && off < c.length - 25) { bd = d; best = off + m.length; } return m; });
    if (best < 0) { out.push(c); return; }
    cut(c.slice(0, best).trim()); cut(c.slice(best).trim());
  };
  merged.forEach(cut);
  return out;
}
/** Silence after a chunk (ms): longer after an ellipsis, shorter at a clause break. */
export function gapAfter(chunk: string): number {
  if (/…["”’)]*$|\.\.\.$/.test(chunk)) return 850;
  if (/\?["”’)]*$/.test(chunk)) return 550;
  if (/[.!]["”’)]*$/.test(chunk)) return 500;
  return 260;
}
/** Rough speaking time: ~15 characters a second at normal rate. Used for scheduling and as a fallback when 'end' never fires. */
export const estimateSpeechMs = (text: string, rate = 1) => Math.round((text.length / (15 * Math.max(0.5, rate))) * 1000);
/** Total time a cue occupies at the calm pace, including the pauses between sentences. */
export const guidanceDurationMs = (text: string, rate = CALM_RATE) => splitGuidance(text).reduce((a, c) => a + estimateSpeechMs(c, rate) + gapAfter(c), 0);

export const CALM_RATE = 0.88;
export interface GuideOpts { rate?: number; pitch?: number; volume?: number;
  /** Wait this long before the first word (e.g. let a bell ring out). */ delayMs?: number;
  /** If something is already being guided, wait for it to finish instead of cutting it off. */ queue?: boolean;
  /** Queued items older than this when their turn comes are dropped (the person can read the cue on screen). */ staleMs?: number;
  /** Extra silence after each paragraph when an array of paragraphs is passed. */ paraGapMs?: number;
  onDone?: () => void }
interface GuideItem { paras: string[]; o: GuideOpts; at: number }
let guideTok = 0, guideActive = false, guideTimers: number[] = [];
const guideQueue: GuideItem[] = [];
const later = (fn: () => void, ms: number) => { const id = window.setTimeout(fn, ms); guideTimers.push(id); };

function runGuide(item: GuideItem) {
  const tok = ++guideTok; guideActive = true;
  const rate = item.o.rate ?? CALM_RATE;
  const chunks: { text: string; gap: number }[] = [];
  for (const p of item.paras) { const cs = splitGuidance(p); cs.forEach((c, i) => chunks.push({ text: c, gap: gapAfter(c) + (i === cs.length - 1 ? item.o.paraGapMs ?? 0 : 0) })); }
  const finish = () => {
    if (tok !== guideTok) return;
    guideActive = false;
    try { item.o.onDone?.(); } catch { /* ignore */ }
    let nx = guideQueue.shift();
    while (nx && performance.now() - nx.at > (nx.o.staleMs ?? 20000)) nx = guideQueue.shift(); // too late to be useful; it is on screen
    if (nx) { const q = nx; guideActive = true; const t2 = guideTok; later(() => { if (t2 === guideTok) runGuide(q); }, 900); }
  };
  const step = (i: number) => {
    if (tok !== guideTok) return;
    if (i >= chunks.length) { finish(); return; }
    const c = chunks[i];
    let adv = false;
    const next = () => { if (adv || tok !== guideTok) return; adv = true; later(() => step(i + 1), c.gap); };
    try {
      const u = new SpeechSynthesisUtterance(c.text);
      applyVoice(u, item.o.pitch ?? 0.95);
      u.rate = rate; u.volume = item.o.volume ?? 1;
      u.onend = next; u.onerror = next;
      if (i === 0) ducker?.(estimateSpeechMs(item.paras.join(' '), rate) + 1500);
      speechSynthesis.speak(u);
      later(next, estimateSpeechMs(c.text, rate) * 1.4 + 2500); // some engines never fire 'end'
    } catch { next(); }
  };
  step(0);
}
/**
 * Read text aloud calmly: sentence by sentence at a slower rate with natural pauses, in the chosen Female / Male voice.
 * Pass one string (a cue) or an array of paragraphs (a lesson). Cancelled by cancelVoice() / stopSpeaking().
 */
export function speakGuidance(text: string | string[], o: GuideOpts = {}) {
  if (!speechOk()) return;
  const paras = (Array.isArray(text) ? text : [text]).filter((t) => t && t.trim());
  if (!paras.length) return;
  const item: GuideItem = { paras, o, at: performance.now() };
  try {
    if (o.queue && guideActive) { guideQueue.push(item); while (guideQueue.length > 2) guideQueue.shift(); return; }
    if (o.delayMs && o.delayMs > 0) { stopGuide(); guideActive = true; const tok = guideTok; later(() => { if (tok === guideTok) runGuide(item); }, o.delayMs); }
    else { cancelVoice(); runGuide(item); }
  } catch { /* ignore */ }
}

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
