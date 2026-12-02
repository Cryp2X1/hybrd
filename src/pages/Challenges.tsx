import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Page, Card, Segmented, Sheet, Empty } from '../components/ui';
import { Icon } from '../components/Icon';
import { TrophyArt, RarityBadge } from '../components/Trophy';
import { useChallenges } from '../components/Challenges';
import {
  FAMILIES, METRIC_INFO, RARITIES, TIER_RARITIES, countByRarity, fmtMetric, fmtReq, isJoined, monthLabel, rarityLabel, setJoined, sortTrophies, timeLeft,
  type Metric, type Progress, type Rarity, type Trophy,
} from '../lib/challenges';

type Tab = 'month' | 'trophies';
type Filter = 'all' | Rarity;
/** A locked trophy you can still win this month (shown as a silhouette). */
/** “Running distance: 120 km”, “Runs: 18” — the exact requirement line for a locked trophy. */
const reqLine = (m: Metric, target: number, units: 'metric' | 'imperial') => `${METRIC_INFO[m].label}: ${METRIC_INFO[m].unit === 'count' ? fmtMetric(target, 'count') : fmtMetric(target, METRIC_INFO[m].unit, units)}`;
interface Locked { key: string; challengeId: string; title: string; family: keyof typeof FAMILIES; rarity: Rarity; requirement: string; stats: Trophy['stats'] }

