import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Page, Card, Banner } from '../components/ui';
import { Icon } from '../components/Icon';
import { useStore } from '../lib/store';
import { activityLabel, addDays, fmtTime, todayKey } from '../lib/calc';
import { typicalSession } from '../lib/mind';
import { CAL_NOTE, KIND_ICON, KIND_LABEL, dayLogs, groupOf, monthGrid, type DaySuggestion } from '../lib/trainingCalendar';
import { useWeekSuggestions } from '../lib/useCalendar';

const fmtDay = (k: string, o: Intl.DateTimeFormatOptions) => new Date(k + 'T12:00:00').toLocaleDateString(undefined, o);
const shiftMonth = (k: string, n: number) => { const d = new Date(k.slice(0, 8) + '01T12:00:00'); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 10); };

export default function TrainingCalendar() {
  const { data } = useStore();
  const today = todayKey();
  const sug = useWeekSuggestions();
  const [month, setMonth] = useState(today);
  const [sel, setSel] = useState(today);
  const grid = monthGrid(month);
  const typical = useMemo(() => typicalSession(data.workouts, today), [data.workouts, today]);
  const from = grid.days.find(Boolean)!, to = [...grid.days].reverse().find(Boolean)!;
  const logs = useMemo(() => dayLogs(data.workouts, from, to, typical), [data.workouts, from, to, typical]);
  const maxLoad = Math.max(1, ...[...logs.values()].map((d) => d.load));
  const sugBy = new Map(sug.map((s) => [s.day, s]));
  const selLog = logs.get(sel), selSug = sugBy.get(sel);
  const thisMonth = today.slice(0, 7) === grid.month;
  const monthLogs = [...logs.values()].filter((d) => d.workouts.some((w) => w.type !== 'rest'));
  return (
    <Page title="Training calendar" kicker="Your training · next 7 days" back="/train" wide>
      <div className="desk-grid cal-layout">
        <div>
          <Card className="cal-week">
            <div className="card-head"><h3>Next 7 days</h3><span className="muted small">Suggestions</span></div>
            <ol className="cal-sugs" data-testid="cal-week">{sug.map((s) => <SugRow key={s.day} s={s} today={today} open={sel === s.day} onOpen={() => setSel(s.day)} />)}</ol>
          </Card>
          <Banner tone="info"><b>Suggestions, not orders.</b> {CAL_NOTE}</Banner>
        </div>
        <div>
          <Card className="cal-month">
            <div className="card-head">
              <button className="icon-btn" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><Icon name="back" size={18} /></button>
              <h3 aria-live="polite">{fmtDay(grid.month + '-01', { month: 'long', year: 'numeric' })}</h3>
              <button className="icon-btn cal-next" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))} disabled={grid.month >= today.slice(0, 7)}><Icon name="chevron" size={18} /></button>
            </div>
            <div className="cal-grid" role="grid" aria-label="Training by day">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <div key={i} className="cal-dow" aria-hidden="true">{d}</div>)}
              {grid.days.map((k, i) => {
                if (!k) return <div key={i} className="cal-cell empty" />;
                const lg = logs.get(k), sg = sugBy.get(k);
                const groups = lg?.groups.filter((g) => g !== 'rest') || [];
                const label = `${fmtDay(k, { weekday: 'long', month: 'long', day: 'numeric' })}: ${groups.length ? `${lg!.workouts.filter((w) => w.type !== 'rest').length} session(s)${lg!.hard ? ', hard' : ''}` : k > today ? 'upcoming' : 'no training'}${sg && !sg.done ? `, suggestion ${KIND_LABEL[sg.kind]}` : ''}`;
                return (
                  <button key={k} className={`cal-cell ${k === today ? 'today' : ''} ${k === sel ? 'sel' : ''} ${k > today ? 'future' : ''} ${lg?.hard ? 'hard' : ''}`} onClick={() => setSel(k)} aria-label={label} aria-pressed={k === sel}>
                    <span className="cal-n">{+k.slice(8)}</span>
                    <span className="cal-dots">{groups.map((g) => <i key={g} className={`g-${g}`} />)}</span>
                    {lg && lg.load > 0 && <span className="cal-load" style={{ width: `${Math.max(18, (lg.load / maxLoad) * 100)}%` }} />}
                    {sg && !sg.done && <span className={`cal-sg k-${sg.kind}`}><Icon name={KIND_ICON[sg.kind]} size={11} /></span>}
                  </button>
                );
              })}
            </div>
            <div className="cal-legend"><span><i className="g-strength" />Strength</span><span><i className="g-engine" />Run · ride · cardio</span><span><i className="g-mixed" />HYROX · hybrid</span><span><b className="cal-load-l" />Load (effort × min)</span></div>
            {thisMonth && <p className="muted small" style={{ margin: '8px 0 0' }}>{monthLogs.length} training day{monthLogs.length === 1 ? '' : 's'} so far this month.</p>}
          </Card>
          <Card className="cal-detail" >
            <div className="card-head"><h3>{sel === today ? 'Today' : fmtDay(sel, { weekday: 'long', month: 'short', day: 'numeric' })}</h3>{selLog && selLog.load > 0 && <span className="muted small">Load {selLog.load}{selLog.hard ? ' · hard' : ''}</span>}</div>
            {selLog?.workouts.length ? selLog.workouts.map((w) => <Link key={w.id} to={`/train/workout/${w.id}`} className="food-row cal-w"><span className={`cal-dot g-${groupOf(w.type)}`} /><div className="fr-main"><div className="fr-name">{w.title}</div><div className="fr-sub">{activityLabel(w)} · {fmtTime(w.durationSec)}{w.rpe ? ` · RPE ${w.rpe}` : ''}</div></div><Icon name="chevron" size={16} /></Link>)
              : <p className="muted small" style={{ margin: 0 }}>{sel > today ? 'Nothing logged yet.' : 'No training logged.'}</p>}
            {selSug && !selSug.done && <div className="cal-why"><div className="pw-sub">Suggested: {KIND_LABEL[selSug.kind]}</div><ul>{selSug.reasons.map((r) => <li key={r}>{r}</li>)}</ul></div>}
          </Card>
        </div>
      </div>
    </Page>
  );
}

function SugRow({ s, today, open, onOpen }: { s: DaySuggestion; today: string; open: boolean; onOpen: () => void }) {
  const tomorrow = addDays(today, 1);
  const when = s.day === today ? 'Today' : s.day === tomorrow ? 'Tomorrow' : fmtDay(s.day, { weekday: 'short' });
  return (
    <li className={`cal-sug k-${s.done ? 'done' : s.kind} ${open ? 'open' : ''}`}>
      <button className="cal-sug-b" onClick={onOpen} aria-expanded={open}>
        <span className="cal-sug-d"><b>{when}</b><span>{fmtDay(s.day, { month: 'short', day: 'numeric' })}</span></span>
        <span className="cal-sug-i"><Icon name={s.done ? 'check' : KIND_ICON[s.kind]} size={18} /></span>
        <span className="cal-sug-m"><b>{s.title}</b><span className="muted small">{s.reasons[0]}</span></span>
        <span className="cal-sug-k">{s.done ? 'Done' : KIND_LABEL[s.kind]}</span>
      </button>
      {open && s.reasons.length > 1 && <ul className="cal-sug-why">{s.reasons.slice(1).map((r) => <li key={r}>{r}</li>)}</ul>}
    </li>
  );
}

