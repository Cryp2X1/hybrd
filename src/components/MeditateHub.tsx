// Train › Meditate tab: sessions by level, the 7-day Start Here path, Learn to meditate lessons and your practice stats.
import { Link, useSearchParams } from 'react-router-dom';
import { askConfirm, compactFacts } from '../lib/confirm';
import { useStore } from '../lib/store';
import { todayKey } from '../lib/calc';
import { Card, Segmented, Pill, Banner, Empty } from './ui';
import { Icon } from './Icon';
import { CrisisCard } from './MindBits';
import { SESSIONS, START_PATH, LESSONS, sessionById, sessionsByLevel } from '../data/meditation';
import { MED_LEVELS, MED_SAFETY_SHORT, HABIT_ANCHORS, isMedLog, levelLabel, medPrefs, medStats, pathProgress, type MedLevel, type MedSession, type MedLog } from '../lib/meditate';
import '../meditate.css';

type Sec = 'sessions' | 'start' | 'learn' | 'progress';
const POSTURE: Record<MedSession['posture'], string> = { sit: 'Seated', lie: 'Lying down', walk: 'Walking', 'sit-or-lie': 'Sit or lie' };
export const lengthLabel = (s: MedSession) => { const l = s.lengths?.length ? s.lengths : [s.minutes]; return l.length > 1 ? Math.min(...l) + '–' + Math.max(...l) + ' min' : l[0] + ' min'; };