export default function Challenges() {
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') as Tab) || 'month';
  const filter = (sp.get('rarity') as Filter) || 'all';
  const open = sp.get('t');
  const c = useChallenges();
  const { lineup, progress, state, month, units, now } = c;
  const left = timeLeft(now);
  const earnedThisMonth = state.trophies.filter((t) => t.month === month);
  const tiers = progress.filter((p) => p.challenge.kind === 'tier');
  const elites = progress.filter((p) => p.challenge.kind === 'elite');
  const toggle = (id: string, on: boolean) => c.save(setJoined(state, month, id, on));
  const joinAll = () => { let s = state; for (const p of progress) s = setJoined(s, month, p.challenge.id, true); c.save(s); };
  const setQ = (next: Record<string, string | null>) => { const q = new URLSearchParams(sp); for (const [k, v] of Object.entries(next)) { if (v == null) q.delete(k); else q.set(k, v); } setSp(q, { replace: true }); };

  // Trophy Case
  const all = useMemo(() => sortTrophies(state.trophies), [state.trophies]);
  const counts = countByRarity(all);
  const locked: Locked[] = useMemo(() => {
    const out: Locked[] = [];
    for (const p of progress) {
      const ch = p.challenge;
      const have = state.trophies.find((t) => t.key === `${month}:${ch.id}`);
      if (p.tier) {
        const start = have?.tier || 0;
        for (let i = start; i < 4; i++) {
          const r = TIER_RARITIES[i];
          out.push({ key: `${month}:${ch.id}:${r}`, challengeId: ch.id, title: ch.title, family: ch.family, rarity: r, requirement: `${reqLine(ch.metric!, ch.targets![i], units)} in ${lineup.label}.`, stats: [{ label: METRIC_INFO[ch.metric!].label, value: p.tier.value, unit: METRIC_INFO[ch.metric!].unit, target: ch.targets![i] }] });
        }
      } else if (!have) {
        out.push({ key: `${month}:${ch.id}`, challengeId: ch.id, title: ch.title, family: ch.family, rarity: ch.rarity!, requirement: `${ch.reqs!.map((r) => reqLine(r.metric, r.target, units)).join(' · ')}${ch.reqs!.length > 1 ? ' — all' : ''} in ${lineup.label}.`, stats: p.reqs!.map((r) => ({ label: METRIC_INFO[r.metric].label, value: r.value, unit: METRIC_INFO[r.metric].unit, target: r.target })) });
      }
    }
    return out.sort((a, b) => RARITIES.findIndex((r) => r.id === b.rarity) - RARITIES.findIndex((r) => r.id === a.rarity));
  }, [progress, state.trophies, month, units, lineup.label]);
  const shownEarned = all.filter((t) => filter === 'all' || t.rarity === filter);
  const shownLocked = locked.filter((t) => filter === 'all' || t.rarity === filter);
  const openTrophy = open ? all.find((t) => t.key === open) : undefined;
  const openLocked = open && !openTrophy ? locked.find((t) => t.key === open) : undefined;

  return (
    <Page title="Challenges" kicker="Monthly challenges · Trophy case" wide>
      <Card className="hero chal-hero" >
        <div className="chal-hero-row">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="kicker">{lineup.label} · Theme</div>
            <h2 data-testid="chal-theme">{lineup.theme}</h2>
            <p className="muted small" style={{ margin: '6px 0 12px' }}>{lineup.tagline} Every month brings a fresh lineup — push further and the same challenge upgrades your trophy.</p>
            <div className="chal-count" data-testid="chal-countdown" aria-label={`${left.days} days ${left.hours} hours ${left.minutes} minutes left in ${lineup.name}`}>
              <div><b className="mono">{left.days}</b><span>days</span></div>
              <div><b className="mono">{String(left.hours).padStart(2, '0')}</b><span>hrs</span></div>
              <div><b className="mono">{String(left.minutes).padStart(2, '0')}</b><span>min</span></div>
              <div className="chal-count-l muted small">left in {lineup.name}</div>
            </div>
          </div>
          <div className="chal-ladder" aria-label="Trophy rarities">
            {RARITIES.map((r) => <div key={r.id} className={`chal-ladder-i r-${r.id}`}><TrophyArt rarity={r.id} size={44} title={`${r.label} — ${r.material}`} /><span>{r.label}</span></div>)}
          </div>
        </div>
        <div className="grid3 chal-sum">
          <div className="stat"><div className="stat-v" data-testid="chal-joined">{c.joined.length}<small> / {lineup.challenges.length}</small></div><div className="stat-l">joined</div></div>
          <div className="stat accent"><div className="stat-v">{earnedThisMonth.length}<small> troph{earnedThisMonth.length === 1 ? 'y' : 'ies'}</small></div><div className="stat-l">this month</div></div>
          <div className="stat"><div className="stat-v">{all.length}<small> total</small></div><div className="stat-l">all-time</div></div>
        </div>
      </Card>

      <Segmented value={tab} onChange={(v) => setQ({ tab: v === 'month' ? null : v, t: null })} options={[{ v: 'month', label: 'This Month' }, { v: 'trophies', label: `Trophy Case · ${all.length}` }]} />

      {tab === 'month' && <>
        <p className="muted small chal-note">Progress counts every workout you log, record or import in {lineup.name} — distance, time, sessions and active days. Join a challenge to claim its trophy; leaving keeps anything you already earned.{c.joined.length < lineup.challenges.length && <> <button className="link" onClick={joinAll} data-testid="chal-join-all">Join all {lineup.challenges.length} →</button></>}</p>
        <div className="tier-head chal-th"><h2>Tier challenges</h2><span className="muted small">Common → Rare → Epic → Legendary</span></div>
        <div className="chal-grid" data-testid="chal-tier-grid">{tiers.map((p) => <TierCard key={p.challenge.id} p={p} joined={isJoined(state, month, p.challenge.id)} onToggle={toggle} units={units} trophy={state.trophies.find((t) => t.key === `${month}:${p.challenge.id}`)} />)}</div>
        <div className="tier-head chal-th"><h2>Elite monthly feats</h2><span className="muted small">Fixed rarity · every requirement in one month</span></div>
        <div className="chal-grid" data-testid="chal-elite-grid">{elites.map((p) => <EliteCard key={p.challenge.id} p={p} joined={isJoined(state, month, p.challenge.id)} onToggle={toggle} units={units} earned={!!state.trophies.find((t) => t.key === `${month}:${p.challenge.id}`)} />)}</div>
      </>}

      {tab === 'trophies' && <>
        <div className="seg-scroll" data-testid="rarity-filter"><Segmented small value={filter} onChange={(v) => setQ({ rarity: v === 'all' ? null : v })} options={[{ v: 'all', label: `All · ${all.length}` }, ...RARITIES.map((r) => ({ v: r.id, label: `${r.label} · ${counts[r.id]}` }))]} /></div>
        <div className="tier-head"><h2>Earned</h2><span className="muted small">{shownEarned.length} troph{shownEarned.length === 1 ? 'y' : 'ies'}</span></div>
        {shownEarned.length
          ? <div className="trophy-grid" data-testid="trophy-earned">{shownEarned.map((t) => <button key={t.key} className={`trophy-tile r-${t.rarity}`} onClick={() => setQ({ t: t.key })}><TrophyArt rarity={t.rarity} glyph={FAMILIES[t.family].glyph} size={84} /><b>{t.title}</b><span className="muted small">{monthLabel(t.month)}</span><RarityBadge rarity={t.rarity} small /></button>)}</div>
          : <Empty title={filter === 'all' ? 'No trophies yet' : `No ${rarityLabel(filter as Rarity)} trophies yet`} icon="trophy">Join a challenge in <button className="link" onClick={() => setQ({ tab: null, rarity: null })}>This Month</button> — trophies unlock automatically as you log workouts.</Empty>}
        {shownLocked.length > 0 && <>
          <div className="tier-head"><h2>Locked · {lineup.name}</h2><span className="muted small">Still winnable before the month ends</span></div>
          <div className="trophy-grid" data-testid="trophy-locked">{shownLocked.map((t) => <button key={t.key} className="trophy-tile locked" onClick={() => setQ({ t: t.key })}><TrophyArt rarity={t.rarity} size={84} locked /><b>{t.title}</b><span className="muted small">{rarityLabel(t.rarity)} · locked</span></button>)}</div>
        </>}
      </>}

      <Sheet open={!!(openTrophy || openLocked)} onClose={() => setQ({ t: null })} title={openTrophy ? 'Trophy' : 'Locked trophy'}>
        {openTrophy && <TrophyDetail t={openTrophy} units={units} />}
        {openLocked && <LockedDetail t={openLocked} units={units} />}
      </Sheet>
    </Page>
  );
}

