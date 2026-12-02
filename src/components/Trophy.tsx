import { useId } from 'react';
import { iconPath } from './Icon';
import { rarityLabel, type Rarity } from '../lib/challenges';

/**
 * Bespoke HYBRD trophy artwork — one crafted SVG per rarity (no emoji). Same cup silhouette so a collection reads as a
 * set, but every tier has its own crest, metal and ornament:
 *   Common     bronze cup, brushed-steel ring medallion
 *   Rare       silver cup on a cobalt hex crest with three stars
 *   Epic       gold cup over a solar burst with laurels
 *   Legendary  obsidian cup + shield with HYBRD electric edges, wings and bolts
 *   Mythic     prismatic crowned cup on an apex halo with rays and the H chevron
 * `locked` draws a theme-aware silhouette (uses CSS vars, so it sits right in Dark and Light).
 */
export function TrophyArt({ rarity, glyph = 'trophy', size = 96, locked = false, title }: { rarity: Rarity; glyph?: string; size?: number; locked?: boolean; title?: string }) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, '');
  const id = (s: string) => `t${raw}${s}`;
  const u = (s: string) => `url(#${id(s)})`;
  const M = METALS[rarity];
  const metal = locked ? 'var(--trophy-sil)' : u('metal');
  const rim = locked ? 'var(--trophy-sil2)' : M.rim;
  const label = title || `${rarityLabel(rarity)} trophy${locked ? ' (locked)' : ''}`;
  return (
    <svg className={`trophy-art r-${rarity} ${locked ? 'locked' : ''}`} width={size} height={size * 7 / 6} viewBox="0 0 120 140" role="img" aria-label={label}>
      <defs>
        <linearGradient id={id('metal')} x1="0" y1="0" x2="1" y2="1">{M.metal.map((c, i) => <stop key={i} offset={i / (M.metal.length - 1)} stopColor={c} />)}</linearGradient>
        <linearGradient id={id('shine')} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".45" stopColor="#fff" stopOpacity=".55" /><stop offset=".6" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <linearGradient id={id('crest')} x1="0" y1="0" x2="0" y2="1">{M.crest.map((c, i) => <stop key={i} offset={i / (M.crest.length - 1)} stopColor={c} />)}</linearGradient>
        <linearGradient id={id('prism')} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ff4fd8" /><stop offset=".25" stopColor="#8b5cf6" /><stop offset=".5" stopColor="#22d3ee" /><stop offset=".75" stopColor="#d9ff3f" /><stop offset="1" stopColor="#FFE600" /></linearGradient>
        <radialGradient id={id('glow')} cx=".5" cy=".45" r=".55"><stop offset="0" stopColor={M.glow} stopOpacity=".55" /><stop offset="1" stopColor={M.glow} stopOpacity="0" /></radialGradient>
        <pattern id={id('brush')} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(-20)"><path d="M0 1h4" stroke="#fff" strokeOpacity=".18" strokeWidth=".6" /></pattern>
        <filter id={id('blur')} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.2" /></filter>
      </defs>

      {!locked && <circle cx="60" cy="60" r="58" fill={u('glow')} />}
      <Backdrop rarity={rarity} locked={locked} u={u} />

      {/* Handles */}
      <path d="M36 32H25c-3 0-4 2-3.6 5 1.4 10 7 17 15.6 19.5M84 32h11c3 0 4 2 3.6 5-1.4 10-7 17-15.6 19.5" fill="none" stroke={rim} strokeWidth="5" strokeLinecap="round" />
      {/* Cup */}
      <path d="M34 26h52v16c0 19-11.6 33-26 35-14.4-2-26-16-26-35z" fill={metal} stroke={rim} strokeWidth="1.6" />
      {!locked && rarity === 'common' && <path d="M34 26h52v16c0 19-11.6 33-26 35-14.4-2-26-16-26-35z" fill={u('brush')} />}
      {!locked && <path d="M40 30h10c-1 16 2 28 8 38-11-4-18-15-18-30z" fill={u('shine')} opacity=".8" />}
      <rect x="31" y="22" width="58" height="7" rx="3.5" fill={metal} stroke={rim} strokeWidth="1.4" />
      {/* Stem & base */}
      <path d="M54 77h12l-2 10h-8z" fill={metal} stroke={rim} strokeWidth="1.2" />
      <path d="M44 87h32l4 11H40z" fill={metal} stroke={rim} strokeWidth="1.4" />
      <rect x="32" y="98" width="56" height="12" rx="3" fill={locked ? 'var(--trophy-sil2)' : M.plinth} stroke={rim} strokeWidth="1.2" />
      {!locked && <rect x="44" y="102" width="32" height="4" rx="2" fill={M.plate} opacity=".9" />}
      {/* Emblem */}
      <circle cx="60" cy="47" r="13.5" fill={locked ? 'var(--trophy-sil2)' : M.emblemBg} stroke={rim} strokeWidth="1.4" />
      {locked
        ? <path d="M54.5 46.5h11v8h-11zM56.8 46.5v-2.6a3.2 3.2 0 0 1 6.4 0v2.6" fill="none" stroke="var(--trophy-sil)" strokeWidth="2" strokeLinejoin="round" />
        : <g transform="translate(51.6 38.6) scale(.7)"><path d={iconPath(glyph)} fill="none" stroke={M.emblemFg} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></g>}
      {rarity === 'mythic' && <Crown locked={locked} u={u} />}
    </svg>
  );
}