export default function MeditateHub() {
  const [sp, setSp] = useSearchParams();
  const sec = (sp.get('m') as Sec) || 'sessions';
  const lv = (sp.get('ml') || 'all') as MedLevel | 'all';
  const go = (patch: Record<string, string>) => { const n = new URLSearchParams(sp); n.set('tab', 'meditate'); Object.entries(patch).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k))); setSp(n, { replace: true }); };
  const { data } = useStore();
  const today = todayKey();
  const logs = (data.mindsessions as unknown[]).filter(isMedLog);
  const st = medStats(logs, today);
  const pp = pathProgress(logs, START_PATH.length);
  const doneIds = new Set(logs.map((l) => l.ref));

  return <div className="med-root" data-testid="meditate-hub">
    <div className="card med-hero">
      <div className="med-hero-orb" aria-hidden="true"><i /><i /><i /></div>
      <div className="med-hero-body">
        <div className="kicker">New · Mind training · Free</div>
        <h2>Meditation</h2>
        <p className="muted small">{SESSIONS.length} guided sessions from 3 to 45 minutes, a 7-day Start Here path and short lessons on how to meditate. Built for athletes: focus, pre-race nerves, downshifting after training.</p>
        <div className="med-chips" data-testid="meditate-stats">
          <span className="med-chip"><Icon name="fire" size={14} />{st.streak} day streak</span>
          <span className="med-chip"><Icon name="timer" size={14} />{st.weekMinutes} min this week</span>
          <span className="med-chip"><Icon name="check" size={14} />{st.total} session{st.total === 1 ? '' : 's'}</span>
        </div>
      </div>
    </div>

    <div data-testid="meditate-sections"><Segmented small value={sec} onChange={(v) => go({ m: v === 'sessions' ? '' : v })} options={[{ v: 'sessions', label: 'Sessions' }, { v: 'start', label: 'Start here' }, { v: 'learn', label: 'Learn' }, { v: 'progress', label: 'Progress' }]} /></div>

    {sec === 'sessions' && <>
      {pp.next !== null && <Link to={'/train/meditate/' + START_PATH[pp.next - 1].session + '?day=' + pp.next} className="card click med-next" data-testid="meditate-next-day">
        <div className="med-next-n">{pp.done.size ? 'Day ' + pp.next : 'New?'}</div>
        <div style={{ flex: 1 }}><b>{pp.done.size ? 'Continue Start Here · ' + START_PATH[pp.next - 1].title : 'Start here: 7 days, 3 → 8 minutes'}</b><div className="muted small">{pp.done.size ? pp.done.size + ' of 7 days done · ' + START_PATH[pp.next - 1].minutes + ' min today' : 'The easiest way to learn. One short session and a 2-minute lesson a day.'}</div></div>
        <Icon name="play" size={22} className="y" />
      </Link>}
      <div data-testid="meditate-level-filter"><Segmented small value={lv} onChange={(v) => go({ ml: v === 'all' ? '' : v })} options={[{ v: 'all', label: 'All levels' }, ...MED_LEVELS.map((l) => ({ v: l.v, label: l.label }))]} /></div>
      {MED_LEVELS.filter((l) => lv === 'all' || l.v === lv).map((l) => <section key={l.v} className="med-level" data-testid={'meditate-level-' + l.v}>
        <div className="tier-head"><h2>{l.label} <span className="muted small med-range">{l.range}</span></h2>{lv === 'all' && <button className="link" onClick={() => go({ ml: l.v })}>Only {l.label} →</button>}</div>
        <p className="muted small" style={{ marginTop: -6 }}>{l.blurb}</p>
        <div className="tile-grid">{sessionsByLevel(l.v).map((s) => <Link key={s.id} to={'/train/meditate/' + s.id} className={'tile med-tile ' + l.v} data-testid={'meditate-session-' + s.id}>
          <div className="kicker">{s.technique}</div>
          <h3>{s.name}{doneIds.has(s.id) && <Icon name="check" size={16} className="med-done-ic" />}</h3>
          <div className="muted small">{s.summary}</div>
          <div className="meta"><Pill tone={l.v === 'expert' ? 'expert' : l.v === 'intermediate' ? 'yellow' : undefined}>{l.label}</Pill><Pill>{lengthLabel(s)}</Pill><Pill>{POSTURE[s.posture]}</Pill>{s.pacer && <Pill>Breathing guide</Pill>}</div>
        </Link>)}</div>
      </section>)}
    </>}

    {sec === 'start' && <Card>
      <div className="card-head"><h3>Start here · 7 days</h3><span className="muted small" data-testid="meditate-path-pct">{pp.done.size}/7 · {pp.pct}%</span></div>
      <div className="med-bar" aria-hidden="true"><i style={{ width: pp.pct + '%' }} /></div>
      <p className="muted small">One short guided session and a 2-minute lesson a day, from 3 to 8 minutes. Skipped a day? Just pick up where you left off — nothing resets.</p>
      <ol className="med-path" data-testid="meditate-path">{START_PATH.map((d) => { const s = sessionById(d.session)!; const done = pp.done.has(d.day), next = pp.next === d.day; return <li key={d.day} className={(done ? 'done ' : '') + (next ? 'next' : '')}>
        <span className="med-path-n">{done ? <Icon name="check" size={16} /> : d.day}</span>
        <div className="med-path-b"><b>Day {d.day} · {d.title}</b><span className="muted small">{s.name} · {d.minutes} min · Lesson: <Link className="link" to={'/train/meditate/learn/' + d.lesson}>{LESSONS.find((x) => x.id === d.lesson)?.title}</Link></span>{next && <span className="small med-tip">Tip: {d.tip}</span>}</div>
        <Link className={'btn sm ' + (next ? 'y' : '')} to={'/train/meditate/' + d.session + '?day=' + d.day} aria-label={'Start day ' + d.day}>{done ? 'Again' : 'Start'}</Link>
      </li>; })}</ol>
      {pp.next === null && <Banner tone="ok"><b>Path complete.</b> Try the Ten-Minute Anchor most days, then move on to Intermediate when 10 minutes feels easy.</Banner>}
    </Card>}

    {sec === 'learn' && <>
      <p className="muted small">Short, plain-language lessons from trusted sources (NIH’s NCCIH, Mayo Clinic, Harvard Health, UCLA Mindful, UC Berkeley’s Greater Good Science Center and published research). Each one links to a session to try it.</p>
      <div className="med-lessons" data-testid="meditate-lessons">{LESSONS.map((l, i) => <Link key={l.id} to={'/train/meditate/learn/' + l.id} className="card click med-lesson-row" data-testid={'meditate-lesson-' + l.id}>
        <span className="med-lesson-n">{i + 1}</span>
        <div style={{ flex: 1 }}><b>{l.title}</b><div className="muted small">{l.summary}</div></div>
        <span className="muted small mono">{l.mins} min</span>
      </Link>)}</div>
    </>}

    {sec === 'progress' && <Progress logs={logs} />}

    <p className="muted small med-note" data-testid="meditate-safety"><Icon name="info" size={14} /> {MED_SAFETY_SHORT} <Link className="link" to="/train/meditate/learn/safety">Practice safely →</Link></p>
    <CrisisCard compact />
  </div>;
}