function JoinBtn({ id, joined, onToggle }: { id: string; joined: boolean; onToggle: (id: string, on: boolean) => void }) {
  return joined
    ? <button className="btn sm chal-joined" onClick={() => onToggle(id, false)} aria-label="Leave challenge" data-testid={`leave-${id}`}><Icon name="check" size={16} />Joined</button>
    : <button className="btn sm y" onClick={() => onToggle(id, true)} data-testid={`join-${id}`}>Join</button>;
}

function TierCard({ p, joined, onToggle, units, trophy }: { p: Progress; joined: boolean; onToggle: (id: string, on: boolean) => void; units: 'metric' | 'imperial'; trophy?: Trophy }) {
  const ch = p.challenge, tp = p.tier!, info = METRIC_INFO[ch.metric!];
  const shownRarity: Rarity = trophy?.rarity || tp.nextRarity || 'legendary';
  const claimable = !joined && tp.rarity;
  return (
    <section className={`card chal-card ${joined ? 'joined' : ''}`} data-testid={`chal-${ch.id}`}>
      <div className="chal-card-head">
        <div style={{ minWidth: 0 }}>
          <div className="kicker"><Icon name={FAMILIES[ch.family].glyph} size={13} /> {FAMILIES[ch.family].label}</div>
          <h3>{ch.title}</h3>
        </div>
        <TrophyArt rarity={shownRarity} glyph={FAMILIES[ch.family].glyph} size={58} locked={!trophy} />
      </div>
      <p className="muted small chal-blurb">{ch.blurb}</p>
      <div className="chal-val"><b className="mono">{fmtMetric(tp.value, info.unit, units)}</b><span className="muted small"> · {info.label}</span></div>
      <div className="chal-ladder-bar" role="progressbar" aria-valuemin={0} aria-valuemax={ch.targets![3]} aria-valuenow={tp.value} aria-label={`${ch.title} progress`}>
        {ch.targets!.map((t, i) => { const lo = i ? ch.targets![i - 1] : 0; const f = Math.max(0, Math.min(1, (tp.value - lo) / (t - lo))); return <div key={i} className={`seg-t r-${TIER_RARITIES[i]}`}><i style={{ width: `${f * 100}%` }} /></div>; })}
      </div>
      <div className="chal-ticks">{ch.targets!.map((t, i) => <span key={i} className={tp.tier > i ? `on r-${TIER_RARITIES[i]}` : ''}><b>{rarityLabel(TIER_RARITIES[i])}</b>{fmtReq(ch.metric!, t, units)}</span>)}</div>
      <div className="chal-foot">
        <span className="small">{tp.next == null ? <b className="y">Legendary reached — maxed out.</b> : <>Next: <b>{rarityLabel(tp.nextRarity!)}</b> · {info.unit === 'count' ? `${fmtMetric(tp.next - tp.value, 'count')} ${info.noun || ''} to go` : `${fmtMetric(Math.max(0, tp.next - tp.value), info.unit, units)} to go`}</>}{claimable && <span className="muted"> · join to claim {rarityLabel(tp.rarity!)}</span>}</span>
        <JoinBtn id={ch.id} joined={joined} onToggle={onToggle} />
      </div>
    </section>
  );
}

