import { useMemo, useState } from 'react';
import { askConfirm, compactFacts, countFact } from '../lib/confirm';
import { CoachCard } from '../components/CoachCard';
import { ChallengesCard } from '../components/Challenges';
import { Link, useSearchParams } from 'react-router-dom';
import { PROGRAMS, LEVELS, type Program } from '../data/programs';
import { ExpertNote } from '../components/Expert';
import { EXERCISES, CATS, type ExCat } from '../data/exercises';
import { useStore } from '../lib/store';
import { Page, Segmented, Card, RowLink, Empty, Pill } from '../components/ui';
import { Icon } from '../components/Icon';
import { activityLabel, fmtDist, fmtTime, isBikeType, isGpsType, typeLabel, WORKOUT_TYPES, todayKey } from '../lib/calc';
import { PHASE_LABEL, activeUltra, currentWeekIdx, daysBetween, fmtByuWorkoutDist, isByuWorkout, planOf, resolveByuUnit } from '../lib/ultra';
import { SourceBadge } from '../components/SourceBadge';
import MeditateHub from '../components/MeditateHub';
import { TemplateLibrary } from '../components/TemplateLibrary';
import { isMedLog, medStats } from '../lib/meditate';

type Tab = 'programs' | 'meditate' | 'library' | 'templates' | 'history';
export default function Train() {
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') as Tab) || 'programs';
  const level = (sp.get('level') || 'all') as 'all' | (typeof LEVELS)[number];
  const inLevel = (p: Program) => level === 'all' || p.level === level || (p.level === 'All levels' && level !== 'Expert');
  const disc = sp.get('discipline') || 'all';
  const [pq, setPq] = useState('');
  const DISCIPLINES = useMemo(() => Array.from(new Set(PROGRAMS.map((p) => p.discipline))), []);
  const inDisc = (p: Program) => disc === 'all' || p.discipline === disc;
  const inSearch = (p: Program) => {
    const q = pq.trim().toLowerCase();
    return !q || `${p.name} ${p.discipline} ${p.level} ${p.summary} ${(p.equipment || []).join(' ')} ${p.sessions.map((s) => `${s.name} ${s.focus}`).join(' ')}`.toLowerCase().includes(q);
  };
  const progs = PROGRAMS.filter((p) => inLevel(p) && inDisc(p) && inSearch(p));
  const filtering = disc !== 'all' || !!pq.trim();
  const sessionCount = progs.reduce((a, p) => a + p.sessions.length, 0);
  const goProgs = (next: { level?: string; discipline?: string }) => {
    const l = next.level ?? level, d = next.discipline ?? disc;
    setSp({ tab: 'programs', ...(l !== 'all' ? { level: l } : {}), ...(d !== 'all' ? { discipline: d } : {}) });
  };
  const mainProgs = level === 'all' ? progs.filter((p) => p.level !== 'Expert') : progs;
  const expertProgs = level === 'all' ? progs.filter((p) => p.level === 'Expert') : [];
  const { data, profile, remove } = useStore();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<ExCat | 'all'>('all');
  const [ftype, setFtype] = useState('all');
  const ex = useMemo(() => EXERCISES.filter((e) => (cat === 'all' || e.cat === cat) && (!q || `${e.name} ${e.muscles} ${e.equipment}`.toLowerCase().includes(q.toLowerCase()))), [q, cat]);
  const hist = [...data.workouts].filter((w) => ftype === 'all' || w.type === ftype).sort((a, b) => b.date.localeCompare(a.date));

  const promos = level !== 'Expert' && !filtering && <>
          <div className="tile-grid" data-testid="train-indoor-bikes" style={{ marginBottom: 14 }}>
            <Link to="/record?type=indoor-cycle&kind=indoor" className="tile feature">
              <div className="kicker">New · No GPS</div>
              <h3>Indoor Bike</h3>
              <div className="muted small">Smart trainer or spin bike. Time-based session — enter distance, cadence and watts from the console when you finish.</div>
              <div className="meta"><Pill>Timer</Pill><Pill>Optional watts</Pill></div>
            </Link>
            <Link to="/record?type=indoor-cycle&kind=stationary" className="tile">
              <div className="kicker">New · No GPS</div>
              <h3>Stationary Bike</h3>
              <div className="muted small">Upright or recumbent gym bike. Same timer, plus optional resistance level and cadence (rpm).</div>
              <div className="meta"><Pill>Timer</Pill><Pill>Resistance</Pill></div>
            </Link>
          </div>
          <Link to="/timers?t=hyrox" className="card hero click" style={{ display: 'block' }}>
            <div className="row"><div style={{ flex: 1 }}><div className="kicker">New · HYROX</div><h2>Race Simulator</h2><p className="muted small" style={{ margin: '6px 0 0' }}>8 × 1 km runs + 8 stations in the official order. Tap through splits, compare to your last sim.</p></div><Icon name="flag" size={36} className="y" /></div>
          </Link>
          <UltraCard id="ultra-entry" />
        </>;
  return (
    <Page title="Train" kicker="Programs · Library · Log" wide actions={<><Link className="icon-btn" to="/train/calendar" aria-label="Training calendar" title="Training calendar" data-testid="train-calendar"><Icon name="calendar" size={18} /></Link><Link className="btn sm y" to="/train/log"><Icon name="plus" size={18} />Log</Link></>}>
      <Segmented value={tab} onChange={(v) => setSp({ tab: v })} options={[{ v: 'programs', label: 'Programs' }, { v: 'meditate', label: 'Meditate' }, { v: 'library', label: 'Exercises' }, { v: 'templates', label: 'Templates' }, { v: 'history', label: 'History' }]} />

      {tab === 'programs' && <>
        <CoachCard where="train" />
        <ChallengesCard where="train" />
        {!filtering && <MeditateCard />}
        <div data-testid="level-filter"><Segmented small value={level} onChange={(v) => goProgs({ level: v })} options={[{ v: 'all', label: 'All levels' }, ...LEVELS.map((l) => ({ v: l, label: l }))]} /></div>
        <div data-testid="discipline-filter"><Segmented small value={disc} onChange={(v) => goProgs({ discipline: v })} options={[{ v: 'all', label: 'All disciplines' }, ...DISCIPLINES.map((d) => ({ v: d, label: d }))]} /></div>
        <div className="search field"><Icon name="search" size={18} /><input data-testid="program-search" placeholder="Search programs, workouts, equipment" value={pq} onChange={(e) => setPq(e.target.value)} /></div>
        <p className="muted small" data-testid="program-count" style={{ margin: '2px 0 12px' }}>{progs.length} program{progs.length === 1 ? '' : 's'} · {sessionCount} workouts{level !== 'all' ? ` · ${level}` : ''}{disc !== 'all' ? ` · ${disc}` : ''}</p>
        {level === 'Expert' && <>
          <ExpertNote compact />
          <p className="muted small" style={{ marginTop: -4 }}>Advanced programs for athletes who already train consistently: calisthenics skills, Daniels-style running, power-based cycling, HYROX race sharpening and concurrent hybrid weeks. Each lists its prerequisites and sources.</p>
          <UltraCard id="ultra-entry-expert" />
        </>}
        {level === 'all' && promos}
        {!progs.length && <Empty title="No programs match" icon="search">Try another discipline, level or search word.</Empty>}
        <div className="tile-grid" data-testid="program-grid">{mainProgs.map((p) => <ProgramTile key={p.id} p={p} />)}</div>
        {expertProgs.length > 0 && <>
          <div className="tier-head"><h2>Expert tier</h2><button className="link" onClick={() => goProgs({ level: 'Expert' })}>Only Expert →</button></div>
          <div className="tile-grid">{expertProgs.map((p) => <ProgramTile key={p.id} p={p} />)}</div>
        </>}
        {level !== 'all' && promos && <><div className="tier-head"><h2>More ways to train</h2></div>{promos}</>}
      </>}

      {tab === 'meditate' && <MeditateHub />}

      {tab === 'library' && <>
        <div className="search field"><Icon name="search" size={18} /><input placeholder={`Search ${EXERCISES.length}+ exercises, muscles, equipment`} value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Segmented small value={cat} onChange={setCat} options={[{ v: 'all', label: 'All' }, ...CATS]} />
        <Card>{ex.map((e) => <RowLink key={e.id} to={`/train/exercise/${e.id}`} icon={e.cat === 'cardio' ? 'record' : e.cat === 'hyrox' ? 'flag' : 'train'} title={e.name} sub={`${e.muscles} · ${e.equipment}`} right={<Pill tone={e.level === 'Beginner' ? undefined : e.level === 'Expert' ? 'expert' : 'yellow'}>{e.level}</Pill>} />)}
          {!ex.length && <Empty title="No matches" icon="search">Try another word.</Empty>}</Card>
      </>}

      {tab === 'templates' && <>
        <TemplateLibrary />
        <div className="tier-head"><h2>My templates</h2></div>
        <p className="muted small">Build any session — a calisthenics circuit, a run + burpee brick, a HYROX station day — in the logger and tap “Save as template”, or save one from the library above.</p>
        <Card>
          {data.templates.length ? data.templates.map((t) => (
            <div key={t.id} className="row" style={{ borderBottom: '1px solid var(--line)', padding: '10px 0' }}>
              <Link to={`/train/log?template=${t.id}`} className="row-main" style={{ flex: 1 }}><span className="row-title">{t.name}</span><span className="row-sub">{typeLabel(t.type)} · {t.exercises.length} exercises</span></Link>
              <Link className="btn sm y" to={`/train/log?template=${t.id}`}>Start</Link>
              <button className="icon-btn" aria-label="Delete template" onClick={async () => { if (await askConfirm({ title: 'Delete this template?', body: `“${t.name}” will be removed from My templates. Workouts you already logged with it stay in your history.`, facts: compactFacts([countFact(t.exercises.length, 'exercise')]), confirmLabel: 'Delete template', cancelLabel: 'Keep it', permanent: true, icon: 'trash' })) remove('templates', t.id); }}><Icon name="trash" size={18} /></button>
            </div>)) : <Empty title="No saved workouts yet" icon="layers"><Link className="link" to="/train/log">Open the workout builder →</Link></Empty>}
        </Card>
      </>}

      {tab === 'history' && <>
        <MeditateHistory />
        <Segmented small value={ftype} onChange={setFtype} options={[{ v: 'all', label: 'All' }, ...WORKOUT_TYPES.filter((w) => w.v !== 'rest').map((w) => ({ v: w.v as string, label: w.label }))]} />
        <Card>
          {hist.length ? hist.map((w) => <RowLink key={w.id} to={`/train/workout/${w.id}`} icon={isBikeType(w.type) ? 'bike' : isGpsType(w.type) ? 'record' : w.type === 'rest' ? 'sun' : 'train'} title={<>{w.title}<SourceBadge w={w} /></>} sub={`${new Date(w.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · ${activityLabel(w)}${w.kcal ? ` · ~${w.kcal} kcal est.` : ''}`} right={w.distanceM ? (isByuWorkout(w) ? fmtByuWorkoutDist(w.distanceM, resolveByuUnit(profile)) : fmtDist(w.distanceM, profile.units)) : w.durationSec ? fmtTime(w.durationSec) : ''} />)
            : <Empty title="No workouts yet" icon="train">Your history shows up here.</Empty>}
        </Card>
        <div className="row gap8 wrap" style={{ justifyContent: 'space-between' }}><Link className="link" to="/routes">Route map of all GPS activities →</Link><Link className="link" to="/me/import" data-testid="history-import">Import watch files →</Link></div>
      </>}
    </Page>
  );
}

