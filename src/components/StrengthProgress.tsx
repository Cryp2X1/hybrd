import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Empty, Segmented } from './ui';
import { Sparkline } from './charts';
import { useStore } from '../lib/store';
import { addDays, todayKey, wu } from '../lib/calc';
import { fmtDelta, fmtMetric, primaryFor, strengthSignal, trainedMovements, trendOf, valueOf, type TrainedMove } from '../lib/overload';

type F = 'all' | 'calisthenics' | 'strength' | 'hyrox';
const inF = (m: TrainedMove, f: F) => f === 'all' || (f === 'calisthenics' ? m.cat === 'calisthenics' || m.cat === 'core' : m.cat === f);

/** Progress › Strength progress: every movement you've logged, its trend and the change over the last 12 weeks. */
export function StrengthProgressCard() {
  const { data, profile } = useStore();
  const wU = wu(profile), u = profile.units;
  const today = todayKey();
  const [f, setF] = useState<F>('all');
  const [all, setAll] = useState(false);
  const moves = useMemo(() => trainedMovements(data.workouts), [data.workouts]);
  const sig = useMemo(() => strengthSignal(data.workouts, addDays(today, -27), today), [data.workouts, today]);
  const list = moves.filter((m) => inF(m, f));
  const shown = all ? list : list.slice(0, 8);
  const since = addDays(today, -83);
  return (
    <Card className="ovl-progress">
      <div className="card-head"><h3>Strength progress</h3><span className="muted small">{moves.length} movement{moves.length === 1 ? '' : 's'}</span></div>
      {moves.length > 0 && <Segmented small value={f} onChange={(v) => { setF(v); setAll(false); }} options={[{ v: 'all', label: 'All' }, { v: 'calisthenics', label: 'Calisthenics' }, { v: 'strength', label: 'Strength' }, { v: 'hyrox', label: 'HYROX' }]} />}
      {sig.tracked > 0 && <p className="ovl-signal" data-testid="strength-signal"><b>{sig.up} of {sig.tracked}</b> movement{sig.tracked === 1 ? '' : 's'} improved vs the previous 4 weeks{sig.same ? `, ${sig.same} held` : ''}{sig.down ? `, ${sig.down} dipped` : ''}.</p>}
      {!moves.length ? <Empty title="Nothing to track yet" icon="progress">Log sets in a calisthenics, strength or HYROX workout and every movement gets its own progress chart. <Link className="link" to="/train/log">Start a workout →</Link></Empty>
        : !list.length ? <p className="muted small">No {f === 'hyrox' ? 'HYROX' : f} movements logged yet.</p>
        : shown.map((m) => {
          const pm = primaryFor(m.exId, m.history)!;
          const vals = m.history.map((p) => valueOf(p, pm.key)).filter((x): x is number => x != null);
          const recent = m.history.filter((p) => p.day >= since);
          const t = trendOf(recent, pm.key);
          const lastV = vals[vals.length - 1];
          return (
            <Link key={m.exId} to={`/train/exercise/${m.exId}`} className="food-row ovl-move" data-testid={`move-${m.exId}`}>
              <div className="fr-main"><div className="fr-name">{m.name}</div><div className="fr-sub">{lastV != null ? `${pm.label} ${fmtMetric(lastV, pm, wU, u)}` : pm.label} · {m.sessions} session{m.sessions === 1 ? '' : 's'}</div></div>
              <Sparkline values={vals.slice(-12)} lower={pm.lower} />
              <span className={`ovl-chip ${t.n > 1 ? (t.improved ? 'up' : t.change === 0 ? '' : 'down') : 'dim'}`}>{t.n > 1 && t.change != null ? fmtDelta(t.change, pm, wU, u) : 'new'}</span>
            </Link>
          );
        })}
      {list.length > 8 && <button className="link" style={{ marginTop: 10 }} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
      {moves.length > 0 && <p className="muted small" style={{ margin: '10px 0 0' }}>Change = first to latest session in the last 12 weeks, on each movement’s main measure (est. 1RM, best set, longest hold or race-distance time). Tap a movement for its full chart.</p>}
    </Card>
  );
}
