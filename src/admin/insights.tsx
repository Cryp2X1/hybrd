// HYBRD Staff › Insights (owner only): where members are (coarse country), age, gender and activities per day.
// Aggregates only — the database RPC admin_audience_insights() checks staff_require(true) and never returns individual rows.
import { useState } from 'react';
import { Icon } from '../components/Icon';
import { activityLabel, countryFlag, countryName, INSIGHT_RANGES, pct, type AudienceInsights, type InsightRange } from '../lib/insights';
import { PageHead, Loading, Empty } from './pages';
import { useAdmin, useLoad } from './AdminApp';
import '../admin-insights.css';

const fmtDay = (d: string, long = false) => {
  const t = Date.parse(d + 'T12:00:00Z');
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-US', long ? { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' } : { month: 'short', day: 'numeric', timeZone: 'UTC' }) : d;
};
const fmtN = (n: number) => n.toLocaleString('en-US');

export function InsightsPage() {
  const { backend } = useAdmin();
  const [days, setDays] = useState<InsightRange>(30);
  const { data: d, err, reload, loading } = useLoad(() => backend.insights(days), [days]);
  const demo = backend.kind === 'demo';
  return (
    <div data-testid="adm-insights" className="ins">
      <PageHead title="Insights" sub="Owner only · where members use HYBRD, their age and gender, and activities per day."
        right={<div className="ins-tools">
          <div className="adm-seg" role="group" aria-label="Date range">
            {INSIGHT_RANGES.map((r) => <button key={r} className={days === r ? 'on' : ''} aria-pressed={days === r} onClick={() => setDays(r)} data-testid={'ins-range-' + r}>{r}d</button>)}
          </div>
          <button className="btn ghost sm" onClick={reload} disabled={loading} data-testid="ins-refresh"><Icon name="refresh" size={15} />Refresh</button>
        </div>} />
      <div className="adm-chips ins-badges">
        <span className="adm-chip y"><Icon name="lock" size={12} />Owners only</span>
        {demo && <span className="adm-chip warn" data-testid="ins-demo-label">Sample data · Admin Demo mode, not real HYBRD stats</span>}
      </div>
      {!d ? <Loading err={err} onRetry={reload} /> : <InsightsBody d={d} stale={!!err} err={err} />}
      <p className="ins-note muted" data-testid="ins-privacy-note"><Icon name="globe" size={14} />Country is a coarse estimate worked out on each member’s device from its time zone (language region if the time zone is unknown). HYBRD stores only the 2-letter country code for this — no IP address and no GPS location. Members who haven’t opened the app since this was added show as “Unknown”.</p>
    </div>
  );
}

