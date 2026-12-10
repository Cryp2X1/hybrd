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
import { badVoiceSet, candidatesFor, currentVoice, deviceVoices, getVoiceChoice, markBadVoices, normLang, setSpeechResult } from './voices';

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

// ---- the one place that talks to speechSynthesis.speak (apart from the silent unlock in primeVoice)
//  - the voice object comes from the CURRENT getVoices() list at speak time, with utterance.lang = that voice's lang (en_US → en-US);
//  - we only cancel() when something of ours is really speaking, and then wait a beat before speak() (Chrome can drop a speak()
//    issued in the same tick as cancel()); when idle we speak synchronously, which iOS needs inside a tap;
//  - a stuck "paused" engine is resumed first; every utterance is kept referenced until it ends (Chrome can garbage-collect it);
//  - watchdog: a voice that errors, or never starts, is skipped: the next voice of the same gender is tried (max 3), then the
//    browser default. Voices that failed are remembered (voices.markBadVoices) and the outcome is shown under Settings › Voice.
export const START_WATCHDOG_MS = 1500;   // on-device voice: no 'start' by now (and the engine idle) = failed
export const START_WATCHDOG_REMOTE_MS = 2500; // online voices (Google) need longer
export const START_HARD_MS = 4000;       // engine claims to be speaking but never started
export const MAX_VOICE_TRIES = 3;
export const CANCEL_GAP_MS = 60;
const FATAL_ERRORS = new Set(['synthesis-failed', 'synthesis-unavailable', 'language-unavailable', 'voice-unavailable', 'audio-busy', 'audio-hardware', 'invalid-argument']);
const live = new Set<SpeechSynthesisUtterance>();
let gen = 0, startEventsSeen = false;
export interface SpeakOpts { rate?: number; pitch?: number; volume?: number }
interface SpeakCb { onend?: () => void }
const clamp = (x: number, lo: number, hi: number, d: number) => (Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d);

/** Speak one utterance with the watchdog + fallback chain. cb.onend fires exactly once (unless cancelled meanwhile). */
function speakUtterance(text: string, o: SpeakOpts, cb: SpeakCb = {}) {
  const myGen = gen;
  const tries = candidatesFor(deviceVoices(), getVoiceChoice(), badVoiceSet()).slice(0, MAX_VOICE_TRIES);
  const failedNames: string[] = []; let lastErr = '';
  let attempt = 0, finished = false;
  const finish = () => { if (finished) return; finished = true; if (myGen === gen) cb.onend?.(); };
  const run = () => {
    if (myGen !== gen || finished) return;
    const c = attempt < tries.length ? tries[attempt] : undefined; // beyond the list: the browser's default voice
    let u: SpeechSynthesisUtterance;
    try { u = new SpeechSynthesisUtterance(text); } catch { finish(); return; }
    if (c?.voice) { try { u.voice = c.voice as SpeechSynthesisVoice; } catch { /* ignore */ } u.lang = normLang(c.voice.lang); } else u.lang = 'en-US';
    u.rate = clamp(o.rate ?? 1, 0.1, 3, 1); u.volume = clamp(o.volume ?? 1, 0, 1, 1);
    u.pitch = clamp((o.pitch ?? 1) * (c?.pitch ?? 1), 0.1, 2, 1);
    live.add(u);
    let started = false, done = false, wd = 0, endT = 0;
    const clear = () => { clearTimeout(wd); clearTimeout(endT); live.delete(u); };
    const failed = (why: string) => {
      if (done) return; done = true; clear();
      if (myGen !== gen) return;
      lastErr = why; failedNames.push(c?.voice?.name || 'default');
      if (attempt >= tries.length || why === 'not-allowed') { // nothing left to try
        setSpeechResult({ requested: tries[0]?.label || 'browser default voice', used: '', fellBack: false, error: why });
        finish(); return;
      }
      attempt++;
      try { speechSynthesis.cancel(); } catch { /* ignore */ }
      window.setTimeout(run, CANCEL_GAP_MS + 20);
    };
    u.onstart = () => {
      started = true; startEventsSeen = true; clearTimeout(wd);
      const fell = failedNames.length > 0;
      if (fell) markBadVoices(failedNames); // evidence: those failed and another voice worked
      setSpeechResult({ requested: tries[0]?.label || 'browser default voice', used: c?.label || 'browser default voice', fellBack: fell, error: fell ? lastErr : '' });
      endT = window.setTimeout(() => { if (!done) { done = true; clear(); finish(); } }, estimateSpeechMs(text, u.rate) * 1.6 + 2500); // engines that never fire 'end'
    };
    u.onend = () => { if (done) return; done = true; clear(); finish(); };
    u.onerror = (e: SpeechSynthesisErrorEvent) => {
      const err = (e && e.error) || 'error';
      if (err === 'canceled' || err === 'interrupted') { if (!done) { done = true; clear(); finish(); } return; }
      if (err === 'not-allowed') { setSpeechResult({ requested: tries[0]?.label || 'browser default voice', used: '', fellBack: false, error: 'not-allowed: tap a button in HYBRD first' }); done = true; clear(); finish(); return; }
      failed(FATAL_ERRORS.has(err) ? err : 'error ' + err);
    };
    try { if (speechSynthesis.paused) speechSynthesis.resume(); } catch { /* ignore */ }
    try { speechSynthesis.speak(u); } catch { failed('speak() threw'); return; }
    if (!text.trim()) return;
    const t0 = performance.now();
    const check = () => {
      if (done || started || myGen !== gen) return;
      const speaking = (() => { try { return speechSynthesis.speaking; } catch { return false; } })();
      const waited = performance.now() - t0;
      if (!speaking || (waited >= START_HARD_MS && startEventsSeen)) { failed('no sound started'); return; }
      if (waited >= START_HARD_MS && !startEventsSeen) return; // this engine never reports 'start': trust it
      wd = window.setTimeout(check, 400);
    };
    wd = window.setTimeout(check, c?.voice?.localService === false ? START_WATCHDOG_REMOTE_MS : START_WATCHDOG_MS);
  };
  run();
}

