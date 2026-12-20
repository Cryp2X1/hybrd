import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export function ScoreRing({ score, size = 200, label, sub, display, numSize }: { score: number | null; size?: number; label?: string; sub?: ReactNode; display?: ReactNode; numSize?: number }) {
  const r = 84, C = 2 * Math.PI * r, v = score ?? 0;
  const ticks = Array.from({ length: 40 }, (_, i) => i);
  return (
    <div className="score-ring" style={{ width: size, height: size }}>
      <svg viewBox="0 0 200 200" width={size} height={size}>
        <defs>
          <linearGradient id="sr-g" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="var(--yc2)" /><stop offset="1" stopColor="var(--yc)" /></linearGradient>
        </defs>
        {ticks.map((i) => {
          const a = (i / 40) * Math.PI * 2 - Math.PI / 2;
          return <line key={i} x1={100 + Math.cos(a) * 97} y1={100 + Math.sin(a) * 97} x2={100 + Math.cos(a) * 93} y2={100 + Math.sin(a) * 93} stroke={i / 40 < v / 100 ? 'var(--yc)' : 'var(--line2)'} strokeWidth="2" />;
        })}
        <circle cx="100" cy="100" r={r} fill="none" stroke="var(--track)" strokeWidth="12" />
        <circle cx="100" cy="100" r={r} fill="none" stroke="url(#sr-g)" strokeWidth="12" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - v / 100)} transform="rotate(-90 100 100)" style={{ transition: 'stroke-dashoffset .8s ease' }} />
      </svg>
      <div className="sr-center">
        <div className="sr-num" style={numSize ? { fontSize: numSize } : undefined}>{display ?? score ?? '—'}</div>
        {label && <div className="sr-label">{label}</div>}
        {sub && <div className="sr-sub">{sub}</div>}
      </div>
    </div>
  );
}

export function PillarBar({ label, score, detail, onClick }: { label: string; score: number | null; detail?: string; onClick?: () => void }) {
  return (
    <button className="pillar" onClick={onClick}>
      <div className="pillar-top"><span>{label}</span><b>{score ?? '—'}</b></div>
      <div className="pillar-track"><div className="pillar-fill" style={{ width: `${score ?? 0}%` }} /></div>
      {detail && <div className="pillar-detail">{detail}</div>}
    </button>
  );
}

export function BarChart({ data, height = 140, unit = '', highlightLast = true, fmt, goal }: { data: { label: string; value: number }[]; height?: number; unit?: string; highlightLast?: boolean; fmt?: (v: number) => string; goal?: number }) {
  const max = Math.max(1, goal ? goal * 1.1 : 0, ...data.map((d) => d.value));
  const w = 100 / Math.max(1, data.length);
  return (
    <div className="chart">
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" width="100%" height={height} role="img" aria-label="bar chart">
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2="100" y1={height - 18 - g * (height - 30)} y2={height - 18 - g * (height - 30)} stroke="var(--line)" strokeWidth="0.3" vectorEffect="non-scaling-stroke" />)}
        {data.map((d, i) => {
          const h = (d.value / max) * (height - 30);
          return <rect key={i} x={i * w + w * 0.18} width={w * 0.64} y={height - 18 - h} height={Math.max(h, d.value ? 1.5 : 0.6)} rx="1" fill={goal ? (d.value >= goal ? 'var(--yc)' : d.value ? '#8a8a8a' : 'var(--line2)') : highlightLast && i === data.length - 1 ? 'var(--yc)' : d.value ? 'var(--bar-hi)' : 'var(--line2)'} />;
        })}
        {goal ? <line x1="0" x2="100" y1={height - 18 - (goal / max) * (height - 30)} y2={height - 18 - (goal / max) * (height - 30)} stroke="var(--yc)" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" /> : null}
      </svg>
      <div className="chart-labels">{data.map((d, i) => <span key={i} style={{ width: `${w}%` }}>{d.label}</span>)}</div>
      <div className="chart-max">{fmt ? fmt(max) : Math.round(max)}{unit}</div>
    </div>
  );
}

export function LineChart({ data, height = 140, min, max, fmt }: { data: { label: string; value: number | null }[]; height?: number; min?: number; max?: number; fmt?: (v: number) => string }) {
  const vals = data.map((d) => d.value).filter((v): v is number => v != null);
  if (vals.length < 2) return <div className="chart-empty muted">Not enough data yet — keep logging.</div>;
  const lo = min ?? Math.min(...vals), hi = max ?? Math.max(...vals);
  const span = hi - lo || 1;
  const pts = data.map((d, i) => d.value == null ? null : [ (i / (data.length - 1)) * 100, 8 + (1 - (d.value - lo) / span) * (height - 26) ] as [number, number]);
  const path = pts.reduce((acc, p, i) => (p ? acc + `${acc && pts[i - 1] ? 'L' : 'M'}${p[0].toFixed(2)},${p[1].toFixed(2)}` : acc), '');
  const last = [...pts].reverse().find(Boolean)!;
  const firstIdx = pts.findIndex(Boolean);
  const area = `${path}L${last[0]},${height - 18}L${pts[firstIdx]![0]},${height - 18}Z`;
  return (
    <div className="chart">
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" width="100%" height={height} role="img" aria-label="line chart">
        <defs><linearGradient id="lc-g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--yc)" stopOpacity=".35" /><stop offset="1" stopColor="var(--yc)" stopOpacity="0" /></linearGradient></defs>
        <path d={area} fill="url(#lc-g)" />
        <path d={path} fill="none" stroke="var(--yc)" strokeWidth="2.2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <div className="chart-labels spread"><span>{data[0].label}</span><span>{data[data.length - 1].label}</span></div>
      <div className="chart-max">{fmt ? fmt(hi) : Math.round(hi)}</div>
    </div>
  );
}