function InsightsBody({ d, err, stale }: { d: AudienceInsights; err: string; stale: boolean }) {
  const t = d.totals;
  const kpis = [
    { label: 'Total members', n: fmtN(t.members), sub: 'accounts' },
    { label: `Active in ${d.days}d`, n: fmtN(t.activeInRange), sub: t.members ? pct(t.activeInRange, t.members) + '% of members' : 'opened app or logged' },
    { label: 'Countries reached', n: fmtN(t.countries), sub: t.countryKnown ? fmtN(t.countryKnown) + ' members located' : 'none located yet' },
    { label: 'Avg activities / day', n: t.avgActivitiesPerDay.toLocaleString('en-US', { maximumFractionDigits: 1 }), sub: fmtN(t.activities) + ` in ${d.days} days` },
  ];
  return (
    <>
      {stale && <div className="adm-alert bad" role="alert">{err}</div>}
      <div className="ins-kpis" data-testid="ins-kpis">
        {kpis.map((k) => <div key={k.label} className="ins-kpi"><span className="muted">{k.label}</span><b className="num">{k.n}</b><small className="muted">{k.sub}</small></div>)}
      </div>
      <section className="adm-card" data-testid="ins-daily">
        <div className="adm-card-h"><h2>Activities per day</h2><span className="muted small">{fmtDay(d.from)} – {fmtDay(d.to)}</span></div>
        {t.activities === 0
          ? <Empty icon="train" title="No activities logged in this range yet" sub="Workouts members log and sync will appear here by day." />
          : <DailyChart d={d} />}
        <div className="ins-summary">
          <span><small className="muted">Daily average</small><b className="num">{t.avgActivitiesPerDay.toLocaleString('en-US', { maximumFractionDigits: 1 })}</b></span>
          <span><small className="muted">Peak day</small><b className="num">{d.peakDay ? fmtDay(d.peakDay) : '—'}</b><small className="muted">{d.peakDay ? fmtN(d.peakCount) + ' activities' : ''}</small></span>
          <span><small className="muted">Total</small><b className="num">{fmtN(t.activities)}</b></span>
        </div>
        <h3 className="ins-sub">By activity type</h3>
        {d.types.length === 0 ? <p className="muted small">No activity types in this range.</p> : <BarList rows={d.types.map((x) => ({ key: x.type, label: activityLabel(x.type), value: x.count, sub: fmtN(x.users) + (x.users === 1 ? ' member' : ' members') }))} total={t.activities} />}
      </section>
      <div className="adm-grid2">
        <section className="adm-card" data-testid="ins-countries">
          <div className="adm-card-h"><h2>Countries</h2><span className="muted small">{fmtN(t.countries)} {t.countries === 1 ? 'country' : 'countries'}</span></div>
          {d.countries.length === 0 ? <Empty icon="globe" title="No members yet" /> : <Countries d={d} />}
        </section>
        <div className="ins-stack">
          <section className="adm-card" data-testid="ins-age">
            <div className="adm-card-h"><h2>Age</h2><span className="muted small">{d.age.known ? fmtN(d.age.known) + ' known' : 'none known yet'}{d.age.average != null ? ' · avg ' + d.age.average.toLocaleString('en-US', { maximumFractionDigits: 1 }) : ''}</span></div>
            <BarList rows={d.age.buckets.map((b) => ({ key: b.bucket, label: b.bucket, value: b.count, muted: b.bucket === 'Not set' }))} total={t.members} />
          </section>
          <section className="adm-card" data-testid="ins-gender">
            <div className="adm-card-h"><h2>Gender</h2><span className="muted small">from profile sex (calorie formula)</span></div>
            <Gender d={d} />
          </section>
        </div>
      </div>
    </>
  );
}

