// HB-20 follow-up (voicefix): the Female / Male voice must actually change what you hear on real engines.
// A fake speechSynthesis models real-engine behaviour: the voice must be an object from the CURRENT getVoices() list, a speak() issued in the
// same tick as cancel() is dropped (Chrome), a voice can fail loudly (onerror) or silently (no start), a stuck-paused engine, late voices.
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-voicefix.ts
import { readFileSync } from 'node:fs';

let failed = 0, n = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { n++; if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok  ', name); };
const src = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type V = { name: string; lang: string; localService: boolean; voiceURI: string; default: boolean };
const mk = (name: string, lang = 'en-US', local = true): V => ({ name, lang, localService: local, voiceURI: name, default: false });
type Beh = 'ok' | 'silent' | 'error' | 'slow' | 'stuck';
const g = globalThis as unknown as Record<string, unknown>;
const mem = new Map<string, string>();
g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
g.window = globalThis;
const eng = {
  voices: [] as V[], behave: {} as Record<string, Beh>, defaultBehave: 'ok' as Beh, dropSameTick: false, paused: false,
  log: [] as { text: string; voice: V | null; lang: string; rate: number; pitch: number; volume: number }[],
  cancels: 0, resumes: 0, cur: null as Utt | null, queue: [] as Utt[], cancelledThisTick: false, handlers: [] as (() => void)[],
  get speaking() { return !!eng.cur; }, get pending() { return eng.queue.length > 0; },
  getVoices() { return eng.voices; },
  addEventListener(t: string, f: () => void) { if (t === 'voiceschanged') eng.handlers.push(f); }, removeEventListener() {},
  resume() { eng.resumes++; eng.paused = false; },
  cancel() {
    eng.cancels++; eng.cancelledThisTick = true; queueMicrotask(() => { eng.cancelledThisTick = false; });
    const c = eng.cur; eng.cur = null; eng.queue.length = 0;
    if (c) setTimeout(() => c.onerror?.({ error: 'canceled' }), 1);
  },
  speak(u: Utt) {
    if (u.text.trim()) eng.log.push({ text: u.text, voice: u.voice, lang: u.lang, rate: u.rate, pitch: u.pitch, volume: u.volume });
    if (eng.dropSameTick && eng.cancelledThisTick) return; // Chrome drops a speak() issued right after cancel()
    if (eng.paused) return; // a paused engine never speaks
    eng.queue.push(u); eng.next();
  },
  next() {
    if (eng.cur || !eng.queue.length) return;
    const u = eng.queue.shift()!; eng.cur = u;
    const b: Beh = u.text.trim() === '' ? 'ok' : (u.voice ? eng.behave[u.voice.name] : eng.defaultBehave) || 'ok';
    const done = (ms: number) => setTimeout(() => { if (eng.cur !== u) return; eng.cur = null; u.onend?.({}); eng.next(); }, ms);
    if (b === 'ok' || b === 'slow') { setTimeout(() => { if (eng.cur === u) u.onstart?.({}); }, 5); done(b === 'ok' ? 25 : 400); }
    else if (b === 'silent') { eng.cur = null; eng.next(); } // accepted, never starts, engine looks idle
    else if (b === 'stuck') { /* speaking forever, no events */ }
    else if (b === 'error') { setTimeout(() => { if (eng.cur === u) { eng.cur = null; u.onerror?.({ error: 'synthesis-failed' }); eng.next(); } }, 5); }
  },
  reset(voices: V[], behave: Record<string, Beh> = {}) { eng.voices = voices; eng.behave = behave; eng.defaultBehave = 'ok'; eng.dropSameTick = false; eng.paused = false; eng.log.length = 0; eng.cancels = 0; eng.resumes = 0; eng.cur = null; eng.queue.length = 0; },
  fire() { eng.handlers.forEach((f) => f()); },
};
class Utt {
  text: string; _v: V | null = null; lang = ''; rate = 1; pitch = 1; volume = 1;
  onstart: ((e: unknown) => void) | null = null; onend: ((e: unknown) => void) | null = null; onerror: ((e: { error: string }) => void) | null = null;
  constructor(t: string) { this.text = t; }
  get voice() { return this._v; }
  set voice(v: V | null) { if (v !== null && !eng.voices.includes(v)) throw new TypeError('Failed to set the voice: not a SpeechSynthesisVoice from getVoices()'); this._v = v; }
}
g.speechSynthesis = eng; g.SpeechSynthesisUtterance = Utt;

const vs = await import('../src/lib/voices.ts');
const vc = await import('../src/lib/voiceCues.ts');
const reset = (voices: V[], behave: Record<string, Beh> = {}, choice: { gender: 'female' | 'male'; name?: string } = { gender: 'female' }) => { vc.cancelVoice(); vs.clearBadVoices(); eng.reset(voices, behave); vs.setVoiceChoice(choice); vs.setSpeechResult({ requested: '', used: '', fellBack: false, error: '' }); };

// ---- realistic voice lists
const MAC_CHROME = [mk('Alex'), mk('Daniel', 'en-GB'), mk('Fred'), mk('Karen', 'en-AU'), mk('Moira', 'en-IE'), mk('Rishi', 'en-IN'), mk('Samantha'), mk('Tessa', 'en-ZA'), mk('Albert'), mk('Zarvox'), mk('Bad News'), mk('Eddy (English (US))'), mk('Flo (English (US))'), mk('Thomas', 'fr-FR'),
  mk('Google US English', 'en-US', false), mk('Google UK English Female', 'en-GB', false), mk('Google UK English Male', 'en-GB', false), mk('Google español', 'es-ES', false)];
const IPHONE = [mk('Aaron'), mk('Arthur', 'en-GB'), mk('Daniel', 'en-GB'), mk('Fred'), mk('Gordon', 'en-AU'), mk('Karen', 'en-AU'), mk('Martha', 'en-GB'), mk('Moira', 'en-IE'), mk('Nicky'), mk('Rishi', 'en-IN'), mk('Samantha'), mk('Tessa', 'en-ZA'), mk('Albert'), mk('Bubbles'), mk('Anna', 'de-DE')];
const ANDROID = [mk('English United States', 'en_US'), mk('en-us-x-sfg#female_1-local', 'en_US'), mk('en-us-x-iom#male_2-local', 'en_US'), mk('en-us-x-tpd-local', 'en_US'), mk('en-gb-x-gbb#male_1-local', 'en_GB'), mk('Google US English', 'en-US', false)];
const names = (l: { voice: V | null }[]) => l.map((x) => x.voice?.name ?? null);

// ================= 1. the voice object + lang really reach the utterance, per device
for (const [dev, list, fExpect, mExpect] of [['Mac Chrome', MAC_CHROME, /^Samantha/, /^(Daniel|Alex|Rishi)/], ['iPhone Safari', IPHONE, /^(Samantha|Nicky|Karen|Martha)/, /^(Aaron|Arthur|Daniel|Gordon|Rishi)/]] as const) {
  reset(list, {}, { gender: 'female' });
  vc.speakNow('Female check'); await sleep(60);
  const f = eng.log[0];
  reset(list, {}, { gender: 'male' });
  vc.speakNow('Male check'); await sleep(60);
  const m = eng.log[0];
  check(dev + ': Female speaks with a female voice object from getVoices()', !!f?.voice && eng.voices.length > 0 && fExpect.test(f.voice.name), f?.voice?.name);
  check(dev + ': Male speaks with a different, male voice object from getVoices()', !!m?.voice && mExpect.test(m.voice.name) && m.voice.name !== f?.voice?.name, m?.voice?.name);
  check(dev + ': utterance.lang equals the chosen voice lang (no en-US override of Daniel / Aaron)', f?.lang === f?.voice?.lang && m?.lang === m?.voice?.lang, [f?.lang, m?.lang]);
  check(dev + ': on-device voices preferred (no remote Google voice picked)', f?.voice?.localService === true && m?.voice?.localService === true);
  check(dev + ': no pitch tweak when the gender exists', f?.pitch === 1 && m?.pitch === 1, [f?.pitch, m?.pitch]);
}
reset(MAC_CHROME, {}, { gender: 'male', name: 'Daniel' });
vc.speakNow('Named'); await sleep(60);
check('Named voice (Daniel) is used with lang en-GB', eng.log[0]?.voice?.name === 'Daniel' && eng.log[0]?.lang === 'en-GB');
reset(MAC_CHROME, {}, { gender: 'female' });
check('Google remote voices stay as fallbacks only (after every on-device voice of that gender)', (() => { const c = vs.candidatesFor(eng.voices, { gender: 'male' }).filter((x) => x.gender === 'male'); const i = c.findIndex((x) => x.voice?.localService === false), last = c.map((x) => x.voice?.localService).lastIndexOf(true); return c.length > 1 && i > last && c[0].voice?.localService === true; })());
check('novelty voices (Fred, Albert, Zarvox, Bad News, Eddy, Flo) are never candidates while real ones exist', !vs.candidatesFor(MAC_CHROME, { gender: 'male' }).some((x) => /Fred|Albert|Zarvox|Bad News|Eddy|Flo/.test(x.voice!.name)));
reset(ANDROID, {}, { gender: 'male' });
vc.speakNow('Android'); await sleep(60);
check('Android: lang en_US is normalised to en-US on the utterance', /^en-[A-Z]{2}$/.test(eng.log[0]?.lang || '') && !/_/.test(eng.log[0]?.lang || ''), eng.log[0]?.lang);
check('Android: Male picks a male voice', vs.genderOf(eng.log[0]!.voice!) === 'male', eng.log[0]?.voice?.name);

// ================= 2. stale objects and late voices
reset(MAC_CHROME, {}, { gender: 'male' });
const fresh = MAC_CHROME.map((v) => ({ ...v })); // Chrome hands out new voice objects after voiceschanged
eng.voices = fresh; eng.fire();
vc.speakNow('Fresh objects'); await sleep(60);
check('voice is looked up in the CURRENT list at speak time (new objects after voiceschanged)', !!eng.log[0]?.voice && fresh.includes(eng.log[0].voice), eng.log[0]?.voice?.name);
reset([], {}, { gender: 'male' });
vc.speakNow('Too early'); await sleep(60);
check('voices not loaded yet: speaks with the browser default (no crash, no stale null cached)', eng.log.length === 1 && eng.log[0].voice === null && eng.log[0].lang === 'en-US');
eng.voices = MAC_CHROME; eng.fire();
vc.speakNow('Loaded'); await sleep(60);
check('after voices load the very next line uses the chosen voice', eng.log[1]?.voice?.name === 'Daniel' || /^(Alex|Rishi)/.test(eng.log[1]?.voice?.name || ''), eng.log[1]?.voice?.name);

// ================= 3. cancel-then-speak and the iOS gesture rule
reset(MAC_CHROME, {}, { gender: 'female' }); eng.dropSameTick = true;
vc.speakNow('One'); await sleep(80);
const c0 = eng.cancels, l0 = eng.log.length;
vc.speakNow('Two (idle)');
check('idle: speak() happens synchronously inside the call (iOS needs it inside the tap) and without cancel()', eng.log.length === l0 + 1 && eng.cancels === c0);
await sleep(80);
reset(MAC_CHROME, { Samantha: 'slow' }, { gender: 'female' }); eng.dropSameTick = true;
vc.speakNow('Long line that keeps going'); await sleep(40);
const l1 = eng.log.length, c1 = eng.cancels;
vc.speakNow('Replacement');
check('busy: cancel() once, and the new speak() waits a beat (not in the same tick)', eng.cancels === c1 + 1 && eng.log.length === l1);
await sleep(150);
check('busy: the replacement is spoken even though the engine drops a same-tick speak() after cancel()', eng.log.length === l1 + 1 && eng.log[l1].text === 'Replacement' && !eng.cur || eng.log.some((x, i) => i >= l1 && x.text === 'Replacement'));
reset(MAC_CHROME, {}, { gender: 'female' });
vc.primeVoice();
const l2 = eng.log.length, c2 = eng.cancels;
vc.speakNow('After the silent unlock');
check('a silent iOS unlock utterance does not make the next speakNow cancel + delay (stays inside the tap)', eng.cancels === c2 && eng.log.length === l2 + 1);
reset(MAC_CHROME, {}, { gender: 'female' }); eng.paused = true;
const r0 = eng.resumes;
vc.speakNow('Paused engine'); await sleep(60);
check('a stuck-paused engine is resumed before speaking', eng.resumes > r0 && eng.log.length === 1);

// ================= 4. watchdog: silent and failing voices
reset(MAC_CHROME, { Daniel: 'silent', Alex: 'ok' }, { gender: 'male' });
const first = vs.currentVoice().voice!.name;
reset(MAC_CHROME, { [first]: 'silent' }, { gender: 'male' });
vc.speakNow('Watchdog'); await sleep(250);
check('silent voice: first attempt uses the best male voice (' + first + ')', eng.log[0]?.voice?.name === first && eng.log.length === 1);
await sleep(1900);
const second = eng.log[1]?.voice?.name;
check('silent voice: after ~1.5 s the next voice of the SAME gender is tried (' + second + ')', !!second && second !== first && vs.genderOf(eng.log[1].voice!) === 'male', names(eng.log));
check('diagnostics say it fell back and name both voices', (() => { const d = vs.diagInfo(); return d.fellBack && d.lastResult.includes('Couldn’t play ' + first) && d.lastResult.includes(second || '?'); })(), vs.diagInfo().lastResult);
check('the failed voice is remembered as bad and skipped next time', vs.badVoiceSet().has(first) && vs.currentVoice().voice!.name !== first);
eng.log.length = 0; vc.speakNow('Next time'); await sleep(80);
check('next line goes straight to the working voice', eng.log.length === 1 && eng.log[0].voice!.name === second, names(eng.log));
vs.clearBadVoices();
check('"Reset voice checks" clears the memory', vs.badVoiceSet().size === 0 && vs.currentVoice().voice!.name === first);
reset(MAC_CHROME, { Daniel: 'error', Alex: 'error' }, { gender: 'male' });
const best = vs.currentVoice().voice!.name;
reset(MAC_CHROME, { [best]: 'error' }, { gender: 'male' });
vc.speakNow('Error path'); await sleep(400);
check('onerror synthesis-failed: retried at once with another male voice', eng.log.length === 2 && eng.log[1].voice!.name !== best && vs.genderOf(eng.log[1].voice!) === 'male', names(eng.log));
check('diagnostics carry the error code', /synthesis-failed/.test(vs.diagInfo().lastResult), vs.diagInfo().lastResult);
reset(MAC_CHROME, Object.fromEntries(MAC_CHROME.map((v) => [v.name, 'error' as Beh])), { gender: 'male' }); eng.defaultBehave = 'error';
let ends = 0;
vc.speakGuidance('Nothing can speak here at all.', { onDone: () => { ends++; } }); await sleep(900);
check('every voice failing ends cleanly: at most 3 voices + the default tried, then it stops, onDone once, error reported', eng.log.length <= 4 && eng.log.length >= 2 && ends === 1 && vs.diagInfo().lastError !== '' && !eng.cur, [eng.log.length, ends, vs.diagInfo().lastResult]);
reset(MAC_CHROME, { Daniel: 'silent' }, { gender: 'male' });
const bestM = vs.currentVoice().voice!.name;
reset(MAC_CHROME, { [bestM]: 'silent' }, { gender: 'male' });
let done = 0; const t0 = Date.now();
vc.speakGuidance('First guided sentence here. Second guided sentence follows.', { onDone: () => { done++; } });
await sleep(4800);
check('guided speech (meditation / lessons) survives a failing voice: both sentences spoken, once, in the fallback voice', done === 1 && eng.log.filter((x) => /guided sentence/.test(x.text)).length >= 3 && new Set(eng.log.slice(1).map((x) => x.voice?.name)).size === 1 && eng.log[eng.log.length - 1].voice!.name !== bestM, [done, names(eng.log), Date.now() - t0]);
reset(MAC_CHROME, { Samantha: 'stuck' }, { gender: 'female' });
vc.speakNow('Stuck engine'); await sleep(250); // start events are known from earlier tests
check('engine "speaking" but never starting is also given up on (hard limit 4 s)', eng.log.length === 1);
await sleep(4400);
check('...and the next female voice is tried', eng.log.length >= 2 && eng.log[1].voice!.name !== 'Samantha', names(eng.log));

// ================= 5. female-only device: honest fallback, audible
reset([mk('Samantha'), mk('Karen', 'en-AU')], {}, { gender: 'male' });
vc.speakNow('No male'); await sleep(60);
check('no male voice: pitch tweak used as a LAST resort only, and the UI says so', eng.log[0].pitch < 1 && /No male voice/.test(vs.fallbackNote(vs.currentVoice(), { gender: 'male' })));
reset(MAC_CHROME, {}, { gender: 'male' });
check('male voice exists: no wrong "no male" note', vs.fallbackNote(vs.currentVoice(), { gender: 'male' }) === '' && vs.currentVoice().pitch === 1);

// ================= 6. persistence through profile sync
const store = src('src/lib/store.tsx'), toggles = src('src/components/VoiceToggles.tsx'), app = src('src/App.tsx');
const merge = (local: object, remote: object) => ({ onboarded: true, ...local, ...remote });
check('gender survives a remote profile merge (whole voiceCues object travels in the profile)', vs.voiceChoiceOf(merge({}, { voiceCues: { gender: 'male', voiceName: 'Daniel' } })).gender === 'male' && vs.voiceChoiceOf(merge({ voiceCues: { gender: 'male' } }, { name: 'x' })).gender === 'male');
check('store: setProfile shallow-merges (keeps voiceCues), remote profile only wins when newer or equal', /const n = \{ \.\.\.cur, \.\.\.p, updatedAt: Date\.now\(\) \}/.test(store) && /updatedAt \|\| 0\) >= \(profileRef\.current\.updatedAt \|\| 0\)\) setProfileState/.test(store));
check('picker and the three switches write voiceCues by spreading the current object (gender is never dropped)', /\{ \.\.\.\(profile\.voiceCues \|\| \{\}\), gender \}/.test(toggles) && /\{ \.\.\.\(profile\.voiceCues \|\| \{\}\), \[which\]: !on \}/.test(toggles));
check('App re-applies the saved choice on every render', /setVoiceChoice\(voiceChoiceOf\(profile\)\)/.test(app));
check('legacy / empty profiles default to female with no name', vs.voiceChoiceOf({}).gender === 'female' && vs.voiceChoiceOf(null).gender === 'female' && !('name' in vs.voiceChoiceOf({ voiceCues: {} })));