const METALS: Record<Rarity, { metal: string[]; rim: string; crest: string[]; glow: string; plinth: string; plate: string; emblemBg: string; emblemFg: string }> = {
  common: { metal: ['#f3c597', '#c27a43', '#8a4f25', '#d79a63'], rim: '#6b3c1c', crest: ['#d7dbe0', '#8d949c'], glow: '#d08a4c', plinth: '#3a3d42', plate: '#b9bec5', emblemBg: '#5a3218', emblemFg: '#ffe3c4' },
  rare: { metal: ['#ffffff', '#cfd6df', '#8e99a8', '#e8edf3'], rim: '#4b5563', crest: ['#3b82f6', '#1e3a8a'], glow: '#3b82f6', plinth: '#1e2a4a', plate: '#c7d2fe', emblemBg: '#1e3a8a', emblemFg: '#e0ecff' },
  epic: { metal: ['#fff6b0', '#ffd23f', '#e09a00', '#ffe680'], rim: '#8a5a00', crest: ['#ffcf33', '#ff8a00'], glow: '#ffb800', plinth: '#3d2a00', plate: '#ffe27a', emblemBg: '#7a4a00', emblemFg: '#fff6c8' },
  legendary: { metal: ['#3a3a44', '#111116', '#050507', '#2a2a33'], rim: '#FFE600', crest: ['#1a1a20', '#050507'], glow: '#FFE600', plinth: '#0a0a0c', plate: '#FFE600', emblemBg: '#050507', emblemFg: '#FFE600' },
  mythic: { metal: ['#ffd9f6', '#b9a6ff', '#7ee8fa', '#f4ff9a', '#fff3a6'], rim: '#6d28d9', crest: ['#2a1250', '#0b0620'], glow: '#c084fc', plinth: '#1a0b33', plate: '#f0abfc', emblemBg: '#2a1250', emblemFg: '#ffffff' },
};

