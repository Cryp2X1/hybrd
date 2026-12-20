import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from './Icon';
import { TrophyArt } from './Trophy';
import { useStore } from '../lib/store';
import { fmtTime, wu, isGpsType } from '../lib/calc';
import { workoutRecords, workoutMilestones, prKind } from '../lib/prs';
import { cooldownFor, COOLDOWN_NOTE } from '../lib/cooldown';
import type { Workout } from '../lib/types';

const CONFETTI = Array.from({ length: 16 }, (_, i) => i);

/**
 * The summary right after a workout is saved: what you did, any personal records you beat (with the old value), honest
 * milestones, and cool-down options. The celebration is a short CSS burst that's skipped with Reduce Motion.
 */
export function PostWorkout({ w, onShare, onDone }: { w: Workout; onShare: () => void; onDone: () => void }) {
  const { data, profile } = useStore();
  const u = profile.units, wU = wu(profile);
  const rec = useMemo(() => workoutRecords(data, w, u, wU), [data, w, u, wU]);
  const ms = useMemo(() => workoutMilestones(data, w, profile), [data, w, profile]);
  const cd = useMemo(() => cooldownFor(w, data.workouts), [w, data.workouts]);
  const [moreFirsts, setMoreFirsts] = useState(false);
  const sets = (w.exercises || []).reduce((a, e) => a + e.sets.length, 0);
  const celebrate = rec.beaten.length > 0 || ms.length > 0;
  const gps = isGpsType(w.type) && !!w.routeId;
  const firsts = moreFirsts ? rec.firsts : rec.firsts.slice(0, 3);
  return (
    <section className={`card pw ${celebrate ? 'pw-celebrate' : ''}`} data-testid="act-saved" aria-labelledby="pw-title">
      {celebrate && <div className="pw-confetti" aria-hidden="true">{CONFETTI.map((i) => <i key={i} style={{ ['--i' as string]: i }} />)}</div>}
      <div className="pw-head">
        <span className="pw-check"><Icon name="check" size={20} /></span>
        <div>
          <h2 id="pw-title">{rec.beaten.length ? (rec.beaten.length === 1 ? 'New personal record' : `${rec.beaten.length} new personal records`) : gps ? 'Activity saved' : 'Workout saved'}</h2>
          <div className="muted small">{w.title} · {fmtTime(w.durationSec)}{sets ? ` · ${sets} set${sets === 1 ? '' : 's'}` : ''}{w.rpe ? ` · RPE ${w.rpe}` : ''}</div>
        </div>
      </div>

      {rec.beaten.length > 0 && <ul className="pw-prs" data-testid="pw-prs">
        {rec.beaten.map((r) => <li key={r.key} className="pw-pr">
          <TrophyArt rarity="epic" size={40} title="Personal record" />
          <div className="pw-pr-main"><div className="pw-pr-k">{prKind(r.key)} PR</div><div className="pw-pr-l">{r.label}</div>{r.prev && <div className="muted small">Was {r.prev}{r.prevDate ? ` · ${new Date(r.prevDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : ''}</div>}</div>
          <div className="pw-pr-v">{r.value}</div>
        </li>)}
      </ul>}

      {ms.length > 0 && <div className="pw-ms" data-testid="pw-milestones">{ms.map((m) => <div key={m.key} className="pw-m"><Icon name={m.key === 'week' ? 'calendar' : m.key === 'dist' ? 'route' : 'flag'} size={18} /><div><b>{m.title}</b><div className="muted small">{m.detail}</div></div></div>)}</div>}

      {rec.firsts.length > 0 && <div className="pw-firsts" data-testid="pw-firsts">
        <div className="pw-sub">Baselines set</div>
        <p className="muted small">First time on the board, so there’s nothing to beat yet. Next time these are your targets.</p>
        <ul>{firsts.map((r) => <li key={r.key}><span>{r.label}</span><b>{r.value}</b></li>)}</ul>
        {rec.firsts.length > 3 && <button className="link" onClick={() => setMoreFirsts(!moreFirsts)}>{moreFirsts ? 'Show fewer' : `+ ${rec.firsts.length - 3} more`}</button>}
      </div>}

      {w.type !== 'rest' && <div className="pw-cool" data-testid="pw-cooldown">
        <div className="pw-sub">Cool down</div>
        <p className="small pw-lead">{cd.lead}</p>
        <div className="pw-opts">{cd.options.map((o) => <Link key={o.id} to={o.to} className="pw-opt" data-testid={`pw-cool-${o.id}`}><Icon name={o.icon} size={20} /><span><b>{o.title}</b><span className="muted small">{o.meta}</span></span><Icon name="chevron" size={16} /></Link>)}</div>
        <p className="muted small pw-note">{COOLDOWN_NOTE}</p>
      </div>}

      <div className="row gap8 pw-actions"><button className="btn y" onClick={onShare} data-testid="act-share-cta"><Icon name="share" size={18} />Share</button><button className="btn ghost" onClick={onDone}>Done</button></div>
    </section>
  );
}

/** On any workout page: the records this workout beat at the time (kept honest: "set here", even if beaten since). */
export function WorkoutPRStrip({ w }: { w: Workout }) {
  const { data, profile } = useStore();
  const rec = useMemo(() => workoutRecords(data, w, profile.units, wu(profile)), [data, w, profile]);
  if (!rec.beaten.length) return null;
  return <div className="pw-strip" data-testid="act-prs" aria-label="Personal records set in this workout">
    {rec.beaten.slice(0, 6).map((r) => <span key={r.key} className="pw-chip"><Icon name="trophy" size={13} />{r.label.replace(' — ', ' · ')} <b>{r.value}</b></span>)}
    {rec.beaten.length > 6 && <span className="pw-chip dim">+{rec.beaten.length - 6} more</span>}
  </div>;
}
