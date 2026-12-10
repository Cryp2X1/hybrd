// /train/meditate/:id — session details, then a calm full-screen guided player (timed cues, breathing orb, bells, optional voice).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useStore, uid } from '../lib/store';
import { todayKey } from '../lib/calc';
import { acquireWakeLock } from '../lib/cues';
import { defaultMindQuiz, toolStatus, type MindSession } from '../lib/mind';
import { sessionById, START_PATH, lessonById } from '../data/meditation';
import { BREATH_CAUTION, MED_SAFETY_SHORT, PACERS, bellTimes, cueIndexAt, guidanceDelay, isMedLog, levelLabel, medPrefs, medStats, minutesFor, mmss, orbScale, pacerAt, resolveCues, shouldReplayOnResume, type MedSession } from '../lib/meditate';
import { bell, speak, speechOk, stopSpeaking, unlockMeditationAudio, vibrateSoft } from '../lib/meditateAudio';
import { getVoicePrefs, isSpeaking, primeVoice, useVoiceCountdown } from '../lib/voiceCues';
import { VoicePicker } from '../components/VoiceToggles';
import { Page, Card, Banner, Pill } from '../components/ui';
import { Icon } from '../components/Icon';
import { SrcPills } from '../components/SrcPills';
import { CrisisCard } from '../components/MindBits';
import { useToast } from '../lib/toast';
import '../meditate.css';

const BACK = '/train?tab=meditate';
function useReducedMotion() {
  const [r, setR] = useState(() => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => { if (!window.matchMedia) return; const m = window.matchMedia('(prefers-reduced-motion: reduce)'); const on = () => setR(m.matches); m.addEventListener?.('change', on); return () => m.removeEventListener?.('change', on); }, []);
  return r;
}
/** Elapsed seconds with pause/resume. rAF when the orb is animating, otherwise 4 ticks a second. */
function useClock(running: boolean, smooth: boolean) {
  const [t, setT] = useState(0);
  const base = useRef(0), startAt = useRef<number | null>(null);
  useEffect(() => {
    if (!running) { if (startAt.current !== null) { base.current += (performance.now() - startAt.current) / 1000; startAt.current = null; setT(base.current); } return; }
    startAt.current = performance.now();
    let raf = 0, iv = 0;
    const tick = () => setT(base.current + (performance.now() - (startAt.current ?? performance.now())) / 1000);
    if (smooth) { const loop = () => { tick(); raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop); }
    iv = window.setInterval(tick, 250); // also keeps time moving when rAF is throttled
    return () => { cancelAnimationFrame(raf); clearInterval(iv); };
  }, [running, smooth]);
  const reset = () => { base.current = 0; startAt.current = running ? performance.now() : null; setT(0); };
  return { t, reset };
}

export default function MeditateSession() {
  const { id = '' } = useParams();
  const [sp] = useSearchParams();
  const s = sessionById(id);
  if (!s) return <Page title="Meditation" back={BACK}><Card><p>Session not found.</p><Link className="link" to={BACK}>All sessions →</Link></Card></Page>;
  return <Session key={id + '?' + sp.toString()} s={s} />;
}

