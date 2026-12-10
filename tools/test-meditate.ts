// Train › Meditation: content, timing maths, pacer, logging/stats, safety wording and wiring.
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-meditate.ts
import { readFileSync } from 'node:fs';
import { SESSIONS, START_PATH, LESSONS, MED_SOURCE_IDS, sessionById, lessonById, sessionsByLevel } from '../src/data/meditation.ts';
import { SOURCES } from '../src/data/sources.ts';
import { resolveCues, cueIndexAt, bellTimes, pacerAt, safePacer, orbScale, medStats, pathProgress, minutesFor, streakOf, bestStreakOf, addDaysKey, isMedLog, medPrefs, CLAIM_WORDS, PACERS, MED_LEVELS, type MedLog } from '../src/lib/meditate.ts';
import { mindStats, programProgress, type MindSession } from '../src/lib/mind.ts';
import { searchSettings, ITEMS } from '../src/lib/settingsIndex.ts';

let failed = 0, n = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { n++; if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok', name); };
const read = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

// ---------- content
check('3 levels', MED_LEVELS.map((l) => l.v).join() === 'beginner,intermediate,expert');
for (const l of MED_LEVELS) check(l.label + ': 5–7 sessions', sessionsByLevel(l.v).length >= 5 && sessionsByLevel(l.v).length <= 7, sessionsByLevel(l.v).length);
check('session ids unique', new Set(SESSIONS.map((s) => s.id)).size === SESSIONS.length);
const lens = (s: (typeof SESSIONS)[number]): number[] => (s.lengths?.length ? s.lengths : [s.minutes]);
check('beginner 3–10 min', sessionsByLevel('beginner').every((s) => lens(s).every((m) => m >= 3 && m <= 10) && lens(s).includes(s.minutes)));
check('intermediate 6–20 min (pre-race allows a 6-min version)', sessionsByLevel('intermediate').every((s) => lens(s).every((m) => m >= 6 && m <= 20) && lens(s).includes(s.minutes)));
check('expert 15–45 min, at least one 45-min option', sessionsByLevel('expert').every((s) => lens(s).every((m) => m >= 15 && m <= 45)) && sessionsByLevel('expert').some((s) => lens(s).includes(45)));
check('every session: summary, bestFor, ≥2 cues, sources', SESSIONS.every((s) => s.summary.length > 40 && s.bestFor.length > 5 && s.cues.length >= 2 && s.src.length > 0));
check('styles covered: breath, body scan, noting, open, metta, mantra, imagery, walking, paced, deep rest, silent',
  ['Breath focus', 'Body scan', 'Noting / labeling', 'Open monitoring', 'Metta', 'Mantra', 'Walking', 'Paced breathing', 'Yoga nidra–inspired', 'Timer with bells', 'Extended imagery'].every((t) => SESSIONS.some((s) => s.technique === t)));
check('Start here: 7 days, real sessions + lessons, lengths offered by the session', START_PATH.length === 7 && START_PATH.every((d, i) => d.day === i + 1 && !!sessionById(d.session) && !!lessonById(d.lesson) && lens(sessionById(d.session)!).includes(d.minutes)));
check('Start here grows 3 → 8 min', START_PATH[0].minutes === 3 && START_PATH[6].minutes === 8);
const wantLessons = ['what-is', 'athletes', 'posture', 'breathing', 'wandering', 'how-long', 'habit', 'obstacles', 'myths', 'styles', 'safety'];
check('11 Learn lessons incl. safety', wantLessons.every((id) => !!lessonById(id)) && LESSONS.length === 11);
check('lessons link to real sessions', LESSONS.every((l) => !l.tryIt || !!sessionById(l.tryIt)));
const ids = new Set(SOURCES.map((s) => s.id));
check('source ids unique (all sources)', ids.size === SOURCES.length);
check('every meditation source id exists', MED_SOURCE_IDS.every((id) => ids.has(id)), MED_SOURCE_IDS.filter((id) => !ids.has(id)));
const medSrc = SOURCES.filter((s) => s.id.startsWith('med-'));
check('≥ 20 med-* sources with https URL + use note', medSrc.length >= 20 && medSrc.every((s) => /^https:\/\//.test(s.url) && s.used.length > 20), medSrc.length);
check('every med-* source is cited somewhere', medSrc.every((s) => MED_SOURCE_IDS.includes(s.id)), medSrc.filter((s) => !MED_SOURCE_IDS.includes(s.id)).map((s) => s.id));

// ---------- wording
const allText = JSON.stringify([SESSIONS, LESSONS, START_PATH]);
check('no treat/cure/diagnose/guarantee claims', !CLAIM_WORDS.test(allText), allText.match(CLAIM_WORDS)?.[0]);
check('Learn safety lesson: stop/eyes open, professional care, 988, breath cautions',
  (() => { const s = JSON.stringify(lessonById('safety')); return /stopping/.test(s) && /988/.test(s) && /water/.test(s) && /pregnant/.test(s) && /health professional/.test(s); })());
check('trauma-sensitive openings: eyes-open option offered early', SESSIONS.filter((s) => s.level !== 'expert').every((s) => s.cues.slice(0, 3).some((c) => /eyes|safe/i.test(c.text)) || s.posture === 'walk' || !!s.pacer));
check('walking session says keep eyes open and avoid traffic', /traffic/.test(JSON.stringify(sessionById('walking'))) && /eyes open/i.test(sessionById('walking')!.note || ''));
check('pre-race ends on long exhales, no holds', (sessionById('pre-race')!.pacer || []).every((w) => !PACERS[w.pacer].holds));
check('no stats without a source: the 47% / 66-day / 8% / 13-min numbers cite their studies',
  lessonById('wandering')!.src.includes('med-killingsworth') && lessonById('habit')!.src.includes('med-lally') && lessonById('safety')!.src.includes('mind-farias') && lessonById('how-long')!.src.includes('med-basso'));

// ---------- timing
for (const s of SESSIONS) for (const m of lens(s)) {
  const total = m * 60, c = resolveCues(s, total);
  const ok = c.length >= 2 && c.every((x, i) => x.t >= 0 && x.t <= total - 3 && (i === 0 || x.t - c[i - 1].t >= 8)) && c.length === s.cues.length + (s.repeat ? c.length - s.cues.length : 0) && c.filter((x) => s.cues.some((q) => q.text === x.text)).length === s.cues.length;
  if (!ok) check('cues valid ' + s.id + ' @' + m, false, c.map((x) => x.t));
}
check('cue timelines valid for every session × length (sorted, inside, ≥8 s apart, no written cue dropped)', true);
check('first cue at 0 s for every session', SESSIONS.every((s) => resolveCues(s, s.minutes * 60)[0].t === 0));
check('closing cue lands in the last 2 minutes', SESSIONS.every((s) => { const c = resolveCues(s, s.minutes * 60); return c[c.length - 1].t >= s.minutes * 60 - 120; }));
const fb = resolveCues(sessionById('first-breath')!, 180);
check('cueIndexAt', cueIndexAt(fb, -1) === -1 && cueIndexAt(fb, 0) === 0 && cueIndexAt(fb, 179) === fb.length - 1 && cueIndexAt(fb, fb[2].t) === 2);
check('repeats fill long sessions (noting 15 min)', resolveCues(sessionById('noting')!, 900).filter((c) => /Rising|Lost in thought/.test(c.text)).length >= 2);
check('bells: every 5 min in 20 → 5,10,15 min; none in last minute', bellTimes(1200, 5).join() === '300,600,900' && bellTimes(600, 0).length === 0 && bellTimes(330, 5).length === 0 && bellTimes(400, 5).join() === '300');

// ---------- pacer
const box = sessionById('box-reset')!;
const p0 = pacerAt(box, 240, 20, true), p1 = pacerAt(box, 240, 25, true), p2 = pacerAt(box, 240, 29, true);
check('box pacer: in at window start, hold at 4–8 s, out at 8–12 s', p0?.phase.kind === 'in' && p1?.phase.kind === 'hold' && p2?.phase.kind === 'out');
check('no pacer before/after window', pacerAt(box, 240, 5, true) === null && pacerAt(box, 240, 235, true) === null);
check('holds swapped for even 5·5 when not advised', safePacer('box', false) === 'even' && pacerAt(box, 240, 22, false)?.pacer === 'even' && pacerAt(box, 240, 22, false)?.phase.kind === 'in' && pacerAt(box, 240, 27, false)?.phase.kind === 'out' && PACERS.even.phases.every((p) => p.kind !== 'hold') && safePacer('sigh', false) === 'sigh');
check('orb grows on in, shrinks on out, idle breathes', (() => { const a = pacerAt(box, 240, 20.2, true)!, b = pacerAt(box, 240, 23.8, true)!, c = pacerAt(box, 240, 31.8, true)!; return orbScale(a) < orbScale(b) && orbScale(c) < orbScale(b) && orbScale(null, 0) !== orbScale(null, 2.5); })());
check('sigh = in, sip, long out (exhale longest)', (() => { const ph = PACERS.sigh.phases; return ph.map((x) => x.kind).join() === 'in,top,out' && ph[2].sec > ph[0].sec + ph[1].sec; })());

// ---------- logging + stats
const T = '2026-12-10';
const L = (date: string, minutes: number, extra: Partial<MedLog> = {}): MedLog => ({ id: date + minutes + (extra.ref || ''), updatedAt: 1, date, kind: 'meditate', ref: 'first-breath', minutes, level: 'beginner', ...extra });
const logs: unknown[] = [L(T, 5), L(addDaysKey(T, -1), 10, { level: 'intermediate' }), L(addDaysKey(T, -2), 3), L(addDaysKey(T, -5), 20, { level: 'expert' }),
  { id: 'old', updatedAt: 1, date: T, kind: 'breathe', ref: 'sigh', minutes: 5 }, { ...L(T, 99), id: 'del', deleted: true }];
const st = medStats(logs, T);
check('stats: only live meditate logs', st.total === 4 && st.minutes === 38);
check('stats: week, streak 3, best 3, longest 20', st.weekMinutes === 38 && st.streak === 3 && st.best === 3 && st.longest === 20, st);
check('stats: by level', st.byLevel.beginner === 2 && st.byLevel.intermediate === 1 && st.byLevel.expert === 1);
check('stats: last7 has 7 days ending today', st.last7.length === 7 && st.last7[6].day === T && st.last7[6].minutes === 5);
check('streak counts from yesterday if today not done', streakOf([addDaysKey(T, -1), addDaysKey(T, -2)], T) === 2 && streakOf([addDaysKey(T, -3)], T) === 0 && bestStreakOf(['2026-01-01', '2026-01-02', '2026-01-04']) === 2);
check('older logs without level/secs still count', medStats([{ id: 'x', updatedAt: 1, date: T, kind: 'meditate', ref: 'anchor-10', minutes: 10 }], T).minutes === 10);
check('minutesFor: <60 s logs nothing, rounds, ≥1', minutesFor(59) === 0 && minutesFor(60) === 1 && minutesFor(89) === 1 && minutesFor(91) === 2 && minutesFor(1800) === 30);
check('isMedLog ignores other kinds + deleted', !isMedLog({ kind: 'breathe' }) && !isMedLog({ kind: 'meditate', deleted: true }) && isMedLog({ kind: 'meditate' }));
const pp = pathProgress([L(T, 3, { path: 'start:1' }), L(T, 3, { path: 'start:2' }), L(T, 3, { path: 'start:9' }), L(T, 3)], 7);
check('path progress: days 1–2 done, next 3, bogus day ignored', pp.done.size === 2 && pp.next === 3 && pp.pct === 29);
check('Mind stats still work with meditate rows (counted as mind minutes)', mindStats([], [L(T, 5) as unknown as MindSession], [], T).minutes7 === 5);
check('Mind program progress ignores meditate rows', programProgress([L(T, 3, { path: 'start:1' }) as unknown as MindSession], 'focus', 5).done.size === 0);
check('prefs defaults: voice ON (HB-20: read aloud so eyes can be closed), bell on, 5-min habit', (() => { const p = medPrefs(undefined); return p.voice === true && p.bell === true && p.habitMin === 5; })());

// ---------- wiring
const app = read('src/App.tsx'), train = read('src/pages/Train.tsx'), post = read('tools/postbuild.mjs'), mind = read('src/lib/mind.ts'), types = read('src/lib/types.ts'), player = read('src/pages/MeditateSession.tsx'), audio = read('src/lib/meditateAudio.ts'), css = read('src/meditate.css');
check('routes: /train/meditate, /:id, /learn/:id', ['path="/train/meditate"', 'path="/train/meditate/:id"', 'path="/train/meditate/learn/:id"'].every((r) => app.includes(r)) && post.includes("'train/meditate'"));
check('Train: Meditate tab, entry card, history card', /v: 'meditate', label: 'Meditate'/.test(train) && train.includes('<MeditateCard />') && train.includes('<MeditateHistory />') && train.includes('<MeditateHub />'));
check('SessionKind includes meditate; old shape kept', /SessionKind = 'breathe' \| 'program' \| 'routine' \| 'meditate'/.test(mind) && /minutes: number; sample\?: boolean; secs\?: number/.test(mind));
check('profile.meditate prefs synced with the profile', /meditate\?: import\('\.\/meditate'\)\.MeditatePrefs/.test(types));
check('player logs to mindsessions with kind meditate', /upsert<MindSession>\('mindsessions', \{[^}]*kind: 'meditate'/.test(player));
check('player: wake lock, reduced motion, aria-live cue, pause/resume/end', /acquireWakeLock/.test(player) && /prefers-reduced-motion: reduce/.test(player) && /aria-live="polite"/.test(player) && /meditate-pause/.test(player) && /meditate-resume/.test(player) && /meditate-end/.test(player));
check('iOS: audio + first utterance unlocked inside the Start tap', /const start = \(\) => \{\s*stopSpeaking\(\); unlockMeditationAudio\(voice\)/.test(player) && /first cue starts right inside the tap/.test(player));
check('bell is synthesized (no audio files)', /createOscillator/.test(audio) && !/\.mp3|\.wav|\.ogg|new Audio\(/.test(audio));
check('speech cancels before speaking (no pile-up)', /speakGuidance\(text, \{ queue: true/.test(audio) && /afterCancel\(\(\) => runGuide/.test(read('src/lib/voiceCues.ts')));
check('player CSS: safe areas + reduced motion', /var\(--sat\)/.test(css) && /var\(--sab\)/.test(css) && /prefers-reduced-motion: reduce/.test(css));
check('settings search finds meditation', searchSettings('meditation').items.some((r) => /Meditation/.test(r.label)) && ITEMS.some((i) => i.anchor === 'meditation') && read('src/pages/Settings.tsx').includes('id="meditation"'));
check('Help has a meditation section', read('src/pages/Help.tsx').includes('id="meditation"'));
check('crisis strip on hub, session and lesson', ['src/components/MeditateHub.tsx', 'src/pages/MeditateSession.tsx', 'src/pages/MeditateLesson.tsx'].every((f) => read(f).includes('<CrisisCard compact />')));
check('build stamp (2026.12.10-meditate or a later build)', /APP_BUILD = '2026\.1[2-9]\.\d\d-[a-z]+'/.test(read('src/lib/version.ts')));

console.log(failed ? '\n' + failed + ' FAILED of ' + n : '\nALL PASSED (' + n + ')');
process.exit(failed ? 1 : 0);