/** True while HYBRD itself is speaking (single utterance or guided chain). Not true for the silent unlock utterance. */
export function isSpeaking() { return guideActive || live.size > 0; }
/** Stops everything: a single utterance, the guided-speech chain and anything queued behind it. */
export function cancelVoice() { const busy = isSpeaking(); stopGuide(); live.clear(); try { if (speechOk() && (busy || speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel(); } catch { /* ignore */ } }
/** Ends the guided-speech chain and its queue without touching the speech engine (so a just-primed iOS unlock survives). */
function stopGuide() { gen++; guideTok++; guideActive = false; guideQueue.length = 0; for (const t of guideTimers) clearTimeout(t); guideTimers = []; }
/** Run fn now when nothing of ours is speaking (iOS: stays inside the tap); otherwise cancel, wait a beat, then run. */
function afterCancel(fn: () => void) {
  if (!isSpeaking()) { stopGuide(); fn(); return; }
  cancelVoice(); const g = gen;
  window.setTimeout(() => { if (g === gen) fn(); }, CANCEL_GAP_MS);
}

/** Speak now, replacing whatever is still being spoken (cues never pile up or lag behind the clock). */
export function speakNow(text: string, o: SpeakOpts = {}) {
  if (!speechOk() || !text) return;
  try {
    ducker?.(700 + text.length * 70);
    afterCancel(() => speakUtterance(text, { rate: o.rate ?? 1.1, pitch: o.pitch ?? 1, volume: o.volume ?? 1 }));
  } catch { /* ignore */ }
}
/** Call inside a tap (Start / Resume): iOS only allows speech that a gesture unlocked. */
export function primeVoice() {
  if (!speechOk()) return;
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch { /* ignore */ }
}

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
      if (i === 0) ducker?.(estimateSpeechMs(item.paras.join(' '), rate) + 1500);
      speakUtterance(c.text, { rate, pitch: item.o.pitch ?? 0.95, volume: item.o.volume ?? 1 }, { onend: next }); // onend fires once, even after a voice fallback or an engine that never says 'end'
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
    if (o.delayMs && o.delayMs > 0) { if (isSpeaking()) cancelVoice(); else stopGuide(); guideActive = true; const tok = guideTok; later(() => { if (tok === guideTok) runGuide(item); }, o.delayMs); }
    else afterCancel(() => runGuide(item));
  } catch { /* ignore */ }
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