function Backdrop({ rarity, locked, u }: { rarity: Rarity; locked: boolean; u: (s: string) => string }) {
  const sil = 'var(--trophy-sil)', sil2 = 'var(--trophy-sil2)';
  if (rarity === 'common') return <g opacity={locked ? 0.5 : 1}>
    <circle cx="60" cy="62" r="48" fill="none" stroke={locked ? sil2 : u('crest')} strokeWidth="5" />
    <circle cx="60" cy="62" r="42" fill="none" stroke={locked ? sil2 : '#8d949c'} strokeOpacity=".5" strokeWidth="1" strokeDasharray="2 3" />
  </g>;
  if (rarity === 'rare') {
    const hex = Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 6 + (i * Math.PI) / 3; return `${60 + 52 * Math.cos(a)},${62 + 52 * Math.sin(a)}`; }).join(' ');
    return <g opacity={locked ? 0.5 : 1}>
      <polygon points={hex} fill={locked ? sil2 : u('crest')} stroke={locked ? sil : '#dbe4ee'} strokeWidth="2.5" strokeLinejoin="round" />
      {[[40, 14], [60, 8], [80, 14]].map(([x, y], i) => <path key={i} d={star(x, y, i === 1 ? 5.2 : 4)} fill={locked ? sil : '#eef3f9'} stroke={locked ? 'none' : '#1e3a8a'} strokeWidth=".9" strokeLinejoin="round" />)}
    </g>;
  }
  if (rarity === 'epic') return <g opacity={locked ? 0.5 : 1}>
    {Array.from({ length: 16 }, (_, i) => { const a = (i * Math.PI) / 8, b = a + 0.12, c = a - 0.12; return <path key={i} d={`M60 58L${60 + 58 * Math.cos(b)} ${58 + 58 * Math.sin(b)}L${60 + 58 * Math.cos(c)} ${58 + 58 * Math.sin(c)}z`} fill={locked ? sil2 : u('crest')} opacity={i % 2 ? 0.28 : 0.6} />; })}
    <circle cx="60" cy="62" r="40" fill="none" stroke={locked ? sil2 : '#ffd23f'} strokeOpacity=".55" strokeWidth="1.2" />
    <Laurel side={-1} color={locked ? sil : '#9a6200'} edge={locked ? undefined : '#ffe27a'} /><Laurel side={1} color={locked ? sil : '#9a6200'} edge={locked ? undefined : '#ffe27a'} />
  </g>;
  if (rarity === 'legendary') return <g opacity={locked ? 0.55 : 1}>
    {['M14 40c10-2 18-8 22-16-2 12-8 22-18 28 6 0 12-2 16-6-3 9-9 15-17 18 5 1 10 0 14-3-4 7-10 11-17 12', 'M106 40c-10-2-18-8-22-16 2 12 8 22 18 28-6 0-12-2-16-6 3 9 9 15 17 18-5 1-10 0-14-3 4 7 10 11 17 12'].map((d, i) => <g key={i}>{!locked && <path d={d} fill="none" stroke="#0a0a0a" strokeOpacity=".8" strokeWidth="4.6" strokeLinecap="round" />}<path d={d} fill="none" stroke={locked ? sil : '#FFE600'} strokeWidth="2.4" strokeLinecap="round" /></g>)}
    <path d="M60 6l40 14v34c0 30-18 50-40 60-22-10-40-30-40-60V20z" fill={locked ? sil2 : u('crest')} stroke={locked ? sil : '#FFE600'} strokeWidth="2.6" strokeLinejoin="round" />
    {!locked && <path d="M60 6l40 14v34c0 30-18 50-40 60-22-10-40-30-40-60V20z" fill="none" stroke="#FFE600" strokeWidth="5" opacity=".35" filter={`${u('blur')}`} />}
    <path d="M60 12l34 12v30c0 26-15 43-34 52-19-9-34-26-34-52V24z" fill="none" stroke={locked ? sil : '#FFE600'} strokeOpacity=".35" strokeWidth="1" />
    {[[20, 92], [100, 92]].map(([x, y], i) => <path key={i} d={`M${x} ${y - 10}l-4 8h5l-3 8 7-10h-5l3-6z`} fill={locked ? sil : '#FFE600'} stroke={locked ? 'none' : '#0a0a0a'} strokeWidth="1" strokeLinejoin="round" />)}
  </g>;
  // mythic
  return <g opacity={locked ? 0.55 : 1}>
    {Array.from({ length: 24 }, (_, i) => { const a = (i * Math.PI) / 12; const L = i % 2 ? 50 : 60; return <path key={i} d={`M60 60L${60 + L * Math.cos(a + 0.07)} ${60 + L * Math.sin(a + 0.07)}L${60 + L * Math.cos(a - 0.07)} ${60 + L * Math.sin(a - 0.07)}z`} fill={locked ? sil2 : u('prism')} opacity={i % 2 ? 0.35 : 0.6} />; })}
    <circle cx="60" cy="60" r="47" fill={locked ? sil2 : u('crest')} stroke={locked ? sil : u('prism')} strokeWidth="4" />
    <circle cx="60" cy="60" r="41" fill="none" stroke={locked ? sil : u('prism')} strokeOpacity=".5" strokeWidth="1" />
    {/* Apex chevron + H */}
    {!locked && <path d="M40 120l20-12 20 12M54 124v10M66 124v10M54 129h12" fill="none" stroke="#2a1250" strokeOpacity=".75" strokeWidth="5.6" strokeLinecap="round" strokeLinejoin="round" />}
    <path d="M40 120l20-12 20 12" fill="none" stroke={locked ? sil : u('prism')} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M54 124v10M66 124v10M54 129h12" fill="none" stroke={locked ? sil : u('prism')} strokeWidth="2.6" strokeLinecap="round" />
  </g>;
}

