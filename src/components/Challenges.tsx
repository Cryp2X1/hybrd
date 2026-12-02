import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from '../lib/store';
import { useNow } from '../lib/useNow';
import { Card } from './ui';
import { Icon } from './Icon';
import { TrophyArt } from './Trophy';
import '../challenges.css';
import {
  FAMILIES, RARITIES, award, countByRarity, lineupProgress, monthKeyOf, monthStats, monthlyLineup, normalizeState, rarityLabel, sortTrophies, timeLeft,
  type ChallengeState, type Trophy,
} from '../lib/challenges';

const prevMonthKey = (d = new Date()) => monthKeyOf(new Date(d.getFullYear(), d.getMonth() - 1, 15));

/** Current month's lineup + progress from the store (shared by the page, Home/Train cards and the Me shelf). */
export function useChallenges() {
  const { data, profile, setProfile } = useStore();
  const now = useNow(30000);
  const month = monthKeyOf(new Date(now));
  const state: ChallengeState = useMemo(() => normalizeState(profile.challenges), [profile.challenges]);
  const lineup = useMemo(() => monthlyLineup(month), [month]);
  const stats = useMemo(() => monthStats(data.workouts, month), [data.workouts, month]);
  const joined = state.joined[month] || [];
  const progress = useMemo(() => lineupProgress(lineup, stats, joined), [lineup, stats, joined.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (s: ChallengeState) => setProfile({ challenges: s });
  return { now: new Date(now), month, lineup, stats, state, joined, progress, save, units: profile.units };
}

/**
 * App-wide: awards/upgrades trophies for joined challenges whenever workouts change (this month, plus last month so a
 * late-night workout on the 31st still counts), and shows the unlock banner.
 */
export function ChallengeWatcher() {
  const { ready, profile, data, setProfile } = useStore();
  // One banner per unlock event: the rarest new trophy, plus how many unlocked together.
  const [queue, setQueue] = useState<{ t: Trophy; more: number }[]>([]);
  const nav = useNavigate();
  useEffect(() => {
    if (!ready || !profile.onboarded || !profile.challenges) return;
    let st = normalizeState(profile.challenges);
    const now = new Date(); const months = [prevMonthKey(now), monthKeyOf(now)];
    const unlocked: Trophy[] = [];
    for (const m of months) { const r = award(st, data.workouts, m, now); st = r.state; unlocked.push(...r.unlocked); }
    if (unlocked.length) { setProfile({ challenges: st }); const s = sortTrophies(unlocked); setQueue((q) => [...q, { t: s[0], more: s.length - 1 }]); }
  }, [ready, profile.onboarded, profile.challenges, data.workouts]); // eslint-disable-line react-hooks/exhaustive-deps
  const head = queue[0]; const cur = head?.t;
  useEffect(() => { if (!head) return; const t = window.setTimeout(() => setQueue((q) => q.slice(1)), 6000); return () => window.clearTimeout(t); }, [head]);
  if (!head || !cur) return null;
  const upgraded = !!cur.upgradedAt;
  return (
    <div className={`trophy-unlock r-${cur.rarity}`} role="status" data-testid="trophy-unlock">
      <button className="tu-main" onClick={() => { setQueue((q) => q.slice(1)); nav(head.more ? '/challenges?tab=trophies' : `/challenges?tab=trophies&t=${encodeURIComponent(cur.key)}`); }}>
        <TrophyArt rarity={cur.rarity} glyph={FAMILIES[cur.family].glyph} size={52} />
        <span className="tu-txt">
          <span className="tu-k">{head.more ? `${head.more + 1} trophies unlocked` : upgraded ? 'Trophy upgraded' : 'Trophy unlocked'} · {rarityLabel(cur.rarity)}</span>
          <b>{cur.title}</b>
          <span className="tu-s">{head.more ? `Rarest shown · +${head.more} more in your Trophy Case →` : 'View in your Trophy Case →'}</span>
        </span>
      </button>
      <button className="icon-btn" aria-label="Dismiss" onClick={() => setQueue((q) => q.slice(1))}><Icon name="x" size={18} /></button>
    </div>
  );
}

const fmtLeft = (now: Date) => { const t = timeLeft(now); return t.days >= 1 ? `${t.days} day${t.days === 1 ? '' : 's'} left` : `${t.hours} h ${t.minutes} min left`; };

/** Home / Train entry card. */
export function ChallengesCard({ where }: { where: 'home' | 'train' }) {
  const { now, lineup, joined, progress, state, month } = useChallenges();
  const nav = useNavigate();
  const mine = progress.filter((p) => joined.includes(p.challenge.id));
  const top = [...mine].sort((a, b) => (b.tier ? b.tier.pctToNext : b.pct) - (a.tier ? a.tier.pctToNext : a.pct)).slice(0, where === 'home' ? 2 : 1);
  const earned = state.trophies.filter((t) => t.month === month);
  const best = sortTrophies(earned)[0];
  return (
    <Card className={`click chal-entry ${where}`} onClick={() => nav('/challenges')}>
      <div className="chal-entry-row">
        <div className="chal-entry-art" aria-hidden="true">
          {best ? <TrophyArt rarity={best.rarity} glyph={FAMILIES[best.family].glyph} size={where === 'home' ? 58 : 46} /> : <TrophyArt rarity="legendary" size={where === 'home' ? 58 : 46} />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="kicker" data-testid={`${where}-challenges-kicker`}>Monthly challenges · {fmtLeft(now)}</div>
          <h3>{lineup.name} · {lineup.theme}</h3>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            {joined.length
              ? `${joined.length} joined · ${earned.length} troph${earned.length === 1 ? 'y' : 'ies'} this month${best ? ` · best: ${rarityLabel(best.rarity)}` : ''}`
              : `${lineup.challenges.length} challenges live. Push harder to upgrade from Common to Mythic.`}
          </p>
        </div>
        <span className="link chal-entry-go">{joined.length ? 'Open →' : 'Join →'}</span>
      </div>
      {where === 'home' && top.length > 0 && <div className="chal-entry-bars">{top.map((p) => (
        <div key={p.challenge.id} className="chal-mini">
          <div className="chal-mini-top"><span>{p.challenge.title}</span><span className="muted">{p.tier ? (p.tier.nextRarity ? `→ ${rarityLabel(p.tier.nextRarity)}` : 'Maxed') : p.earned ? 'Done' : `${Math.round(p.pct * 100)}%`}</span></div>
          <div className="chal-mini-track"><i className={`r-${p.tier ? (p.tier.nextRarity || 'legendary') : p.challenge.rarity}`} style={{ width: `${Math.round((p.tier ? p.tier.pctToNext : p.pct) * 100)}%` }} /></div>
        </div>))}</div>}
    </Card>
  );
}

/** Me › compact Trophy Case shelf. */
export function TrophyShelf() {
  const { state } = useChallenges();
  const all = sortTrophies(state.trophies);
  const counts = countByRarity(all);
  return (
    <Card className="trophy-shelf" >
      <div className="card-head"><h3>Trophy Case</h3><Link className="link small" to="/challenges?tab=trophies" data-testid="me-trophy-link">Open →</Link></div>
      {all.length ? <>
        <div className="shelf-row">{all.slice(0, 6).map((t) => <Link key={t.key} to={`/challenges?tab=trophies&t=${encodeURIComponent(t.key)}`} className="shelf-item" title={`${rarityLabel(t.rarity)} · ${t.title}`}><TrophyArt rarity={t.rarity} glyph={FAMILIES[t.family].glyph} size={52} /></Link>)}</div>
        <div className="shelf-counts">{RARITIES.filter((r) => counts[r.id]).map((r) => <span key={r.id} className={`shelf-count r-${r.id}`}><i />{counts[r.id]} {r.label}</span>)}</div>
      </> : <>
        <div className="shelf-row">{RARITIES.map((r) => <span key={r.id} className="shelf-item"><TrophyArt rarity={r.id} size={46} locked /></span>)}</div>
        <p className="muted small" style={{ margin: '6px 0 0' }}>No trophies yet. <Link className="link" to="/challenges">Join this month’s challenges →</Link></p>
      </>}
    </Card>
  );
}

