import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useStore } from '../lib/store';
import { addDays, fmtDist, hybridScore, tierFor, todayKey } from '../lib/calc';
import { Page, Card, Banner, Segmented } from '../components/ui';
import { ScoreRing, PillarBar, LineChart, BarChart } from '../components/charts';
import { Icon } from '../components/Icon';
import { suggestions } from './Home';
import { sourceById } from '../data/sources';
import { compareRange, delta, monthlyAverages, monthRange, periodStats, PILLAR_KEYS, rolling28, scorer, shiftMonth, type PeriodStats } from '../lib/scorePeriods';

const PILLAR_LABEL = { strength: 'Strength', engine: 'Engine', consistency: 'Consistency', nutrition: 'Fuel' } as const;
const fmtRange = (a: string, b: string) => { const o: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }; const x = new Date(a + 'T12:00:00'), y = new Date(b + 'T12:00:00'); return x.getMonth() === y.getMonth() ? `${x.toLocaleDateString(undefined, o)}–${y.getDate()}` : `${x.toLocaleDateString(undefined, o)} – ${y.toLocaleDateString(undefined, o)}`; };
const monthName = (m: string, opt: 'long' | 'short' = 'long') => new Date(m + '-15T12:00:00').toLocaleDateString(undefined, { month: opt, ...(opt === 'long' ? { year: 'numeric' } : {}) });

export default function ScorePage() {
  const { data, profile } = useStore();
  const [sp, setSp] = useSearchParams();
  const view = sp.get('view') === 'month' ? 'month' : 'week';
  const s = useMemo(() => hybridScore(data, profile), [data, profile]);
  const trend = useMemo(() => Array.from({ length: 28 }, (_, i) => { const d = addDays(todayKey(), i - 27); return { label: d.slice(5), value: hybridScore(data, profile, d).score }; }), [data, profile]);
  return (
    <Page title="Hybrid Score" kicker={view === 'month' ? `Formula ${s.version} · monthly view` : `Formula ${s.version} · rolling 7 days`} back="/">
      <Segmented value={view} onChange={(v) => setSp(v === 'month' ? { view: 'month' } : {}, { replace: true })} options={[{ v: 'week', label: 'This week' }, { v: 'month', label: 'Month' }]} />
      {view === 'month' ? <MonthView /> : <>
        <Card className="hero">
          <div className="hero-score">
            <ScoreRing score={s.score} label={s.tier} sub={s.score == null ? 'Needs 2+ pillars' : undefined} size={200} />
            <div className="pillars">{s.pillars.map((p) => <PillarBar key={p.key} label={p.label} score={p.score} detail={p.detail} />)}</div>
          </div>
        </Card>
        <Card><div className="card-head"><h3>Last 28 days</h3><button className="link" onClick={() => setSp({ view: 'month' }, { replace: true })}>Monthly view →</button></div><LineChart data={trend} min={0} max={100} /></Card>
      </>}
      <Card>
        <h3 style={{ marginBottom: 10 }}>How every number is made</h3>
        {s.pillars.map((p) => <div key={p.key} style={{ marginBottom: 12 }}><b className="y">{p.label}{p.score != null ? ` · ${p.score}` : ''}</b><div className="muted small">{p.formula}</div></div>)}
        <div style={{ marginBottom: 12 }}><b className="y">Total</b><div className="muted small">Average of the pillars that have data (needs at least 2), minus a balance penalty of 10% of the gap between your strongest and weakest pillar{s.balancePenalty ? ` (−${s.balancePenalty} right now)` : ''}. Hybrid athletes are rewarded for even development, not one huge number.</div></div>
        <div style={{ marginBottom: 12 }}><b className="y">Monthly view</b><div className="muted small">A month’s score is the average of each day’s rolling 7-day score; days without a score are skipped. Comparisons use the same number of days, so a month in progress is compared with the same dates last month. Strength progress compares each movement’s best in the period with its best in the period before (est. 1RM, best set, longest hold or HYROX time) and only counts movements you did in both. It’s shown next to the score, not added into it.</div></div>
        <div style={{ marginBottom: 12 }}><b className="y">Steps (new in hs-2)</b><div className="muted small">Daily steps add a small Consistency bonus: +2 for each of the last 7 days that reached your step goal, up to +10, capped at 100. Steps never create a score on their own — you still need logged training. For context, the Paluch et al. (2022) meta-analysis found mortality risk kept falling up to about 6,000–8,000 steps/day in adults 60+ and 8,000–10,000 under 60 (Sources).</div></div>
        <div><b className="y">Tiers</b><div className="muted small">0–39 Building · 40–59 Contender · 60–79 Hybrid · 80–89 Elite · 90+ Apex</div></div>
      </Card>
      {view === 'week' && suggestions(s).length > 0 && <Card><h3 style={{ marginBottom: 8 }}>Ideas to move it</h3>{suggestions(s).map((x) => <div key={x.title} className="food-row"><div className="fr-main"><Link className="fr-name" to={x.to}>{x.title}</Link><div className="fr-sub">{x.why}</div></div></div>)}</Card>}
      <Banner>The Hybrid Score is HYBRD’s own motivation metric. It only compares you with your own goals — it isn’t a validated fitness test or a medical measure. Built on: <a href={sourceById('foster')?.url} target="_blank" rel="noopener">session-RPE load</a>, <a href={sourceById('who2020')?.url} target="_blank" rel="noopener">WHO activity guidelines</a>, <a href={sourceById('issn-protein')?.url} target="_blank" rel="noopener">ISSN protein range</a>.</Banner>
    </Page>
  );
}