function DailyChart({ d }: { d: AudienceInsights }) {
  const [hover, setHover] = useState<number | null>(null);
  const s = d.daily;
  const max = Math.max(1, ...s.map((p) => p.activities));
  const W = 720, H = 220, padL = 34, padB = 26, padT = 12;
  const iw = W - padL - 8, ih = H - padT - padB;
  const bw = iw / Math.max(1, s.length);
  const labelEvery = s.length > 30 ? 14 : s.length > 14 ? 3 : s.length > 7 ? 2 : 1;
  const ticks = [0, 0.5, 1].map((f) => Math.round(max * f));
  const hp = hover != null ? s[hover] : null;
  return (
    <div className="ins-chart" onPointerLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Activities per day for the last ${d.days} days`} preserveAspectRatio="none">
        {ticks.map((v, i) => { const y = padT + ih - (v / max) * ih; return <g key={i}><line x1={padL} x2={W - 8} y1={y} y2={y} className="ins-grid" /><text x={padL - 6} y={y + 4} textAnchor="end" className="ins-axis">{v}</text></g>; })}
        {s.map((p, i) => {
          const h = (p.activities / max) * ih;
          const x = padL + i * bw;
          return (
            <g key={p.day}>
              <rect x={x + bw * 0.15} y={padT + ih - h} width={Math.max(1, bw * 0.7)} height={h} rx={Math.min(4, bw * 0.25)} className={'ins-bar' + (hover === i ? ' on' : '') + (p.day === d.peakDay ? ' peak' : '')} />
              <rect x={x} y={padT} width={bw} height={ih} className="ins-hit" tabIndex={0} role="button"
                aria-label={`${fmtDay(p.day, true)}: ${p.activities} activities, ${p.activeUsers} active members`}
                onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
              {(i % labelEvery === 0 || i === s.length - 1) && !(s.length > 14 && i !== s.length - 1 && s.length - 1 - i < labelEvery) && <text x={x + bw / 2} y={H - 8} textAnchor="middle" className="ins-axis">{fmtDay(p.day)}</text>}
            </g>
          );
        })}
      </svg>
      {hp && hover != null && (
        <div className="ins-tip" role="status" data-testid="ins-tip" style={{ left: `${Math.min(88, Math.max(12, ((padL + (hover + 0.5) * bw) / W) * 100))}%` }}>
          <b>{fmtDay(hp.day, true)}</b>
          <span><i className="ins-dot" />{fmtN(hp.activities)} {hp.activities === 1 ? 'activity' : 'activities'}</span>
          <span><i className="ins-dot alt" />{fmtN(hp.activeUsers)} active {hp.activeUsers === 1 ? 'member' : 'members'}</span>
        </div>
      )}
      <p className="muted small ins-hint">Hover, tap or focus a bar for that day’s details.</p>
    </div>
  );
}

function BarList({ rows, total }: { rows: { key: string; label: string; value: number; sub?: string; muted?: boolean }[]; total: number }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="ins-bars">
      {rows.map((r) => (
        <div key={r.key} className={'ins-row' + (r.muted ? ' mut' : '')}>
          <span className="ins-row-l">{r.label}</span>
          <span className="ins-track" aria-hidden="true"><span className="ins-fill" style={{ width: (r.value / max) * 100 + '%' }} /></span>
          <span className="ins-row-v num">{fmtN(r.value)}</span>
          <span className={'ins-row-p num muted' + (r.sub ? ' sub' : '')}>{r.sub || pct(r.value, total) + '%'}</span>
        </div>
      ))}
    </div>
  );
}

function Countries({ d }: { d: AudienceInsights }) {
  const total = d.totals.members;
  const max = Math.max(1, ...d.countries.map((c) => c.users));
  return (
    <div className="ins-countries">
      <div className="ins-ctable" role="table" aria-label="Members by country">
        <div className="ins-ctr head" role="row"><span role="columnheader">Country</span><span role="columnheader" /><span role="columnheader" className="r">Members</span><span role="columnheader" className="r">Active</span><span role="columnheader" className="r">Share</span></div>
        {d.countries.map((c) => (
          <div key={c.code} className={'ins-ctr' + (c.code === 'Unknown' ? ' mut' : '')} role="row" data-testid={'ins-country-' + c.code}>
            <span className="ins-cname" role="cell"><span className="ins-flag" aria-hidden="true">{countryFlag(c.code === 'Unknown' ? null : c.code)}</span><span className="ins-cname-t"><b>{countryName(c.code)}</b>{c.code !== 'Unknown' && <small className="muted">{c.code}</small>}</span></span>
            <span className="ins-track" role="cell" aria-hidden="true"><span className="ins-fill" style={{ width: (c.users / max) * 100 + '%' }} /></span>
            <span className="r num" role="cell">{fmtN(c.users)}</span>
            <span className="r num muted" role="cell">{fmtN(c.activeUsers)}</span>
            <span className="r num muted" role="cell">{pct(c.users, total)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const G_CLASS = ['g1', 'g2', 'g3', 'g4'];
function Gender({ d }: { d: AudienceInsights }) {
  const total = d.gender.reduce((a, g) => a + g.count, 0);
  return (
    <div className="ins-gender">
      <div className="ins-seg-bar" role="img" aria-label={d.gender.map((g) => `${g.label} ${pct(g.count, total)}%`).join(', ')}>
        {total > 0 && d.gender.map((g, i) => g.count > 0 && <span key={g.label} className={G_CLASS[i]} style={{ width: (g.count / total) * 100 + '%' }} />)}
      </div>
      <div className="ins-glist">
        {d.gender.map((g, i) => <div key={g.label} className="ins-grow"><i className={'ins-dot ' + G_CLASS[i]} /><span>{g.label}</span><b className="num">{fmtN(g.count)}</b><span className="num muted">{pct(g.count, total)}%</span></div>)}
      </div>
    </div>
  );
}