// ================= 7. diagnostics text
check('diag line: "Using: Daniel (en-GB, on this device) · 18 voices (13 English)"', vs.diagLine({ total: 18, english: 13, using: vs.describeVoice({ voice: MAC_CHROME[1], pitch: 1, fallback: 'none', label: 'Daniel (UK)', gender: 'male' }) }) === 'Using: Daniel (UK) (en-GB, on this device) · 18 voices (13 English)', vs.diagLine({ total: 18, english: 13, using: vs.describeVoice({ voice: MAC_CHROME[1], pitch: 1, fallback: 'none', label: 'Daniel (UK)', gender: 'male' }) }));
check('diag: remote voices are labelled online; default voice described', /online/.test(vs.describeVoice({ voice: MAC_CHROME[16], pitch: 1, fallback: 'none', label: 'Google UK English Male', gender: 'male' })) && vs.describeVoice({ voice: null, pitch: 1, fallback: 'no-voices', label: 'x', gender: 'unknown' }) === 'browser default voice');
check('UI shows the diagnostics line, last result and a reset link', /-diag'/.test(toggles) && /-result'/.test(toggles) && /-reset'/.test(toggles) && /diagLine\(/.test(toggles));
check('build tag (voicefix build or a later dated build)', /APP_BUILD = '2026\.12\.(10-voicefix|\d\d-[a-z]+)'/.test(src('src/lib/version.ts')));

console.log('\n' + (n - failed) + '/' + n + ' passed');
process.exit(failed ? 1 : 0);
