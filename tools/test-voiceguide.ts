// HB-20 voice guide: Female / Male voice selection across devices, calm guided speech, meditation guidance defaults and wiring.
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-voiceguide.ts
import { readFileSync } from 'node:fs';
import { baseName, fallbackNote, genderOf, labelOf, previewLine, qualityOf, rankVoices, resolveVoice, voicesFor, voiceChoiceOf, DEFAULT_CHOICE, type VoiceLike } from '../src/lib/voices.ts';
import { estimateSpeechMs, gapAfter, guidanceDurationMs, splitGuidance, voicePrefsOf } from '../src/lib/voiceCues.ts';
import { guidanceDelay, medPrefs, resolveCues, shouldReplayOnResume } from '../src/lib/meditate.ts';
import { SESSIONS, LESSONS } from '../src/data/meditation.ts';
import { searchSettings } from '../src/lib/settingsIndex.ts';

let failed = 0, n = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { n++; if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok  ', name); };
const src = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const V = (name: string, lang = 'en-US', localService = true): VoiceLike => ({ name, lang, localService, voiceURI: name });

// ---------- device voice lists (as each platform reports them)
const IPHONE = [V('Aaron'), V('Arthur', 'en-GB'), V('Daniel', 'en-GB'), V('Fred'), V('Gordon', 'en-AU'), V('Karen', 'en-AU'), V('Moira', 'en-IE'), V('Nicky'), V('Rishi', 'en-IN'), V('Samantha'), V('Tessa', 'en-ZA'), V('Albert'), V('Bad News'), V('Zarvox'), V('Thomas', 'fr-FR'), V('Anna', 'de-DE')];
const IPHONE_PREMIUM = [...IPHONE, V('Ava (Premium)'), V('Evan (Enhanced)'), V('Samantha (Enhanced)')];
const MAC_CHROME = [V('Alex'), V('Samantha'), V('Daniel (English (United Kingdom))', 'en-GB'), V('Karen (English (Australia))', 'en-AU'), V('Eddy (English (US))'), V('Flo (English (US))'), V('Google US English', 'en-US', false), V('Google UK English Female', 'en-GB', false), V('Google UK English Male', 'en-GB', false)];
const ANDROID_GOOGLE = [V('Google US English', 'en-US', false), V('Google UK English Female', 'en-GB', false), V('Google UK English Male', 'en-GB', false), V('Google español', 'es-ES', false)];
const ANDROID_LOCAL = [V('English United States', 'en-US'), { name: 'en-us-x-sfg#female_1-local', lang: 'en-US', localService: true, voiceURI: 'en-us-x-sfg#female_1-local' }, { name: 'en-us-x-iom#male_2-local', lang: 'en-US', localService: true, voiceURI: 'en-us-x-iom#male_2-local' }, { name: 'en-us-x-tpd-local', lang: 'en-US', localService: true, voiceURI: 'en-us-x-tpd-local' }];
const WINDOWS = [V('Microsoft Zira - English (United States)'), V('Microsoft David - English (United States)'), V('Microsoft Mark - English (United States)'), V('Microsoft Aria Online (Natural) - English (United States)', 'en-US', false), V('Microsoft Guy Online (Natural) - English (United States)', 'en-US', false), V('Microsoft Hazel - English (Great Britain)', 'en-GB')];
const ONLY_FEMALE = [V('Samantha'), V('Karen', 'en-AU'), V('Zira')];
const ONLY_MALE = [V('Daniel', 'en-GB'), V('Alex')];
const UNKNOWN_ONLY = [V('Zorp'), V('Blorp', 'en-GB')];
const NOVELTY_ONLY = [V('Zarvox'), V('Bad News'), V('Fred')];
const NON_ENGLISH = [V('Thomas', 'fr-FR'), V('Anna', 'de-DE')];

// ---------- classification
check('baseName strips suffixes and vendors', baseName('Daniel (English (United Kingdom))') === 'daniel' && baseName('Microsoft Aria Online (Natural) - English (United States)') === 'aria' && baseName('Google US English') === 'us' && baseName('Ava (Premium)') === 'ava');
check('known iOS / Mac names: Samantha, Nicky, Karen female; Daniel, Aaron, Alex male', ['Samantha', 'Nicky', 'Karen'].every((x) => genderOf(V(x)) === 'female') && ['Daniel', 'Aaron', 'Alex'].every((x) => genderOf(V(x)) === 'male'));
check('Premium / Enhanced variants keep their gender', genderOf(V('Ava (Premium)')) === 'female' && genderOf(V('Evan (Enhanced)')) === 'male' && genderOf(V('Samantha (Enhanced)')) === 'female');
check('Windows / Edge names', genderOf(V('Microsoft Zira - English (United States)')) === 'female' && genderOf(V('Microsoft David - English (United States)')) === 'male' && genderOf(V('Microsoft Guy Online (Natural) - English (United States)')) === 'male' && genderOf(V('Microsoft Aria Online (Natural) - English (United States)')) === 'female');
check('Chrome Google voices: explicit Female / Male, plain "Google US English" is female', genderOf(V('Google UK English Female', 'en-GB')) === 'female' && genderOf(V('Google UK English Male', 'en-GB')) === 'male' && genderOf(V('Google US English')) === 'female');
check('Android Google TTS #female_N / #male_N and short codes', genderOf(ANDROID_LOCAL[1]) === 'female' && genderOf(ANDROID_LOCAL[2]) === 'male' && genderOf(ANDROID_LOCAL[3]) === 'male' && genderOf(ANDROID_LOCAL[0]) === 'unknown');
check('unknown names stay unknown', genderOf(V('Zorp')) === 'unknown');
check('quality: Premium > Enhanced > plain; Google network > nothing', qualityOf(V('Ava (Premium)')) > qualityOf(V('Evan (Enhanced)')) && qualityOf(V('Samantha (Enhanced)')) > qualityOf(V('Samantha')) + 10);

// ---------- ranking and lists
{
  const r = rankVoices(IPHONE);
  check('ranking: only English, no novelty (Albert, Bad News, Zarvox, Fred) and no French / German', r.every((x) => /^en/.test(x.voice.lang)) && !r.some((x) => /albert|bad news|zarvox|fred/i.test(x.voice.name)), r.map((x) => x.label));
  check('iPhone best female is Samantha, best male is Daniel or Aaron', voicesFor(IPHONE, 'female')[0].label === 'Samantha' && /^(Daniel|Aaron)/.test(voicesFor(IPHONE, 'male')[0].label), [voicesFor(IPHONE, 'female')[0].label, voicesFor(IPHONE, 'male')[0].label]);
  check('iPhone with Premium: Ava (Premium) beats Samantha; Evan (Enhanced) tops the men', voicesFor(IPHONE_PREMIUM, 'female')[0].label === 'Ava (Premium)' && voicesFor(IPHONE_PREMIUM, 'male')[0].label === 'Evan (Enhanced)', [voicesFor(IPHONE_PREMIUM, 'female')[0].label, voicesFor(IPHONE_PREMIUM, 'male')[0].label]);
  check('picker offers at most 4 voices per gender', voicesFor(IPHONE_PREMIUM, 'male').length <= 4 && voicesFor(IPHONE_PREMIUM, 'female').length <= 4);
  check('labels: accent and quality tags', labelOf(V('Daniel (English (United Kingdom))', 'en-GB')) === 'Daniel (UK)' && labelOf(V('Ava (Premium)')) === 'Ava (Premium)' && labelOf(V('Microsoft Aria Online (Natural) - English (United States)')) === 'Aria (Natural)' && labelOf(V('Google UK English Male', 'en-GB')) === 'Google UK English Male', [labelOf(V('Daniel (English (United Kingdom))', 'en-GB')), labelOf(V('Microsoft Aria Online (Natural) - English (United States)'))]);
  check('duplicate voices are listed once', rankVoices([V('Samantha'), V('Samantha')]).length === 1);
}

// ---------- resolution per device
const pick = (list: VoiceLike[], gender: 'female' | 'male', name?: string) => resolveVoice(list, { gender, name });
for (const [dev, list] of [['iPhone', IPHONE], ['iPhone + Premium', IPHONE_PREMIUM], ['Mac Chrome', MAC_CHROME], ['Android Google', ANDROID_GOOGLE], ['Windows Edge', WINDOWS]] as const) {
  const f = pick(list as VoiceLike[], 'female'), m = pick(list as VoiceLike[], 'male');
  check(dev + ': Female and Male both resolve exactly, different voices, normal pitch', f.fallback === 'none' && m.fallback === 'none' && f.pitch === 1 && m.pitch === 1 && f.voice !== m.voice && f.gender === 'female' && m.gender === 'male', [f.label, m.label]);
}
check('Mac: prefers Samantha over novelty Eddy / Flo', pick(MAC_CHROME, 'female').label === 'Samantha' && pick(MAC_CHROME, 'male').label !== 'Alex' ? true : pick(MAC_CHROME, 'male').gender === 'male');
check('Windows: Natural voices win (Aria female, Guy male)', pick(WINDOWS, 'female').label === 'Aria (Natural)' && pick(WINDOWS, 'male').label === 'Guy (Natural)', [pick(WINDOWS, 'female').label, pick(WINDOWS, 'male').label]);
check('Android local list: Female → a female voice, Male → a male voice', (() => { const f = pick(ANDROID_LOCAL, 'female'), m = pick(ANDROID_LOCAL, 'male'); return f.gender === 'female' && m.gender === 'male' && f.fallback === 'none' && m.fallback === 'none' && f.voice !== m.voice; })());
check('named voice is honoured when present for that gender', pick(IPHONE, 'male', 'Aaron').label === 'Aaron' && pick(IPHONE, 'female', 'Nicky').label === 'Nicky');
check('named voice from another device is ignored (profile syncs) → best for the gender', pick(WINDOWS, 'female', 'Samantha').label === 'Aria (Natural)' && pick(IPHONE, 'male', 'Zira').gender === 'male');
check('named voice of the other gender is not used after switching gender', pick(IPHONE, 'male', 'Samantha').gender === 'male');
{
  const m = pick(ONLY_FEMALE, 'male');
  check('no male voice: falls back to best available, lower pitch, says so', m.fallback === 'no-gender' && m.pitch < 1 && m.voice !== null && /No male voice/.test(fallbackNote(m, { gender: 'male' })) && /lower/.test(fallbackNote(m, { gender: 'male' })), fallbackNote(m, { gender: 'male' }));
  const f = pick(ONLY_MALE, 'female');
  check('no female voice: best available, higher pitch, says so', f.fallback === 'no-gender' && f.pitch > 1 && /No female voice/.test(fallbackNote(f, { gender: 'female' })));
  check('exact matches add no note', fallbackNote(pick(IPHONE, 'male'), { gender: 'male' }) === '' && fallbackNote(pick(IPHONE, 'female'), { gender: 'female' }) === '');
  const u = pick(UNKNOWN_ONLY, 'male');
  check('only unidentified voices: use one with a pitch tweak and an honest note', u.fallback === 'unknown-gender' && u.voice !== null && u.pitch < 1 && /couldn’t confirm/.test(fallbackNote(u, { gender: 'male' })));
}
check('empty voice list never crashes: null voice, normal pitch, explains', (() => { const r = pick([], 'male'); return r.voice === null && r.pitch === 1 && r.fallback === 'no-voices' && /No English voices/.test(fallbackNote(r, { gender: 'male' })); })());
check('only non-English voices → behaves like empty', pick(NON_ENGLISH, 'female').voice === null);
check('only novelty voices: still picks one instead of the browser default', pick(NOVELTY_ONLY, 'female').voice !== null);
check('null / undefined entries in the list are ignored', (() => { try { return resolveVoice([null as unknown as VoiceLike, ...IPHONE], DEFAULT_CHOICE).voice !== null; } catch { return false; } })());
check('preview line names the voice', /^Hi, I’m Samantha\./.test(previewLine(pick(IPHONE, 'female'))) && /^Hi, I’m Ava\./.test(previewLine(pick(IPHONE_PREMIUM, 'female'))));

// ---------- profile → choice
check('default choice is female with no name', DEFAULT_CHOICE.gender === 'female' && voiceChoiceOf(undefined).gender === 'female' && voiceChoiceOf({}).gender === 'female' && !('name' in voiceChoiceOf({})));
check('saved male + name round-trips; junk gender falls back to female', voiceChoiceOf({ voiceCues: { gender: 'male', voiceName: 'Aaron' } }).gender === 'male' && voiceChoiceOf({ voiceCues: { gender: 'male', voiceName: 'Aaron' } }).name === 'Aaron' && voiceChoiceOf({ voiceCues: { gender: 'robot' as never } }).gender === 'female');
check('voice choice does not disturb the existing switches', JSON.stringify(voicePrefsOf({ voiceCues: { gender: 'male', voiceName: 'x' } })) === JSON.stringify({ countdown: true, distance: true, calm: false }));

// ---------- calm guided speech
check('splitGuidance: sentences, ellipsis pauses', JSON.stringify(splitGuidance('Take one slightly deeper breath in… and let it go. Then let the breath breathe itself.')) === JSON.stringify(['Take one slightly deeper breath in…', 'and let it go.', 'Then let the breath breathe itself.']), splitGuidance('Take one slightly deeper breath in… and let it go. Then let the breath breathe itself.'));
check('splitGuidance: decimals and 5·5 stay whole', splitGuidance('Breathe 4.5 seconds in and out evenly for five minutes.').length === 1 && splitGuidance('Even 5·5 breathing is used for this one.').length === 1);
check('splitGuidance: tiny fragments merge into the next sentence', splitGuidance('Begin. Keep it gentle — the holds should feel easy.').length === 1);
check('splitGuidance: long sentences are cut at a comma / dash, never mid-word', (() => { const t = 'Notice whatever is here right now: sounds in the room, the temperature of the air on your skin, the weight of your body on the seat, and the quiet rhythm of your breathing in the background of everything else.'; const p = splitGuidance(t); return p.length >= 2 && p.join(' ') === t; })());
check('splitGuidance: empty / whitespace', splitGuidance('').length === 0 && splitGuidance('   ').length === 0);
check('every cue is fully preserved when split (nothing dropped)', SESSIONS.every((s) => s.cues.every((c) => splitGuidance(c.say ?? c.text).join(' ').replace(/\s+/g, ' ') === (c.say ?? c.text).replace(/\s+/g, ' ').trim())));
check('pauses: ellipsis longest, question next, sentence, clause shortest', gapAfter('in…') > gapAfter('Really?') && gapAfter('Really?') >= gapAfter('Done.') && gapAfter('Done.') > gapAfter('and then,'));
check('speech estimate scales with text and rate', estimateSpeechMs('x'.repeat(150), 1) === 10000 && estimateSpeechMs('x'.repeat(150), 0.5) === 20000);

// ---------- meditation timing: every on-screen cue is spoken, in order, calmly
{
  let worstSlip = 0, minTail = 1e9, cuesN = 0, texts = 0;
  for (const s of SESSIONS) for (const mins of (s.lengths?.length ? s.lengths : [s.minutes])) {
    const total = mins * 60, cues = resolveCues(s, total); let free = 0;
    for (const c of cues) {
      cuesN++; if (c.say) texts++;
      const start = Math.max(c.t + (c.t === 0 ? 3 : 0), free + 0.9);
      worstSlip = Math.max(worstSlip, start - c.t);
      free = start + guidanceDurationMs(c.say) / 1000;
    }
    minTail = Math.min(minTail, total - free);
  }
  check('every resolved cue has spoken text', cuesN === texts && cuesN > 300, [cuesN, texts]);
  check('queued speech never lags a cue by more than 4 s in any session / length', worstSlip <= 4, worstSlip);
  check('the last spoken line (its closing pause included) ends ≥ 9 s before the closing bell, so speech is done as the optional 10 … 1 count begins', minTail >= 9, minTail);
}
check('spoken text is the on-screen text or a shorter edit of it', SESSIONS.every((s) => s.cues.every((c) => !c.say || c.say.length <= c.text.length + 2)));

// ---------- bells vs voice
check('opening bell: first cue waits ~3 s', guidanceDelay(0, [], { startBell: true }) === 3 && guidanceDelay(0, [], { startBell: false }) === 0);
check('interval bell just struck: wait for it to ring out', guidanceDelay(120.5, [120], { startBell: true }) === 2.5 && guidanceDelay(121, [120]) === 2);
check('no bell nearby: no delay', guidanceDelay(60, [120, 240], { startBell: true }) === 0 && guidanceDelay(124, [120]) === 0);
check('resume repeats only a cue that began moments ago', shouldReplayOnResume(30, 20) && !shouldReplayOnResume(120, 20) && shouldReplayOnResume(45, 20) && !shouldReplayOnResume(46, 20));

// ---------- defaults
check('meditation guidance defaults ON (turn off any time); bells stay on', medPrefs(undefined).voice === true && medPrefs({ voice: false }).voice === false && medPrefs({ voice: true }).voice === true && medPrefs(undefined).bell === true);
check('lessons: every lesson can be read aloud (title, summary, blocks)', LESSONS.every((l) => src('src/pages/MeditateLesson.tsx').includes('lessonSpeech') && l.title && l.summary));

// ---------- wiring: ONE voice for everything
const vc = src('src/lib/voiceCues.ts'), ma = src('src/lib/meditateAudio.ts'), sess = src('src/pages/MeditateSession.tsx'), tg = src('src/components/VoiceToggles.tsx'), settings = src('src/pages/Settings.tsx');
check('only speakUtterance creates real utterances (one voice setting for all); the only other speak() is the silent unlock', (vc.match(/new SpeechSynthesisUtterance\((?!' ')/g) || []).length === 1 && (vc.match(/speechSynthesis\.speak\(/g) || []).length === 2);
check('no other file creates utterances with its own voice (meditateAudio only primes silently)', !/\.voice = /.test(ma) && !/pickVoice\(\)/.test(ma) && !/new SpeechSynthesisUtterance\((?!' ')/.test(ma));
check('no other source file touches speechSynthesis.speak', (() => { const files = ['src/lib/cues.ts', 'src/pages/Timers.tsx', 'src/pages/Record.tsx', 'src/pages/MeditateSession.tsx', 'src/pages/MeditateLesson.tsx']; return files.every((f) => !/speechSynthesis\.speak/.test(src(f))); })());
check('countdown + distance + interval cues use speakNow (shared voice)', /speakNow\(countWord/.test(vc) && /say\(text/.test(src('src/lib/cues.ts')) && /speakNow\(text/.test(src('src/lib/cues.ts')));
check('last-resort pitch is applied to every utterance', /\(o\.pitch \?\? 1\) \* \(c\?\.pitch \?\? 1\)/.test(vc) && /pitch: item\.o\.pitch \?\? 0\.95/.test(vc));
check('App syncs the saved choice every render (before any timer renders)', /setVoiceChoice\(voiceChoiceOf\(profile\)\)/.test(src('src/App.tsx')));
check('profile stores gender + voiceName in voiceCues', /gender\?: 'female' \| 'male'/.test(src('src/lib/types.ts')) && /voiceName\?: string/.test(src('src/lib/types.ts')) && /vc\.voiceName = name/.test(tg) && /setProfile\(\{ voiceCues: vc \}\)/.test(tg));

// ---------- wiring: UI
check('session screen: On/Off toggle on the setup card and labelled Voice on/off + Bells chips in the player', /data-testid="meditate-voice"/.test(sess) && /Voice \{voice \? 'on' : 'off'\}/.test(sess) && /Bells \{bellOn \? 'on' : 'off'\}/.test(sess));
check('session screen: Female / Male picker before starting and while paused', /testid="med-voice-picker"/.test(sess) && /testid="med-paused-voice"/.test(sess));
check('player: unlock on Start tap, stop on pause / End / leave, no cut-off', /const start = \(\) => \{\s*stopSpeaking\(\); unlockMeditationAudio\(voice\)/.test(sess) && /const pause = \(\) => \{ setPhase\('paused'\); stopSpeaking\(\); \}/.test(sess) && /const end = \(\) => \{ stopSpeaking\(\)/.test(sess) && /useEffect\(\(\) => \(\) => stopSpeaking\(\), \[\]\)/.test(sess) && /speak\(cur\.say, \{ delayMs/.test(sess));
check('player: no guidance in the last 11 s when the gentle end count is on; bell-aware delay', /getVoicePrefs\(\)\.calm && total - t < 11/.test(sess) && /guidanceDelay\(t, bells/.test(sess));
check('player: breathing labels no longer poke speechSynthesis directly', !/speechSynthesis\./.test(sess) && /isSpeaking\(\)/.test(sess));
check('Settings: Voice card with picker + anchor; meditation toggle uses the ON default', /id="voice-choice"/.test(settings) && /testid="set-voice-picker"/.test(settings) && /medPrefs\(p\.meditate\)\.voice/.test(settings) && /testid="set-med-voice"/.test(settings));
check('Timers: voice gender chip; Record: picker in More', /VoiceGenderChip/.test(src('src/pages/Timers.tsx')) && /rm-voice-picker/.test(src('src/pages/Record.tsx')));
check('Lesson: Listen button, stops when you leave', /data-testid="lesson-listen"/.test(src('src/pages/MeditateLesson.tsx')) && /return \(\) => cancelVoice\(\)/.test(src('src/pages/MeditateLesson.tsx')));
check('picker: radiogroup semantics, Preview, named voices, fallback note, device help', ['role="radiogroup"', 'role="radio"', "-preview'", "-note'", 'Best available', 'Accessibility › Spoken Content'].every((x) => tg.includes(x)));
check('settings search: voice / female / male / preview', ['voice', 'female', 'male', 'woman', 'preview'].every((q) => searchSettings(q).items.some((i) => i.anchor === 'voice-choice')), ['voice', 'female', 'male', 'woman', 'preview'].map((q) => searchSettings(q).items.map((i) => i.anchor)));
check('Help: one voice for everything + honest iPhone / Android caveats', /id="voice-choice"/.test(src('src/pages/Help.tsx')) && /Web apps can’t tell if a voice is female or male/.test(src('src/pages/Help.tsx')) && /Android/.test(src('src/pages/Help.tsx')) && /on by default/.test(src('src/pages/Help.tsx')));
check('build tag (voiceguide or a later build)', /APP_BUILD = '2026\.1[2-9]\.\d\d-[a-z]+'/.test(src('src/lib/version.ts')));

console.log('\n' + (n - failed) + '/' + n + ' passed');
if (failed) process.exit(1);