function Delta({ v, unit = '', fmt }: { v: number | null; unit?: string; fmt?: (n: number) => string }) {
  if (v == null) return <span className="sc-delta dim">—</span>;
  const r = Math.round(v);
  return <span className={`sc-delta ${r > 0 ? 'up' : r < 0 ? 'down' : ''}`}>{r > 0 ? '▲ +' : r < 0 ? '▼ −' : '± '}{fmt ? fmt(Math.abs(v)) : Math.abs(r)}{unit}</span>;
}

function MonthView() {
  const { data, profile } = useStore();
  const [sp, setSp] = useSearchParams();
  const today = todayKey();
  const month = /^\d{4}-\d{2}$/.test(sp.get('m') || '') && sp.get('m')! <= today.slice(0, 7) ? sp.get('m')! : today.slice(0, 7);
  const setMonth = (m: string) => setSp(m === today.slice(0, 7) ? { view: 'month' } : { view: 'month', m }, { replace: true });
  const { cur, prev, six, roll } = useMemo(() => {
    const sc = scorer(data, profile);
    const r = monthRange(month, today), c = compareRange(month, today), rr = rolling28(today);
    return {
      cur: periodStats(data, profile, r.from, r.to, sc), prev: periodStats(data, profile, c.from, c.to, sc),
      six: monthlyAverages(data, profile, today, 6, sc),
      roll: { cur: periodStats(data, profile, rr.cur.from, rr.cur.to, sc), prev: periodStats(data, profile, rr.prev.from, rr.prev.to, sc) },
    };
  }, [data, profile, month, today]);
  const partial = monthRange(month, today).partial;
  const prevName = monthName(shiftMonth(month, -1), 'short');
  return <>
    <div className="sc-month-nav">
      <button className="icon-btn" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><Icon name="back" size={18} /></button>
      <h2 aria-live="polite">{monthName(month)}</h2>
      <button className="icon-btn" aria-label="Next month" disabled={month >= today.slice(0, 7)} onClick={() => setMonth(shiftMonth(month, 1))}><Icon name="chevron" size={18} /></button>
    </div>
    <Card className="hero">
      <div className="hero-score">
        <ScoreRing score={cur.avg} label={tierFor(cur.avg)} sub={cur.avg == null ? 'No scored days' : `avg · ${fmtRange(cur.from, cur.to)}`} size={200} />
        <div className="pillars">
          {PILLAR_KEYS.map((k) => <div key={k} className="sc-pillar"><PillarBar label={PILLAR_LABEL[k]} score={cur.pillars[k]} detail={cur.pillars[k] == null ? 'No data this month' : `Monthly average · vs ${prevName}`} /><Delta v={delta(cur.pillars[k], prev.pillars[k])} /></div>)}
        </div>
      </div>
      {cur.best && <p className="muted small" style={{ margin: '12px 0 0' }}>Best day: <b className="y">{cur.best.score}</b> on {new Date(cur.best.day + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · {cur.scored} of {cur.days} days scored.</p>}
    </Card>
    <Card className="sc-compare" >
      <div className="card-head"><h3>{monthName(month, 'short')} vs {prevName}</h3><span className="muted small">{fmtRange(cur.from, cur.to)} vs {fmtRange(prev.from, prev.to)}</span></div>
      <CompareGrid a={cur} b={prev} units={profile.units} />
      {partial && <p className="muted small" style={{ margin: '10px 0 0' }}>{monthName(month, 'short')} is still running, so it’s compared with the same dates in {prevName}.</p>}
    </Card>
    <Card>
      <div className="card-head"><h3>Monthly average · 6 months</h3><span className="muted small">daily scores averaged</span></div>
      <BarChart data={six.map((m) => ({ label: monthName(m.month, 'short') + (m.partial ? '*' : ''), value: m.avg ?? 0 }))} />
      <p className="muted small" style={{ margin: '10px 0 0' }}>{six.some((m) => m.avg == null) ? 'Empty bars: no scored days that month. ' : ''}* month to date.</p>
    </Card>
    <Card><div className="card-head"><h3>Day by day · {monthName(month, 'short')}</h3></div><LineChart data={cur.daily.map((x) => ({ label: x.day.slice(5), value: x.score }))} min={0} max={100} /></Card>
    <Card className="sc-compare">
      <div className="card-head"><h3>Last 4 weeks vs the 4 before</h3><span className="muted small">{fmtRange(roll.cur.from, roll.cur.to)}</span></div>
      <CompareGrid a={roll.cur} b={roll.prev} units={profile.units} />
    </Card>
  </>;
}

function CompareGrid({ a, b, units }: { a: PeriodStats; b: PeriodStats; units: 'metric' | 'imperial' }) {
  const st = a.strength;
  return (
    <div className="sc-grid">
      <div className="stat accent"><div className="stat-v">{a.avg ?? '—'}</div><div className="stat-l">avg score</div><Delta v={delta(a.avg, b.avg)} /></div>
      <div className="stat"><div className="stat-v">{a.trainingDays}</div><div className="stat-l">training days</div><Delta v={a.trainingDays - b.trainingDays} /></div>
      <div className="stat"><div className="stat-v">{Math.round(a.minutes / 60 * 10) / 10}<small> h</small></div><div className="stat-l">training time</div><Delta v={(a.minutes - b.minutes) / 60} fmt={(n) => (Math.round(n * 10) / 10).toString()} unit=" h" /></div>
      <div className="stat"><div className="stat-v">{fmtDist(a.distanceM, units, 0)}</div><div className="stat-l">distance</div><Delta v={a.distanceM - b.distanceM} fmt={(n) => fmtDist(n, units, 1)} /></div>
      <Link to="/progress" className="stat sc-strength" data-testid="score-strength-signal">
        <div className="stat-v">{st.tracked ? <>{st.up}<small> / {st.tracked}</small></> : '—'}</div>
        <div className="stat-l">movements stronger</div>
        <div className="muted small">{st.tracked ? `vs the period before${st.down ? ` · ${st.down} dipped` : ''}` : 'Log the same movements in both periods to compare'}</div>
      </Link>
    </div>
  );
}
