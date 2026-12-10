// One voice setting for the whole app: Female / Male (+ optionally a named voice), applied to meditation guidance,
// the last-10-seconds countdown, mile / km announcements, interval cues and the lesson "Listen" button.
//
// The Web Speech API does NOT say whether a voice is female or male, so this file keeps a curated name → gender map for the
// voices that ship on iPhone / iPad, Mac, Android (Google), Windows and Chrome, ranks them by quality, and falls back
// gracefully when a device lacks one gender. Pure functions (no DOM) so they are unit-tested with fake voice lists.

export type Gender = 'female' | 'male';
export interface VoiceChoice { gender: Gender; /** A voice name saved on this device; ignored when it isn't installed here (the profile syncs between devices). */ name?: string }
export const DEFAULT_CHOICE: VoiceChoice = { gender: 'female' };

/** The bits of SpeechSynthesisVoice we use (so tests can pass plain objects). */
export interface VoiceLike { name: string; lang: string; localService?: boolean; voiceURI?: string; default?: boolean }

// Base names (first word, lower-case, without "(English (US))" suffixes). Best-effort — a name that isn't listed is "unknown".
const FEMALE = new Set([
  // iOS / macOS
  'samantha', 'ava', 'allison', 'susan', 'victoria', 'karen', 'moira', 'tessa', 'serena', 'kate', 'fiona', 'veena', 'nicky', 'zoe', 'joelle', 'noelle',
  'kathy', 'vicki', 'shelley', 'sandy', 'flo', 'grandma', 'princess', 'agnes', 'catherine', 'stephanie', 'martha', 'isha', 'lekha',
  // Windows / Edge (Microsoft)
  'zira', 'hazel', 'linda', 'heather', 'jenny', 'aria', 'michelle', 'emma', 'amber', 'ashley', 'cora', 'elizabeth', 'jane', 'monica', 'sara', 'natasha', 'clara', 'libby', 'maisie', 'mia', 'sonia', 'neerja', 'heera', 'yan', 'leah', 'molly', 'nancy',
]);
const MALE = new Set([
  // iOS / macOS
  'daniel', 'aaron', 'alex', 'arthur', 'oliver', 'evan', 'tom', 'lee', 'gordon', 'rishi', 'fred', 'reed', 'eddy', 'rocko', 'ralph', 'albert', 'bruce', 'junior', 'jorge', 'nathan', 'gary',
  // Windows / Edge (Microsoft)
  'david', 'mark', 'guy', 'ryan', 'george', 'richard', 'james', 'sean', 'ravi', 'liam', 'eric', 'davis', 'tony', 'brian', 'christopher', 'roger', 'steffan', 'william', 'mitchell', 'alfie', 'connor', 'thomas', 'jason', 'andrew', 'jacob', 'ethan', 'noah', 'prabhat',
]);
// Novelty / robotic voices that would ruin a meditation or a countdown: never auto-picked.
const NOVELTY = new Set(['albert', 'bad', 'bahh', 'bells', 'boing', 'bubbles', 'cellos', 'deranged', 'good', 'hysterical', 'jester', 'organ', 'superstar', 'trinoids', 'whisper', 'wobble', 'zarvox', 'fred', 'ralph', 'junior', 'kathy', 'princess', 'grandma', 'grandpa', 'eddy', 'flo', 'reed', 'rocko', 'sandy', 'shelley']);
// Nicest-sounding first: used as a tie-breaker inside a quality tier.
const PREFER_F = ['samantha', 'ava', 'allison', 'serena', 'susan', 'karen', 'moira', 'tessa', 'nicky', 'jenny', 'aria', 'zira', 'victoria', 'kate', 'fiona'];
const PREFER_M = ['daniel', 'aaron', 'evan', 'alex', 'arthur', 'oliver', 'guy', 'davis', 'ryan', 'tom', 'lee', 'david', 'mark', 'gordon', 'rishi'];
// Google TTS on Android names voices like "en-us-x-sfg#female_1-local"; the short codes below are the well-known ones.
const ANDROID_F = new Set(['sfg', 'tpf', 'tpc', 'iob', 'iog']);
const ANDROID_M = new Set(['iol', 'iom', 'tpd', 'ioc']);