function Crown({ locked, u }: { locked: boolean; u: (s: string) => string }) {
  return <g>
    <path d="M40 20l-3-15 11 8 12-11 12 11 11-8-3 15z" fill={locked ? 'var(--trophy-sil)' : u('prism')} stroke={locked ? 'var(--trophy-sil2)' : '#6d28d9'} strokeWidth="1.4" strokeLinejoin="round" />
    {!locked && [[48, 14, '#22d3ee'], [60, 9, '#ff4fd8'], [72, 14, '#d9ff3f']].map(([x, y, c], i) => <circle key={i} cx={x as number} cy={y as number} r="2.4" fill={c as string} stroke="#fff" strokeWidth=".8" />)}
  </g>;
}

function Laurel({ side, color, edge }: { side: 1 | -1; color: string; edge?: string }) {
  // Leaves on an arc around the cup: left side from bottom-left (110°) up to the left (205°); right side mirrored.
  const leaves = Array.from({ length: 7 }, (_, i) => {
    const t = i / 6; const deg0 = 112 + 95 * t; const deg = side < 0 ? deg0 : 180 - deg0;
    const a = (deg * Math.PI) / 180; const x = 60 + 46 * Math.cos(a), y = 64 + 46 * Math.sin(a);
    const rot = deg + (side < 0 ? 18 : -18);
    return <ellipse key={i} cx={x.toFixed(2)} cy={y.toFixed(2)} rx="3.2" ry="7.2" transform={`rotate(${rot.toFixed(1)} ${x.toFixed(2)} ${y.toFixed(2)})`} fill={color} stroke={edge || 'none'} strokeWidth=".8" opacity={(1 - t * 0.25).toFixed(2)} />;
  });
  return <g>{leaves}</g>;
}

function star(cx: number, cy: number, r: number) {
  let d = '';
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const rr = i % 2 ? r * 0.45 : r; d += `${i ? 'L' : 'M'}${(cx + rr * Math.cos(a)).toFixed(2)} ${(cy + rr * Math.sin(a)).toFixed(2)}`; }
  return d + 'z';
}

export function RarityBadge({ rarity, small }: { rarity: Rarity; small?: boolean }) {
  return <span className={`rarity-badge r-${rarity} ${small ? 'sm' : ''}`}>{rarityLabel(rarity)}</span>;
}