function Progress({ logs }: { logs: MedLog[] }) {
  const { profile, setProfile, remove } = useStore();
  const today = todayKey();
  const st = medStats(logs, today);
  const pr = medPrefs(profile.meditate);
  const max = Math.max(10, ...st.last7.map((d) => d.minutes));
  const recent = [...logs].sort((a, b) => (b.date + b.updatedAt).localeCompare(a.date + a.updatedAt)).slice(0, 12);
  const setHabit = (p: { habitAfter?: string; habitMin?: number }) => setProfile({ meditate: { ...(profile.meditate || {}), ...p } });
  return <>
    <Card>
      <div className="card-head"><h3>Your practice</h3><span className="muted small">Saved on this device · syncs when you’re signed in</span></div>
      <div className="med-stats" data-testid="meditate-progress">
        <div className="stat"><div className="stat-v">{st.streak}</div><div className="stat-l">day streak</div></div>
        <div className="stat"><div className="stat-v">{st.best}</div><div className="stat-l">best streak</div></div>
        <div className="stat"><div className="stat-v">{st.weekMinutes}</div><div className="stat-l">min · 7 days</div></div>
        <div className="stat"><div className="stat-v">{st.minutes}</div><div className="stat-l">min total</div></div>
        <div className="stat"><div className="stat-v">{st.total}</div><div className="stat-l">sessions</div></div>
        <div className="stat"><div className="stat-v">{st.longest}</div><div className="stat-l">longest (min)</div></div>
      </div>
      <div className="med-week" role="img" aria-label={'Minutes per day, last 7 days: ' + st.last7.map((d) => d.minutes).join(', ')}>
        {st.last7.map((d) => <div key={d.day} className={'med-week-d ' + (d.day === today ? 'today' : '')}><i style={{ height: Math.round((d.minutes / max) * 100) + '%' }} /><span>{new Date(d.day + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'narrow' })}</span></div>)}
      </div>
      <p className="muted small" style={{ marginBottom: 0 }}>{(['beginner', 'intermediate', 'expert'] as MedLevel[]).map((l) => levelLabel(l) + ' ' + st.byLevel[l]).join(' · ')}</p>
    </Card>
    <Card>
      <div className="card-head"><h3>Your habit plan</h3></div>
      <p className="muted small" style={{ marginTop: 0 }}>A specific “when and where” makes it more likely you’ll follow through.</p>
      <div className="field"><span>After…</span><div className="chips" data-testid="meditate-habit">{HABIT_ANCHORS.map((h) => <button key={h} className={'chip ' + (pr.habitAfter === h ? 'on' : '')} aria-pressed={pr.habitAfter === h} onClick={() => setHabit({ habitAfter: pr.habitAfter === h ? '' : h })}>{h}</button>)}</div></div>
      <div className="field"><span>…I’ll meditate for</span><div className="chips">{[3, 5, 10, 15, 20].map((m) => <button key={m} className={'chip ' + (pr.habitMin === m ? 'on' : '')} aria-pressed={pr.habitMin === m} onClick={() => setHabit({ habitMin: m })}>{m} min</button>)}</div></div>
      {pr.habitAfter && <p className="med-plan" data-testid="meditate-habit-line">After {pr.habitAfter}, I’ll meditate for {pr.habitMin} minutes.</p>}
    </Card>
    <Card>
      <div className="card-head"><h3>Recent sessions</h3></div>
      {recent.length ? <ul className="med-recent" data-testid="meditate-recent">{recent.map((l) => { const s = sessionById(l.ref); return <li key={l.id}>
        <div style={{ flex: 1 }}><b>{s?.name || 'Meditation'}</b><span className="muted small">{new Date(l.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · {l.minutes} min{l.level ? ' · ' + levelLabel(l.level) : ''}{l.path ? ' · Start here day ' + l.path.split(':')[1] : ''}{l.partial ? ' · ended early' : ''}</span></div>
        <button className="icon-btn" aria-label={'Delete ' + (s?.name || 'session') + ' on ' + l.date} onClick={async () => { if (await askConfirm({ title: 'Delete this session?', body: 'It will be removed from your meditation log and your streak totals.', facts: compactFacts([s?.name, l.date]), confirmLabel: 'Delete session', cancelLabel: 'Keep it', permanent: true, icon: 'trash' })) remove('mindsessions', l.id); }}><Icon name="trash" size={16} /></button>
      </li>; })}</ul> : <Empty title="No sessions yet" icon="mind">Finish a session (or sit for at least a minute) and it shows up here.</Empty>}
    </Card>
  </>;
}