function ProgramTile({ p }: { p: Program }) {
  const expert = p.level === 'Expert';
  return (
    <Link to={`/train/program/${p.id}`} className={`tile ${expert ? 'expert' : p.discipline === 'HYROX' || p.discipline === 'Hybrid' ? 'feature' : ''}`}>
      <div className="kicker">{expert ? `Expert · ${p.discipline}` : p.discipline}</div>
      <h3>{p.name}</h3>
      <div className="muted small">{p.summary}</div>
      <div className="meta"><Pill tone={expert ? 'expert' : undefined}>{p.level}</Pill><Pill>{p.weeks} wk</Pill><Pill>{p.perWeek}×/wk</Pill><Pill>{p.sessions.length} workouts</Pill></div>
    </Link>
  );
}

function MeditateCard() {
  const { data } = useStore();
  const st = medStats((data.mindsessions as unknown[]).filter(isMedLog), todayKey());
  return <Link to="/train?tab=meditate" className="card hero click med-entry" style={{ display: 'block' }} data-testid="train-meditate-entry">
    <div className="row"><div style={{ flex: 1 }}>
      <div className="kicker">New · Mind training · Free</div>
      <h2>Meditation</h2>
      <p className="muted small" style={{ margin: '6px 0 0' }}>Guided sessions for Beginner, Intermediate and Expert, a 7-day Start Here path and Learn to meditate lessons. Focus, pre-race nerves and downshifting after training.</p>
      <div className="meta" style={{ marginTop: 8 }}><Pill>3–45 min</Pill><Pill>Breathing guide</Pill>{st.total > 0 ? <Pill tone="yellow">{st.streak > 0 ? st.streak + '-day streak' : st.minutes + ' min logged'}</Pill> : <Pill>Voice + bells</Pill>}</div>
    </div><Icon name="mind" size={36} className="y" /></div>
  </Link>;
}