export const isEnglish = (v: VoiceLike) => /^en([-_]|$)/i.test(v.lang || '');
/** "Daniel (English (United Kingdom))" → "daniel"; "Microsoft Aria Online (Natural) - English (US)" → "aria". */
export function baseName(name: string): string {
  const n = (name || '').toLowerCase().replace(/^(microsoft|google|apple)\s+/, '').replace(/\(.*$/, '').replace(/[-–].*$/, '').trim();
  return n.split(/\s+/)[0] || '';
}
export function genderOf(v: VoiceLike): Gender | 'unknown' {
  const raw = (v.name || '') + ' ' + (v.voiceURI || '');
  const n = raw.toLowerCase();
  if (/(#|\b|_)female/.test(n)) return 'female';
  if (/(#|\b|_)male/.test(n)) return 'male';
  const m = /-x-([a-z]{3})\b/.exec(n);
  if (m) { if (ANDROID_F.has(m[1])) return 'female'; if (ANDROID_M.has(m[1])) return 'male'; }
  const b = baseName(v.name);
  if (FEMALE.has(b)) return 'female';
  if (MALE.has(b)) return 'male';
  if (/^google\s+(us\s+|uk\s+|australian\s+|indian\s+)?english\b/.test(n.trim())) return 'female'; // Chrome's default Google voice is female
  return 'unknown';
}
export const isNovelty = (v: VoiceLike) => NOVELTY.has(baseName(v.name)) && !/premium|enhanced|natural|neural/i.test(v.name);

/** Higher is better. Premium / Enhanced / Natural / Neural first, then Google, then installed-on-device voices. */
export function qualityOf(v: VoiceLike): number {
  const n = (v.name || '') + ' ' + (v.voiceURI || '');
  let q = 0;
  if (/premium/i.test(n)) q += 40;
  if (/natural|neural|online/i.test(n)) q += 40;
  if (/enhanced/i.test(n)) q += 30;
  if (/siri/i.test(n)) q += 30;
  // Remote Google voices (Chrome) are fallbacks: on-device voices are more reliable and start instantly.
  if (/compact/i.test(n)) q -= 5;
  if (v.localService) q += 12;
  if (/^en[-_]us$/i.test(v.lang || '')) q += 6; else if (/^en[-_](gb|au|ie|ca|in|za)$/i.test(v.lang || '')) q += 2;
  const b = baseName(v.name);
  const pf = PREFER_F.indexOf(b), pm = PREFER_M.indexOf(b);
  const p = pf >= 0 ? pf : pm;
  if (p >= 0) q += 15 - p; // 15 for the favourite, falling by one per place
  return q;
}

export interface VoiceInfo { voice: VoiceLike; gender: Gender | 'unknown'; label: string; quality: number }
/** Friendly label: "Samantha", "Ava (Enhanced)", "Aria (Natural)", "Google US English". */
export function labelOf(v: VoiceLike): string {
  const n = v.name || 'Voice';
  const droid = /^[a-z]{2,3}[-_][a-z]{2,4}-x-([a-z0-9]+)/i.exec(n); // Android: "en-us-x-sfg#female_1-local"
  if (droid) { const g = genderOf(v); return 'Google ' + (g === 'unknown' ? '' : g + ' ') + 'voice ' + droid[1].toUpperCase(); }
  if (/^google/i.test(n)) return n.replace(/^google\s+/i, 'Google ');
  const b = n.replace(/^Microsoft\s+/i, '').replace(/\s+Online.*$/i, '').replace(/\s*[-–].*$/, '').replace(/\s*\(.*?\)\s*$/, '').trim().replace(/\s+/g, ' ');
  const tags: string[] = [];
  if (/premium/i.test(n)) tags.push('Premium'); else if (/enhanced/i.test(n)) tags.push('Enhanced'); else if (/natural|neural/i.test(n)) tags.push('Natural');
  const accent = /^en[-_]gb/i.test(v.lang) ? 'UK' : /^en[-_]au/i.test(v.lang) ? 'AU' : /^en[-_]in/i.test(v.lang) ? 'IN' : /^en[-_]ie/i.test(v.lang) ? 'IE' : /^en[-_]za/i.test(v.lang) ? 'ZA' : /^en[-_]ca/i.test(v.lang) ? 'CA' : '';
  const extra = tags.concat(accent ? [accent] : []);
  return b + (extra.length ? ' (' + extra.join(', ') + ')' : '');
}

/** English, non-novelty voices with a gender, best first, one entry per distinct label. */
export function rankVoices(list: readonly VoiceLike[], allowNovelty = false): VoiceInfo[] {
  const seen = new Set<string>();
  const out: VoiceInfo[] = [];
  for (const v of list || []) {
    if (!v || !isEnglish(v) || (!allowNovelty && isNovelty(v))) continue;
    const label = labelOf(v);
    const key = label.toLowerCase() + '|' + (v.lang || '').toLowerCase();
    if (seen.has(key)) continue; seen.add(key);
    out.push({ voice: v, gender: genderOf(v), label, quality: qualityOf(v) });
  }
  return out.sort((a, b) => b.quality - a.quality || a.label.localeCompare(b.label));
}
/** Voices the picker offers for a gender (max n). */
export const voicesFor = (list: readonly VoiceLike[], g: Gender, n = 4): VoiceInfo[] => rankVoices(list).filter((x) => x.gender === g).slice(0, n);

export type FallbackWhy = 'none' | 'no-voices' | 'no-gender' | 'unknown-gender';
export interface Resolved {
  voice: VoiceLike | null;
  /** Pitch multiplier to apply: 1 unless we had to fake the other gender (last resort). */
  pitch: number;
  /** none = exact match. no-voices = the device has no English voice (browser default speaks). no-gender = this device has none of the asked gender. */
  fallback: FallbackWhy;
  label: string;
  gender: Gender | 'unknown';
}
const LAST_RESORT_PITCH: Record<Gender, number> = { female: 1.18, male: 0.8 };
/** "en_US" (Android) → "en-US": engines match the language tag exactly. */
export const normLang = (l: string | undefined) => (l || 'en-US').replace(/_/g, '-');
/**
 * Every voice worth trying for a choice, best first: the named voice, then all voices of that gender, then (only as a
 * last resort, with a pitch tweak) unidentified voices and the other gender. bad = voices that failed on this device.
 */
export function candidatesFor(list: readonly VoiceLike[], choice: VoiceChoice = DEFAULT_CHOICE, bad: ReadonlySet<string> = new Set()): Resolved[] {
  let ranked = rankVoices(list);
  if (!ranked.length) ranked = rankVoices(list, true); // a device with only novelty voices still beats the browser default
  ranked = ranked.filter((x) => !bad.has(x.voice.name));
  const g: Gender = choice.gender === 'male' ? 'male' : 'female';
  const out: Resolved[] = [];
  const push = (x: VoiceInfo, pitch: number, fallback: FallbackWhy) => { if (!out.some((o) => o.voice === x.voice)) out.push({ voice: x.voice, pitch, fallback, label: x.label, gender: x.gender }); };
  if (choice.name) { const named = ranked.find((x) => x.voice.name === choice.name && (x.gender === g || x.gender === 'unknown')); if (named) push(named, 1, 'none'); }
  const same = ranked.filter((x) => x.gender === g);
  same.forEach((x) => push(x, 1, 'none'));
  // This device has no (working) voice of that gender. Prefer an unidentified voice (it might be right), else the other gender.
  ranked.filter((x) => x.gender === 'unknown').forEach((x) => push(x, LAST_RESORT_PITCH[g], 'unknown-gender'));
  ranked.filter((x) => x.gender !== g && x.gender !== 'unknown').forEach((x) => push(x, LAST_RESORT_PITCH[g], 'no-gender'));
  return out;
}
/** Pick the voice for a choice from a voice list. Never throws; an empty list gives { voice: null }. */
export function resolveVoice(list: readonly VoiceLike[], choice: VoiceChoice = DEFAULT_CHOICE, bad: ReadonlySet<string> = new Set()): Resolved {
  return candidatesFor(list, choice, bad)[0] || { voice: null, pitch: 1, fallback: 'no-voices', label: 'Device default', gender: 'unknown' };
}
/** "Daniel (en-GB, on this device)" / "Google UK English Male (en-GB, online)". */
export const describeVoice = (r: Resolved) => r.voice ? r.label + ' (' + normLang(r.voice.lang) + ', ' + (r.voice.localService === false ? 'online' : 'on this device') + ')' : 'browser default voice';
export interface DiagInfo { total: number; english: number; using: string; lastResult: string; lastError: string; fellBack: boolean; badCount: number }
/** The one-line readout shown under the Voice card. */
export const diagLine = (d: Pick<DiagInfo, 'total' | 'english' | 'using'>) => 'Using: ' + d.using + ' · ' + d.total + ' voice' + (d.total === 1 ? '' : 's') + ' (' + d.english + ' English)';

/** One line for the UI when the choice can't be honoured exactly. Empty when everything is fine. */
export function fallbackNote(r: Resolved, choice: VoiceChoice): string {
  const g = choice.gender === 'male' ? 'male' : 'female';
  if (r.fallback === 'no-voices') return 'No English voices were found on this device yet, so your browser’s default voice speaks. Voices can take a moment to load.';
  if (r.fallback === 'no-gender') return 'No ' + g + ' voice was found on this device. HYBRD uses ' + r.label + ' with a ' + (g === 'male' ? 'lower' : 'higher') + ' pitch as a last resort — you can add more voices in your device settings.';
  if (r.fallback === 'unknown-gender') return 'HYBRD couldn’t confirm a ' + g + ' voice on this device, so it uses ' + r.label + ' with a ' + (g === 'male' ? 'lower' : 'higher') + ' pitch. You can add more voices in your device settings.';
  return '';
}

/** Short spoken sample for the Preview button. */
export const previewLine = (r: Resolved) => 'Hi, I’m ' + (/^Google|voice|^Device/i.test(r.label) ? 'your guide' : r.label.replace(/\s*\(.*\)$/, '') || 'your guide') + '. I’ll guide your meditation, count down your timers and call out your miles.';

// ---------------------------------------------------------------- browser glue
export const voiceSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
let choice: VoiceChoice = { ...DEFAULT_CHOICE };
const listeners = new Set<() => void>();
export const getVoiceChoice = () => choice;
export function setVoiceChoice(c: VoiceChoice | null | undefined) {
  const next: VoiceChoice = { gender: c?.gender === 'male' ? 'male' : 'female', ...(c?.name ? { name: c.name } : {}) };
  if (next.gender === choice.gender && next.name === choice.name) return;
  choice = next; notify();
}
const notify = () => listeners.forEach((f) => { try { f(); } catch { /* ignore */ } });
/** Stored on the profile (profile.voiceCues.gender / voiceName). */
export const voiceChoiceOf = (p: { voiceCues?: { gender?: Gender; voiceName?: string } } | null | undefined): VoiceChoice =>
  ({ gender: p?.voiceCues?.gender === 'male' ? 'male' : 'female', ...(p?.voiceCues?.voiceName ? { name: p.voiceCues.voiceName } : {}) });

/** The browser's CURRENT voice list (never cached: the objects must come from getVoices() at speak time). */
export function deviceVoices(): VoiceLike[] {
  try { return voiceSupported() ? Array.from(speechSynthesis.getVoices()) : []; } catch { return []; }
}

// Voices that failed on this device (error, or no sound started) are skipped next time. Kept 3 days in localStorage.
const BAD_KEY = 'hybrd:badvoices', BAD_TTL = 3 * 24 * 3600 * 1000;
let bad = new Map<string, number>(); let badLoaded = false;
function loadBad() {
  if (badLoaded) return; badLoaded = true;
  try { const o = JSON.parse(localStorage.getItem(BAD_KEY) || '{}') as Record<string, number>; const now = Date.now(); for (const k of Object.keys(o)) if (now - o[k] < BAD_TTL) bad.set(k, o[k]); } catch { /* ignore */ }
}
export function badVoiceSet(): ReadonlySet<string> { loadBad(); return new Set(bad.keys()); }
export function markBadVoices(names: string[]) {
  loadBad(); const now = Date.now(); let ch = false;
  for (const n of names) if (n && n !== 'default' && !bad.has(n)) { bad.set(n, now); ch = true; }
  if (ch) { try { localStorage.setItem(BAD_KEY, JSON.stringify(Object.fromEntries(bad))); } catch { /* ignore */ } notify(); }
}
export function clearBadVoices() { loadBad(); bad = new Map(); try { localStorage.removeItem(BAD_KEY); } catch { /* ignore */ } notify(); }

/** The voice that will speak right now. */
export function currentVoice(c: VoiceChoice = choice): Resolved { return resolveVoice(deviceVoices(), c, badVoiceSet()); }

// Diagnostics: what the last spoken line actually did (so Jose can tell us what his device does).
export interface SpeechResult { requested: string; used: string; fellBack: boolean; error: string }
let lastResult: SpeechResult = { requested: '', used: '', fellBack: false, error: '' };
export const getSpeechResult = () => lastResult;
export function setSpeechResult(r: SpeechResult) { lastResult = r; notify(); }
export function diagInfo(): DiagInfo {
  const list = deviceVoices(); const r = currentVoice();
  const res = lastResult;
  const lastText = !res.used && !res.error ? '' : res.error && !res.used ? 'Could not play any voice (' + res.error + '). Try reloading HYBRD or restarting your browser.' : res.fellBack ? 'Couldn’t play ' + res.requested + (res.error ? ' (' + res.error + ')' : ' (no sound started)') + ', so ' + res.used + ' spoke instead.' : 'Last spoken: ' + res.used + '.';
  return { total: list.length, english: list.filter(isEnglish).length, using: describeVoice(r), lastResult: lastText, lastError: res.error, fellBack: res.fellBack, badCount: bad.size };
}
/** Re-render hook support: fires when the voice list loads (it is asynchronous in Chrome) or the choice changes. */
export function onVoicesChanged(fn: () => void): () => void {
  listeners.add(fn);
  let off = () => {};
  if (voiceSupported()) { try { speechSynthesis.addEventListener?.('voiceschanged', fn); off = () => speechSynthesis.removeEventListener?.('voiceschanged', fn); } catch { /* ignore */ } }
  return () => { listeners.delete(fn); off(); };
}
