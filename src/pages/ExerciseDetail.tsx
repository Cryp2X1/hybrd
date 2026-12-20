import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { exById } from '../data/exercises';
import { Page, Card, Pill, Empty, Segmented } from '../components/ui';
import { TrendChart } from '../components/charts';
import { Icon } from '../components/Icon';
import { useStore } from '../lib/store';
import { fmtW, fmtTime, wu, fmtShort, todayKey } from '../lib/calc';
import { fmtDelta, fmtMetric, inRange, metricsFor, movementHistory, RANGES, trendOf, valueOf, type MetricKey, type RangeKey } from '../lib/overload';

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export default function ExerciseDetail() {
  const { id = '' } = useParams();
  const e = exById(id);
  const { data, profile } = useStore();
  const wU = wu(profile), u = profile.units;
  const metrics = useMemo(() => metricsFor(id), [id]);
  const allHist = useMemo(() => movementHistory(data.workouts, id), [data.workouts, id]);
  const [mk, setMk] = useState<MetricKey | ''>('');
  const [range, setRange] = useState<RangeKey>('all');
  const [showAll, setShowAll] = useState(false);
  if (!e) return <Page title="Not found" back="/train?tab=library"><Empty title="Exercise not found" /></Page>;
  // Only offer metrics this movement actually has data for (e.g. "Added load" only once you've used a vest).
  const avail = metrics.filter((m) => allHist.some((p) => valueOf(p, m.key) != null));
  const metric = avail.find((m) => m.key === mk) || avail[0];
  const pts = metric ? inRange(allHist, range, todayKey()).filter((p) => valueOf(p, metric.key) != null) : [];
  const tr = metric ? trendOf(pts, metric.key) : null;
  const allBest = metric ? trendOf(allHist, metric.key).best : undefined;
  const fmt = (v: number) => (metric ? fmtMetric(v, metric, wU, u) : String(v));
  const estUsed = metric?.key === 'race' && pts.some((p) => p.raceEst);
  const hist = [...allHist].reverse();
  const shown = showAll ? hist : hist.slice(0, 8);
  const setsText = (wid: string) => {
    const w = data.workouts.find((x) => x.id === wid);
    const sets = (w?.exercises || []).filter((x) => x.exId === id).flatMap((x) => x.sets);
    const simSec = allHist.find((p) => p.wid === wid)?.sim;
    if (!sets.length && simSec) return `Sim split ${fmtTime(simSec)}`;
    return sets.map((s) => s.weightKg && s.reps ? `${fmtW(s.weightKg, wU)}×${s.reps}` : s.reps ? `${s.reps}${s.weightKg ? ' +' + fmtW(s.weightKg, wU) : ''}` : s.timeSec && s.distanceM ? `${fmtShort(s.distanceM, u)} in ${fmtTime(s.timeSec)}${s.weightKg ? ' @ ' + fmtW(s.weightKg, wU) : ''}` : s.timeSec ? fmtTime(s.timeSec) : s.distanceM ? `${fmtShort(s.distanceM, u)}${s.weightKg ? ' @ ' + fmtW(s.weightKg, wU) : ''}` : '').filter(Boolean).join(' · ');
  };

  return (
    <Page title={e.name} kicker={`${e.cat} · ${e.level}`} back>
      <Card className="hero">
        <div className="row wrap" style={{ marginBottom: 10 }}><Pill tone="yellow">{e.muscles}</Pill><Pill>{e.equipment}</Pill></div>
        <h3 style={{ marginBottom: 10 }}>Coaching cues</h3>
        <ol className="cues">{e.cues.map((c) => <li key={c}>{c}</li>)}</ol>
      </Card>
      {(e.easier || e.harder) && <div className="grid2">
        {e.easier && <div className="stat"><div className="stat-l">Easier</div><div style={{ marginTop: 6, fontWeight: 700 }}>{e.easier}</div></div>}
        {e.harder && <div className="stat"><div className="stat-l">Harder</div><div style={{ marginTop: 6, fontWeight: 700 }}>{e.harder}</div></div>}
      </div>}
      {metrics.length > 0 && <Card className="ovl-card">
        <div className="card-head"><h3>Progress</h3>{allHist.length > 1 && <Segmented small value={range} onChange={setRange} options={RANGES.map((r) => ({ v: r.v, label: r.label }))} />}</div>
        {!metric ? <Empty title="No progress yet" icon="progress">Log {e.name.toLowerCase()} with reps, weight or time and your trend shows up here. <Link className="link" to={`/train/log?ex=${e.id}`}>Log it →</Link></Empty> : <>
          {avail.length > 1 && <div className="chips ovl-metrics" role="group" aria-label="Measure">{avail.map((m) => <button key={m.key} className={`chip ${m.key === metric.key ? 'on' : ''}`} aria-pressed={m.key === metric.key} onClick={() => setMk(m.key)}>{m.label}</button>)}</div>}
          <div className="grid3 ovl-stats">
            <div className="stat accent"><div className="stat-v">{tr?.lastV != null ? fmt(tr.lastV) : '—'}</div><div className="stat-l">latest{tr?.last ? ' · ' + shortDate(tr.last.date) : ''}</div></div>
            <div className="stat"><div className="stat-v">{allBest ? fmt(valueOf(allBest, metric.key)!) : '—'}</div><div className="stat-l">all-time best{allBest ? ' · ' + shortDate(allBest.date) : ''}</div></div>
            <div className="stat"><div className={`stat-v ${tr?.improved ? 'ovl-up' : ''}`}>{tr && tr.n > 1 && tr.change != null ? fmtDelta(tr.change, metric, wU, u) : '—'}</div><div className="stat-l">{tr && tr.n > 1 ? `since ${shortDate(tr.first!.date)}${tr.pct != null && Math.abs(tr.pct) >= 0.5 ? ` · ${tr.pct > 0 ? '+' : '−'}${Math.abs(Math.round(tr.pct))}%` : ''}` : 'change'}</div></div>
          </div>
          <TrendChart label={`${e.name} ${metric.label}`} fmt={fmt} lower={metric.lower}
            points={pts.map((p) => ({ x: new Date(p.date).getTime(), y: valueOf(p, metric.key)!, label: shortDate(p.date), sub: metric.key === 'race' && p.raceEst ? 'est. from a shorter piece' : p.title }))}
            bestIdx={tr?.best ? pts.indexOf(tr.best) : undefined} />
          <p className="muted small ovl-help">{metric.help}{metric.lower ? ' Lower is better, so the chart is flipped: up means faster.' : ''}{estUsed ? ' Points marked “est.” are scaled from a shorter timed piece.' : ''}</p>
        </>}
      </Card>}
      <Card>
        <div className="card-head"><h3>Your history</h3><Link to={`/train/log?ex=${e.id}`}>Log it →</Link></div>
        {shown.length ? shown.map((p) => {
          const isBest = !!(metric && allBest && allBest.wid === p.wid && allHist.length > 1);
          return <Link key={p.wid} to={`/train/workout/${p.wid}`} className="food-row ovl-row"><div className="fr-main"><div className="fr-name">{new Date(p.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}{isBest && <span className="pr-chip" title={`All-time best ${metric!.label.toLowerCase()}`}><Icon name="trophy" size={12} />Best</span>}</div><div className="fr-sub">{p.title}</div></div><div className="fr-k small ovl-sets">{setsText(p.wid)}</div></Link>;
        }) : <p className="muted small">Not logged yet.</p>}
        {hist.length > 8 && <button className="link" style={{ marginTop: 10 }} onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : `Show all ${hist.length} sessions`}</button>}
      </Card>
      <p className="muted small">Stop if you feel sharp pain. These cues are general guidance, not individual coaching.</p>
    </Page>
  );
}