function MeditateHistory() {
  const { data } = useStore();
  const logs = (data.mindsessions as unknown[]).filter(isMedLog);
  if (!logs.length) return null;
  const st = medStats(logs, todayKey());
  return <Link to="/train?tab=meditate&m=progress" className="card click" style={{ display: 'flex', alignItems: 'center', gap: 12 }} data-testid="history-meditate">
    <Icon name="mind" size={24} className="y" />
    <div style={{ flex: 1 }}><b>Meditation</b><div className="muted small">{st.total} session{st.total === 1 ? '' : 's'} · {st.minutes} min total · {st.weekMinutes} min this week{st.streak ? ' · ' + st.streak + '-day streak' : ''}</div></div>
    <Icon name="chevron" size={18} />
  </Link>;
}

function UltraCard({ id }: { id: string }) {
  const { profile } = useStore();
  const u = activeUltra(profile.ultra);
  const plan = u ? planOf(u) : null;
  const today = todayKey();
  const wk = plan ? Math.max(0, Math.min(plan.weeks.length - 1, currentWeekIdx(plan, today))) : 0;
  return <Link to="/train/ultra" className="card hero click ultra-entry" style={{ display: 'block' }} data-testid={id}>
    <div className="row"><div style={{ flex: 1 }}>
      <div className="kicker">{plan ? `Your ultra plan · week ${wk + 1} of ${plan.weeks.length}` : 'New · Expert · Free'}</div>
      <h2>{plan ? plan.spec.name : 'Ultra & Backyard'}</h2>
      <p className="muted small" style={{ margin: '6px 0 0' }}>{plan ? `${u!.target === 'base' ? 'Bridge plan' : `${Math.max(0, daysBetween(today, plan.raceDate))} days to race day`} · ${PHASE_LABEL[plan.weeks[wk].phase]} · fuelling planner, backyard lap timer and prep checklists.` : 'Complete programs for backyard (last one standing), 50K, 50 mi, 100K and 100 mi races: a readiness check, periodized training, race fuelling, a backyard lap timer, crew and race-day prep. All cited.'}</p>
      <div className="meta" style={{ marginTop: 8 }}><Pill tone="expert">Expert</Pill><Pill>4.167 mi / hour</Pill><Pill>50K → 100 mi</Pill></div>
    </div><Icon name="flag" size={36} className="y" /></div>
  </Link>;
}