function Session({ s }: { s: MedSession }) {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const { data, profile, setProfile, upsert } = useStore();
  const day = +(sp.get('day') || 0);
  const pathDay = day ? START_PATH.find((d) => d.day === day && d.session === s.id) : undefined;
  const lengths = s.lengths?.length ? s.lengths : [s.minutes];
  const [minutes, setMinutes] = useState(() => { const q = +(sp.get('min') || 0); return pathDay ? pathDay.minutes : lengths.includes(q) ? q : s.minutes; });
  const pr = medPrefs(profile.meditate);
  const [voice, setVoice] = useState(pr.voice && speechOk());
  const [bellOn, setBellOn] = useState(pr.bell);
  const [every, setEvery] = useState<number>(pr.bellEvery ?? s.bellEvery ?? 0);
  const savePref = (p: Partial<typeof pr>) => setProfile({ meditate: { ...(profile.meditate || {}), ...p } });
  const q = profile.mind?.quiz || defaultMindQuiz(profile);
  const holdsOk = toolStatus('box', q).status === 'ok';
  const usesHolds = !!s.pacer?.some((w) => PACERS[w.pacer].holds);
  const total = minutes * 60;
  const cues = useMemo(() => resolveCues(s, total), [s, total]);
  const bells = useMemo(() => (bellOn ? bellTimes(total, every) : []), [bellOn, total, every]);
  const [phase, setPhase] = useState<'ready' | 'run' | 'paused' | 'done'>('ready');
  const reduced = useReducedMotion();
  const { t, reset } = useClock(phase === 'run', !reduced);
  const saved = useRef(false), lastCue = useRef(-2), bellIdx = useRef(0), lastPacerKey = useRef('');
  const [logged, setLogged] = useState(0);

  // keep the screen on while the player is open
  useEffect(() => { if (phase === 'run' || phase === 'paused') return acquireWakeLock(); }, [phase]);
  useEffect(() => () => stopSpeaking(), []);
  // lock page scroll under the full-screen player
  useEffect(() => { if (phase === 'ready') return; const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o; }; }, [phase]);

  const log = (secs: number, partial: boolean) => {
    if (saved.current) return 0;
    const m = minutesFor(secs); if (!m) return 0;
    saved.current = true;
    upsert<MindSession>('mindsessions', { id: uid(), date: todayKey(), kind: 'meditate', ref: s.id, minutes: m, secs: Math.round(secs), level: s.level, ...(pathDay ? { path: 'start:' + pathDay.day } : {}), ...(partial ? { partial: true } : {}) });
    setLogged(m); return m;
  };

  const idx = cueIndexAt(cues, t);
  const cur = idx >= 0 ? cues[idx] : null;
  const pacer = pacerAt(s, total, t, holdsOk);

  useEffect(() => {
    if (phase !== 'run') return;
    if (t >= total) {
      setPhase('done'); stopSpeaking();
      if (bellOn) bell(3); vibrateSoft([120, 80, 120]);
      log(total, false); return;
    }
    if (idx !== lastCue.current) { lastCue.current = idx; if (cur && voice && !(getVoicePrefs().calm && total - t < 11)) speak(cur.say, { delayMs: Math.round(guidanceDelay(t, bells, { startBell: bellOn }) * 1000) }); } // let a bell ring out first; never talk over the gentle end count
    while (bellIdx.current < bells.length && bells[bellIdx.current] <= t) { if (bells[bellIdx.current] > t - 2) { bell(1); vibrateSoft(60); } bellIdx.current++; }
    if (pacer) {
      const k = pacer.cycle + ':' + pacer.idx;
      if (k !== lastPacerKey.current) { lastPacerKey.current = k; if (voice && pacer.cycle < 3 && !isSpeaking()) speak(pacer.phase.label, { rate: 0.8 }); }
    }
  });

  // Optional gentle end count (off by default: Settings › Sounds & voice cues › Meditation & breathwork countdown).
  // Soft, slow voice; the closing bell is the end cue, so no extra word is spoken.
  useVoiceCountdown({ key: phase === 'run' || phase === 'paused' ? 'med-end' : '', remainMs: (total - t) * 1000, running: phase === 'run', kind: 'calm' });

  const start = () => {
    stopSpeaking(); unlockMeditationAudio(voice); if (!voice && getVoicePrefs().calm) primeVoice();
    saved.current = false; setLogged(0); lastCue.current = -2; bellIdx.current = 0; lastPacerKey.current = '';
    reset(); setPhase('run');
    if (bellOn) bell(1);
    // The first cue starts right inside the tap when there is no opening bell (iOS); with a bell it waits ~3 s so the bowl rings out, after the silent unlock above.
    if (voice && cues[0] && cues[0].t === 0) { lastCue.current = 0; speak(cues[0].say, { delayMs: Math.round(guidanceDelay(0, [], { startBell: bellOn }) * 1000) }); }
  };
  const pause = () => { setPhase('paused'); stopSpeaking(); };
  const resume = () => { unlockMeditationAudio(voice); if (!voice && getVoicePrefs().calm) primeVoice(); setPhase('run'); if (voice && cur && shouldReplayOnResume(t, cur.t)) speak(cur.say); };
  const end = () => { stopSpeaking(); const m = log(t, true); if (m) toast(m + ' min logged'); nav(BACK); };
  const toggleVoice = () => { const v = !voice; setVoice(v); savePref({ voice: v }); if (v) { unlockMeditationAudio(true); if (phase === 'run' && cur) speak(cur.say, { queue: false }); } else stopSpeaking(); };
  const toggleBell = () => { const b = !bellOn; setBellOn(b); savePref({ bell: b }); if (b) { unlockMeditationAudio(false); bell(1, 0.15); } };

  const logs = (data.mindsessions as unknown[]).filter(isMedLog);
  const stats = medStats(logs, todayKey());
  const nextDay = pathDay ? START_PATH.find((d) => d.day === pathDay.day + 1) : undefined;
  const lesson = pathDay ? lessonById(pathDay.lesson) : undefined;
  const pct = Math.min(1, t / total);
  const R = 46, C = 2 * Math.PI * R;

  return <Page title={s.name} kicker={'Meditate · ' + levelLabel(s.level) + ' · ' + s.technique} back={BACK}>
    <div className="stack med-root" data-testid="meditate-detail">
      {pathDay && <Banner tone="yellow"><b>Start here · Day {pathDay.day}: {pathDay.title}.</b> {pathDay.tip}</Banner>}
      <Card>
        <div className="row wrap" style={{ gap: 6 }}><Pill tone={s.level === 'expert' ? 'expert' : s.level === 'intermediate' ? 'yellow' : undefined}>{levelLabel(s.level)}</Pill><Pill>{s.technique}</Pill>{s.pacer && <Pill>Breathing guide</Pill>}</div>
        <p style={{ margin: '10px 0 6px' }}>{s.summary}</p>
        <p className="muted small" style={{ margin: 0 }}><b>Best for:</b> {s.bestFor}</p>
        {s.note && <p className="muted small" style={{ margin: '6px 0 0' }}>{s.note}</p>}
        <details className="med-outline"><summary>What the guide says</summary><ol>{cues.map((c, i) => <li key={i}><span className="mono">{mmss(c.t)}</span> {c.text}</li>)}</ol></details>
        <SrcPills ids={s.src} />
      </Card>
      {usesHolds && !holdsOk && <Banner tone="warn"><b>Adapted for you.</b> Breath holds are swapped for even 5·5 breathing because of your Mind health answers.</Banner>}
      {s.pacer && <p className="muted small" style={{ margin: 0 }}>{BREATH_CAUTION}</p>}
      <Card>
        {lengths.length > 1 && <div className="field"><span>Length</span><div className="chips" data-testid="meditate-length">{lengths.map((m) => <button key={m} className={'chip ' + (minutes === m ? 'on' : '')} aria-pressed={minutes === m} onClick={() => setMinutes(m)}>{m} min</button>)}</div></div>}
        <label className="toggle"><span><b>Voice guidance</b><br /><span className="muted small">{speechOk() ? 'On: every instruction is read aloud, so you can close your eyes. Off: read it on screen.' : 'Not available in this browser — cues still appear on screen.'}</span></span><input type="checkbox" data-testid="meditate-voice" checked={voice} disabled={!speechOk()} onChange={toggleVoice} /></label>
        {speechOk() && <div className="med-voicepick"><div className="kicker" style={{ margin: '2px 0 6px' }}>Voice</div><VoicePicker compact testid="med-voice-picker" /></div>}
        <label className="toggle"><span><b>Bells</b><br /><span className="muted small">A soft bowl at the start and end.</span></span><input type="checkbox" data-testid="meditate-bell" checked={bellOn} onChange={toggleBell} /></label>
        {bellOn && <div className="field"><span>Interval bell</span><div className="chips">{[0, 2, 5, 10].map((m) => <button key={m} className={'chip ' + (every === m ? 'on' : '')} aria-pressed={every === m} onClick={() => { setEvery(m); savePref({ bellEvery: m }); }}>{m ? 'Every ' + m + ' min' : 'Off'}</button>)}</div></div>}
        <button className="btn y block" style={{ marginTop: 12 }} data-testid="meditate-start" onClick={start}><Icon name="play" size={18} />Begin · {minutes} min</button>
      </Card>
      <p className="muted small med-note"><Icon name="info" size={14} /> {MED_SAFETY_SHORT} <Link className="link" to="/train/meditate/learn/safety">Practice safely →</Link></p>
      <CrisisCard compact />
    </div>

    {phase !== 'ready' && <div className={'med-player ' + (reduced ? 'reduced ' : '') + phase} role="dialog" aria-modal="true" aria-label={s.name + ' meditation player'} data-testid="meditate-player">
      <div className="med-p-top">
        <button className="med-p-ic" onClick={phase === 'done' ? () => nav(BACK) : pause} aria-label={phase === 'done' ? 'Close' : 'Pause'}><Icon name={phase === 'done' ? 'x' : 'collapse'} size={20} /></button>
        <div className="med-p-title"><b>{s.name}</b><span>{levelLabel(s.level)} · {minutes} min</span></div>
        <div className="row" style={{ gap: 6 }}>
          <button className={'med-p-tog ' + (voice ? 'on' : '')} onClick={toggleVoice} disabled={!speechOk()} aria-pressed={voice} aria-label="Voice guidance" data-testid="meditate-player-voice"><Icon name={voice ? 'volume' : 'mute'} size={18} /><span>Voice {voice ? 'on' : 'off'}</span></button>
          <button className={'med-p-tog ' + (bellOn ? 'on' : '')} onClick={toggleBell} aria-pressed={bellOn} aria-label="Bells" data-testid="meditate-player-bell"><Icon name="bell" size={18} /><span>Bells {bellOn ? 'on' : 'off'}</span></button>
        </div>
      </div>

      {phase !== 'done' ? <>
        <div className="med-stage">
          <div className={'med-orb-wrap ' + (pacer ? pacer.phase.kind : 'idle')} data-testid="meditate-orb">
            <svg className="med-ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r={R} className="bg" /><circle cx="50" cy="50" r={R} className="fg" strokeDasharray={(C * pct).toFixed(2) + ' ' + C.toFixed(2)} transform="rotate(-90 50 50)" /></svg>
            {!reduced && <div className="med-orb" style={{ transform: 'scale(' + orbScale(pacer, t).toFixed(3) + ')' }} />}
            <div className="med-orb-t">
              {pacer ? <><b data-testid="meditate-pacer-label">{pacer.phase.label}</b><span className="med-count">{Math.ceil(pacer.left)}</span></> : <span className="med-left mono" data-testid="meditate-time-left">{mmss(total - t)}</span>}
            </div>
          </div>
          {reduced && pacer && <div className="med-bar" aria-hidden="true"><i style={{ width: Math.round(pacer.progress * 100) + '%' }} /></div>}
          <p className="med-cue" key={idx} aria-live="polite" data-testid="meditate-cue">{cur ? cur.text : 'Settle in…'}</p>
        </div>
        <div className="med-p-meta"><span className="mono" data-testid="meditate-elapsed">{mmss(t)}</span><span className="mono">−{mmss(total - t)}</span></div>
        {phase === 'paused' && <p className="med-paused" data-testid="meditate-paused">Paused</p>}
        {phase === 'paused' && speechOk() && <div className="med-voicepick paused"><VoicePicker compact testid="med-paused-voice" /></div>}
        <div className="med-p-ctrl">
          {phase === 'run' ? <button className="med-p-big" onClick={pause} aria-label="Pause" data-testid="meditate-pause"><Icon name="pause" size={30} /></button>
            : <button className="med-p-big" onClick={resume} aria-label="Resume" data-testid="meditate-resume"><Icon name="play" size={30} /></button>}
          {phase === 'paused' && <button className="btn ghost med-p-end" onClick={end} data-testid="meditate-end">{t >= 60 ? 'End & log ' + minutesFor(t) + ' min' : 'End session'}</button>}
        </div>
      </> : <div className="med-done" data-testid="meditate-done">
        <div className="med-done-ic"><Icon name="check" size={34} /></div>
        <h2>Well done</h2>
        <p data-testid="meditate-logged">{s.name} · {logged || minutes} min logged</p>
        <p className="muted small">{stats.streak > 1 ? stats.streak + '-day streak · ' : ''}{stats.weekMinutes} min this week</p>
        <p className="muted small">Take a moment: how do you feel compared with when you started?</p>
        {lesson && <Link className="btn" to={'/train/meditate/learn/' + lesson.id}><Icon name="book" size={16} />Today’s lesson: {lesson.title}</Link>}
        <div className="row wrap" style={{ justifyContent: 'center', gap: 8 }}>
          {nextDay ? <Link className="btn y" to={BACK + '&m=start'}>Day {nextDay.day} tomorrow · See path</Link> : <Link className="btn y" to={BACK} data-testid="meditate-done-back">Done</Link>}
          <button className="btn" onClick={start}><Icon name="refresh" size={16} />Again</button>
        </div>
      </div>}
    </div>}
  </Page>;
}