export function MacroBar({ label, value, target, unit = 'g', color }: { label: string; value: number; target: number; unit?: string; color?: string }) {
  const pct = Math.min(100, (value / Math.max(1, target)) * 100);
  return (
    <div className="macro">
      <div className="macro-top"><span>{label}</span><span className="mono">{Math.round(value)} / {Math.round(target)}{unit}</span></div>
      <div className="pillar-track"><div className="pillar-fill" style={{ width: `${pct}%`, background: color }} /></div>
    </div>
  );
}

function useWidth<T extends HTMLElement>(fallback = 320) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const set = () => setW(Math.max(120, Math.round(el.getBoundingClientRect().width)));
    set();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(set); ro.observe(el); return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export interface TrendPoint { x: number; y: number; label: string; sub?: string }
/**
 * Time-scaled trend line with real dots (x = date, so gaps between sessions show as gaps). Tap or hover to read a point;
 * arrow keys step through points. lower = smaller is better (times): the axis flips so "up" always means better.
 */
export function TrendChart({ points, fmt, lower, height = 170, label, bestIdx }: { points: TrendPoint[]; fmt: (v: number) => string; lower?: boolean; height?: number; label: string; bestIdx?: number }) {
  const gid = 'tc' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const [ref, W] = useWidth<HTMLDivElement>();
  const [sel, setSel] = useState<number | null>(null);
  if (points.length < 2) return <div ref={ref} className="chart-empty muted">{points.length ? 'One session so far — log it again to see a trend.' : 'Not enough data yet — keep logging.'}</div>;
  const padL = 8, padR = 8, top = 14, bottom = 22;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), xr = x1 - x0 || 1;
  let lo = Math.min(...ys), hi = Math.max(...ys);
  const padY = (hi - lo) * 0.12 || Math.max(1, hi * 0.05); lo -= padY; hi += padY;
  const yr = hi - lo || 1;
  const X = (x: number) => padL + ((x - x0) / xr) * (W - padL - padR);
  const Y = (y: number) => { const t = (y - lo) / yr; return top + (lower ? t : 1 - t) * (height - top - bottom); };
  const pts = points.map((p) => [X(p.x), Y(p.y)] as const);
  const path = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('');
  const area = path + 'L' + pts[pts.length - 1][0].toFixed(1) + ',' + (height - bottom) + 'L' + pts[0][0].toFixed(1) + ',' + (height - bottom) + 'Z';
  const cur = sel ?? points.length - 1;
  const pick = (clientX: number) => { const r = ref.current?.getBoundingClientRect(); if (!r) return; const x = clientX - r.left; let bi = 0; pts.forEach((p, i) => { if (Math.abs(p[0] - x) < Math.abs(pts[bi][0] - x)) bi = i; }); setSel(bi); };
  const first = points[0], last = points[points.length - 1];
  const aria = `${label}: ${points.length} sessions, from ${fmt(first.y)} on ${first.label} to ${fmt(last.y)} on ${last.label}.`;
  return (
    <div className="trend" ref={ref}>
      <div className="trend-read" aria-live="polite"><b>{fmt(points[cur].y)}</b><span className="muted small">{points[cur].label}{points[cur].sub ? ' · ' + points[cur].sub : ''}{bestIdx === cur ? ' · best' : ''}</span></div>
      <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} role="img" aria-label={aria} tabIndex={0}
        onPointerMove={(e) => pick(e.clientX)} onPointerDown={(e) => pick(e.clientX)}
        onKeyDown={(e) => { if (e.key === 'ArrowLeft') { e.preventDefault(); setSel(Math.max(0, cur - 1)); } if (e.key === 'ArrowRight') { e.preventDefault(); setSel(Math.min(points.length - 1, cur + 1)); } }}>
        <defs><linearGradient id={gid} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--yc)" stopOpacity=".28" /><stop offset="1" stopColor="var(--yc)" stopOpacity="0" /></linearGradient></defs>
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1={padL} x2={W - padR} y1={top + g * (height - top - bottom)} y2={top + g * (height - top - bottom)} stroke="var(--line)" strokeWidth="1" />)}
        <path d={area} fill={`url(#${gid})`} />
        <path d={path} fill="none" stroke="var(--yc)" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
        <line x1={pts[cur][0]} x2={pts[cur][0]} y1={top - 6} y2={height - bottom} stroke="var(--line3)" strokeWidth="1" strokeDasharray="3 3" />
        {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={i === cur ? 5.5 : bestIdx === i ? 4.5 : 3.2} fill={i === cur || bestIdx === i ? 'var(--yc)' : 'var(--card)'} stroke="var(--yc)" strokeWidth="2" />)}
      </svg>
      <div className="chart-labels spread"><span>{first.label}</span><span>{last.label}</span></div>
    </div>
  );
}

/** Tiny inline trend for list rows (decorative: the row text carries the numbers). */
export function Sparkline({ values, lower, width = 72, height = 24 }: { values: number[]; lower?: boolean; width?: number; height?: number }) {
  if (values.length < 2) return <svg width={width} height={height} aria-hidden="true" />;
  const lo = Math.min(...values), hi = Math.max(...values), r = hi - lo || 1;
  const pts = values.map((v, i) => [2 + (i / (values.length - 1)) * (width - 4), 3 + (lower ? (v - lo) / r : 1 - (v - lo) / r) * (height - 6)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('');
  const l = pts[pts.length - 1];
  return <svg className="spark" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true"><path d={d} fill="none" stroke="var(--yc)" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" /><circle cx={l[0]} cy={l[1]} r="2.6" fill="var(--yc)" /></svg>;
}