function EliteCard({ p, joined, onToggle, units, earned }: { p: Progress; joined: boolean; onToggle: (id: string, on: boolean) => void; units: 'metric' | 'imperial'; earned: boolean }) {
  const ch = p.challenge;
  return (
    <section className={`card chal-card elite r-${ch.rarity} ${joined ? 'joined' : ''}`} data-testid={`chal-${ch.id}`}>
      <div className="chal-card-head">
        <div style={{ minWidth: 0 }}>
          <div className="kicker"><Icon name={FAMILIES[ch.family].glyph} size={13} /> Elite · {FAMILIES[ch.family].label}</div>
          <h3>{ch.title}</h3>
          <RarityBadge rarity={ch.rarity!} small />
        </div>
        <TrophyArt rarity={ch.rarity!} glyph={FAMILIES[ch.family].glyph} size={64} locked={!earned} />
      </div>
      <p className="muted small chal-blurb">{ch.blurb}</p>
      <ul className="chal-reqs">{p.reqs!.map((r) => { const mi = METRIC_INFO[r.metric]; return (
        <li key={r.metric} className={r.done ? 'done' : ''}>
          <div className="chal-req-top"><span><Icon name={r.done ? 'check' : 'target'} size={14} /> {mi.label}</span><span className="mono small">{mi.unit === 'count' ? `${fmtMetric(r.value, 'count')} / ${fmtMetric(r.target, 'count')}` : `${fmtMetric(r.value, mi.unit, units)} / ${fmtMetric(r.target, mi.unit, units)}`}</span></div>
          <div className="chal-mini-track"><i className={`r-${ch.rarity}`} style={{ width: `${Math.round(r.pct * 100)}%` }} /></div>
        </li>); })}</ul>
      <div className="chal-foot">
        <span className="small">{earned ? <b className="y">Unlocked · in your Trophy Case</b> : p.earned && !joined ? <span className="muted">Requirements met · join to claim it</span> : <span className="muted">{Math.round(p.pct * 100)}% of the way</span>}</span>
        <JoinBtn id={ch.id} joined={joined} onToggle={onToggle} />
      </div>
    </section>
  );
}

function StatRows({ stats, units }: { stats: Trophy['stats']; units: 'metric' | 'imperial' }) {
  return <div className="td-stats">{stats.map((s, i) => <div key={i} className="td-stat"><span className="muted small">{s.label}</span><b className="mono">{s.unit === 'count' ? fmtMetric(s.value, 'count') : fmtMetric(s.value, s.unit as 'km', units)}</b><span className="muted small">target {s.unit === 'count' ? fmtMetric(s.target, 'count') : fmtMetric(s.target, s.unit as 'km', units)}</span></div>)}</div>;
}

function TrophyDetail({ t, units }: { t: Trophy; units: 'metric' | 'imperial' }) {
  const r = RARITIES.find((x) => x.id === t.rarity)!;
  return (
    <div className={`td r-${t.rarity}`} data-testid="trophy-detail">
      <div className="td-art"><TrophyArt rarity={t.rarity} glyph={FAMILIES[t.family].glyph} size={176} /></div>
      <RarityBadge rarity={t.rarity} />
      <h2 style={{ marginTop: 10 }}>{t.title}</h2>
      <p className="muted small" style={{ margin: '4px 0 2px' }}>{FAMILIES[t.family].label} · {t.kind === 'tier' ? `Tier ${t.tier} of 4` : 'Elite feat'} · {r.material}</p>
      <p className="small" style={{ margin: '0 0 12px' }}>Earned in <b>{monthLabel(t.month)}</b> · unlocked {new Date(t.earnedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{t.upgradedAt ? ` · upgraded ${new Date(t.upgradedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : ''}</p>
      <h3 className="td-h">Qualifying stats</h3>
      <StatRows stats={t.stats} units={units} />
      <p className="muted small" style={{ marginTop: 12 }}>{r.blurb} Stats are a snapshot of your logged workouts when the trophy unlocked.</p>
    </div>
  );
}

function LockedDetail({ t, units }: { t: Locked; units: 'metric' | 'imperial' }) {
  return (
    <div className="td locked" data-testid="trophy-detail">
      <div className="td-art"><TrophyArt rarity={t.rarity} size={176} locked /></div>
      <RarityBadge rarity={t.rarity} />
      <h2 style={{ marginTop: 10 }}>{t.title}</h2>
      <p className="small" style={{ margin: '6px 0 12px' }}><b>Requirement:</b> {t.requirement}</p>
      <h3 className="td-h">Your progress</h3>
      <StatRows stats={t.stats} units={units} />
      <p className="muted small" style={{ marginTop: 12 }}>Join the challenge in <Link className="link" to="/challenges">This Month</Link> — it unlocks automatically when you hit the target.</p>
    </div>
  );
}
