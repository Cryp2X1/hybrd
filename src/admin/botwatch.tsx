// HYBRD Staff › Bot & scam watch: accounts whose activity looks like a bot, spammer or scammer, sorted by risk score with
// the reasons, and the actions (real person, warn, restrict messaging, suspend, ban & remove) that reuse the existing
// decisions, appeals and moderation log. Scores are signals for a person to review: never proof, never automatic.
// Staff never see private message text here; reported messages stay in the report cases.
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/ui';
import { ChatAvatar } from '../components/ChatAvatar';
import { askConfirm } from '../lib/confirm';
import { useToast } from '../lib/toast';
import { GUIDELINES, guidelineById, REPORT_REASONS, type GuidelineId } from '../lib/safety';
import { ACTION_LABEL, ACTION_TONE, can, CASE_STATUS, DURATIONS, fmtDays, friendlyAdminError, liftable, MAX_DAYS, NOTE_LIMITS, USER_STATUS, type UserStatus } from './core';
import {
  FLAG_LABEL, RISK_ACTION_ORDER, RISK_ACTIONS, RISK_FILTERS, RISK_LEVEL, RISK_STATUS, riskNoteTemplate, SIGNAL_INFO, validateRiskAct, validateRiskSettings,
  type RiskAction, type RiskCase, type RiskFilter, type RiskRow, type RiskSettings, type RiskSignal,
} from './riskCore';
import { ago, Chip, fmtD, fmtDT, useAdmin, useLoad } from './AdminApp';
import { Empty, Loading, PageHead } from './pages';
import { LiftSheet } from './enforce';
import '../admin-bots.css';

const HONEST = 'Scores add up signals for you to review. They are not proof and nothing is removed automatically.';

export function ScoreBadge({ score, level, size = 'md' }: { score: number; level: RiskRow['level']; size?: 'md' | 'lg' }) {
  return <span className={'abw-score ' + level + ' ' + size} title={RISK_LEVEL[level].label + ' risk score ' + score + ' of 100'} aria-label={'Risk score ' + score + ' of 100, ' + RISK_LEVEL[level].label}><b className="num">{score}</b><small>{RISK_LEVEL[level].label}</small></span>;
}

export function BotWatchPage() {
  const { backend, me, bump } = useAdmin();
  const [sp, setSp] = useSearchParams();
  const status = (sp.get('s') as RiskFilter) || 'open';
  const [q, setQ] = useState(sp.get('q') || '');
  const [tick, setTick] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const set = (k: string, v: string | null) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const { data, err, reload, loading } = useLoad(() => backend.riskQueue({ status, q: sp.get('q') || '', refresh: true }), [status, sp.get('q'), tick]);
  const { data: counts } = useLoad(() => backend.riskCounts(), [tick]);
  const { data: settings, reload: reloadSettings } = useLoad(() => backend.riskSettings(), []);
  const rows = data?.rows || [];
  return (
    <div data-testid="adm-bots">
      <PageHead title="Bot & scam watch" sub={'Accounts whose activity looks like a bot, spammer or scammer, highest score first. ' + HONEST}
        right={<>
          <button className="btn ghost sm" onClick={() => { setTick((t) => t + 1); bump(); }} disabled={loading} data-testid="adm-bots-refresh"><Icon name="refresh" size={15} />{loading ? 'Checking…' : 'Re-check now'}</button>
          <button className="btn ghost sm" onClick={() => setSettingsOpen(true)} data-testid="adm-bots-settings"><Icon name="sliders" size={15} />{can(me.role, 'staff') ? 'Settings' : 'Limits & settings'}</button>
        </>} />
      {counts && <div className="abw-stats" data-testid="adm-bots-stats">
        <button className={status === 'open' ? 'on' : ''} onClick={() => set('s', null)}><b className="num">{counts.open}</b><span>Need review</span></button>
        <button className={'bad' + (status === 'high' ? ' on' : '')} onClick={() => set('s', 'high')}><b className="num">{counts.high}</b><span>High score</span></button>
        <button className={status === 'cleared' ? 'on' : ''} onClick={() => set('s', 'cleared')}><b className="num">{counts.cleared30d}</b><span>Real people · 30 days</span></button>
        <button className={status === 'actioned' ? 'on' : ''} onClick={() => set('s', 'actioned')}><b className="num">{counts.actioned30d}</b><span>Actioned · 30 days</span></button>
      </div>}
      <div className="adm-filters">
        <div className="adm-seg" role="tablist" aria-label="Status">{RISK_FILTERS.map((t) => <button key={t.v} role="tab" aria-selected={status === t.v} className={status === t.v ? 'on' : ''} onClick={() => set('s', t.v === 'open' ? null : t.v)} data-testid={'adm-bots-filter-' + t.v}>{t.label}</button>)}</div>
        <form onSubmit={(e) => { e.preventDefault(); set('q', q.trim() || null); }} className="adm-search inline"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or username" aria-label="Search the queue" data-testid="adm-bots-search" /></form>
        {data && <span className="muted small abw-checked">Checked {ago(data.at)}</span>}
      </div>
      <div className="abw-layout">
        <div className="abw-main">
          {!data ? <Loading err={err} onRetry={reload} /> : rows.length === 0
            ? <Empty icon="shield" title={status === 'open' ? 'Nothing needs review' : 'No accounts here'} sub={status === 'open' ? 'No account crossed the review score. New signals show up here on their own.' : 'Try another filter.'} />
            : <div className="adm-list adm-box" data-testid="adm-bots-list">{rows.map((r) => <RiskLine key={r.user.id} r={r} />)}</div>}
        </div>
        <aside className="abw-aside"><HowItWorks settings={settings} /></aside>
      </div>
      {settingsOpen && settings && <SettingsSheet initial={settings} canEdit={can(me.role, 'staff')} onClose={() => setSettingsOpen(false)} onSaved={() => { reloadSettings(); setTick((t) => t + 1); }} />}
    </div>
  );
}

function RiskLine({ r }: { r: RiskRow }) {
  const nav = useNavigate();
  const open = () => nav('/bots/' + encodeURIComponent(r.user.id));
  const top = r.signals.filter((s) => s.points > 0).slice(0, 3);
  const more = r.signals.filter((s) => s.points > 0).length - top.length;
  const st = RISK_STATUS[r.status]; const us = USER_STATUS[r.userStatus];
  return (
    <div className="abw-line" role="link" tabIndex={0} onClick={open} onKeyDown={(e) => { if (e.key === 'Enter') open(); }} data-testid={'adm-bot-' + (r.user.username || r.user.id)}>
      <ScoreBadge score={r.score} level={r.level} />
      <span className="abw-line-main">
        <span className="abw-line-who"><ChatAvatar url={r.user.avatarUrl} name={r.user.name} size={26} /><b>{r.user.name}</b>{r.user.username && <span className="muted">@{r.user.username}</span>}</span>
        <span className="abw-reasons">{top.map((s) => <span key={s.key} className="abw-reason"><span className="abw-pts">+{s.points}</span>{s.label}</span>)}{more > 0 && <span className="abw-reason more">+{more} more</span>}</span>
        <span className="muted small">{r.joinedAt ? 'Joined ' + ago(r.joinedAt) : ''}{r.reopenReason && r.status === 'open' ? ' · ' + r.reopenReason : ' · flagged ' + ago(r.firstFlaggedAt)}</span>
      </span>
      <span className="abw-line-side">
        <Chip tone={st.tone}>{st.label}</Chip>
        {r.userStatus !== 'active' && <Chip tone={us.tone}>{us.label}</Chip>}
        {r.reviewedBy && r.status !== 'open' && <span className="muted small">by {r.reviewedBy.name}</span>}
      </span>
    </div>
  );
}

function HowItWorks({ settings }: { settings: RiskSettings | null }) {
  const [all, setAll] = useState(false);
  const keys = Object.keys(SIGNAL_INFO);
  const shown = all ? keys : keys.filter((k) => ['reports', 'request_burst', 'dm_contact', 'dm_payment', 'same_message', 'trains'].includes(k));
  return (
    <section className="adm-card abw-how" data-testid="adm-bots-how">
      <div className="adm-card-h"><h2>How scores work</h2></div>
      <p className="small">Each signal adds or removes points (0 to 100). {settings ? <>Accounts at <b>{settings.queueThreshold}+</b> come here; <b>{settings.highThreshold}+</b> is High.</> : null} Check the reasons and reports before acting. Real people can trip signals too.</p>
      <ul className="abw-legend">{shown.map((k) => <li key={k} className={SIGNAL_INFO[k].trust ? 'trust' : ''}><span className="abw-pts">{SIGNAL_INFO[k].points}</span><span><b>{SIGNAL_INFO[k].label}</b><span className="muted small">{SIGNAL_INFO[k].why}</span></span></li>)}</ul>
      <button className="adm-link small" onClick={() => setAll((a) => !a)}>{all ? 'Show fewer' : 'Show all ' + keys.length + ' signals'}</button>
      <div className="abw-privacy" data-testid="adm-bots-privacy">
        <Icon name="lock" size={16} />
        <p className="small"><b>Privacy.</b> {settings?.dmScan === 'off'
          ? 'Message text is not checked at all. Scores use activity counts, reports and public profiles only.'
          : 'Only message requests (someone who isn’t your friend, before you accept) are checked, inside the database. We keep the type of pattern (another app, phone, payments, crypto, links), never the words. Chats between friends and accepted chats are never checked.'} Staff read messages only when a member reports them.</p>
      </div>
      {settings && <div className="abw-limits small"><b>Limits for new accounts</b> (first {settings.newAccountDays} days{settings.throttleHighRisk ? ', and High accounts under review' : ''}): {settings.newRequestsPerHour} message requests an hour ({settings.newRequestsPerDay} a day), {settings.newFriendRequestsPerHour} friend requests an hour ({settings.newFriendRequestsPerDay} a day). Verified accounts and staff are never limited.</div>}
    </section>
  );
}

export function BotCasePage() {
  const { id = '' } = useParams();
  const { backend, me } = useAdmin();
  const { data: c, err, reload } = useLoad(() => backend.riskCase(id), [id]);
  const [act, setAct] = useState<RiskAction | null>(null);
  const [lift, setLift] = useState<{ id: string; action: string } | null>(null);
  if (!c) return <Loading err={err} onRetry={reload} />;
  const who = c.user.username ? '@' + c.user.username : c.user.name;
  const st = c.flag ? RISK_STATUS[c.flag.status] : null; const us = USER_STATUS[c.userStatus as UserStatus];
  const pos = c.signals.filter((s) => s.points > 0); const neg = c.signals.filter((s) => s.points < 0);
  const f = c.facts;
  const staffTarget = !!c.staffRole; const self = c.user.id === me.userId;
  return (
    <div data-testid="adm-bot-case">
      <PageHead back="/bots" title={c.user.name} sub={(c.user.username ? '@' + c.user.username + ' · ' : '') + (c.joinedAt ? 'joined ' + fmtD(c.joinedAt) + ' (' + ago(c.joinedAt) + ')' : '')}
        right={<>{st && <Chip tone={st.tone}>{st.label}</Chip>}<Chip tone={us.tone}>{us.label}</Chip></>} />
      <div className="adm-split">
        <div className="adm-split-main">
          <section className="adm-card abw-why" data-testid="adm-bot-why">
            <div className="abw-why-top">
              <ScoreBadge score={c.score} level={c.level} size="lg" />
              <div><h2>Why this account is here</h2><p className="muted small">{HONEST}</p></div>
            </div>
            {c.flag?.reopenReason && c.flag.status === 'open' && <div className="adm-alert info">{c.flag.reopenReason}{c.flag.reopenedAt ? ' · ' + ago(c.flag.reopenedAt) : ''}</div>}
            {pos.length === 0 && <p className="muted">No risk signals right now.</p>}
            <ul className="abw-signals">{pos.map((s) => <SignalItem key={s.key} s={s} />)}</ul>
            {neg.length > 0 && <><div className="abw-sub">Signs of a real person</div><ul className="abw-signals trust">{neg.map((s) => <SignalItem key={s.key} s={s} />)}</ul></>}
          </section>

          <section className="adm-card" data-testid="adm-bot-activity">
            <div className="adm-card-h"><h2>Activity</h2><span className="muted small">Counts only</span></div>
            <dl className="adm-dl abw-dl">
              <dt>Account age</dt><dd>{f.ageDays} day{f.ageDays === 1 ? '' : 's'}{f.newAccount ? ' · new-account limits apply' : ''}</dd>
              <dt>Friend requests</dt><dd>{f.friendRequests24h} in 24 hours · {f.friendRequests14d} in 14 days{f.friendRequestsAnswered14d ? ' · ' + f.friendRequestsAccepted14d + ' of ' + f.friendRequestsAnswered14d + ' accepted' : ''}</dd>
              <dt>Message requests</dt><dd>{f.messageRequests24h} in 24 hours · {f.messageRequests30d} in 30 days · {f.messageRequestsDeleted30d} deleted by the person</dd>
              <dt>In message requests</dt><dd>{f.textSignals ? (['contact', 'payment', 'crypto', 'link'] as const).filter((k) => f.patternPeople[k] > 0).map((k) => FLAG_LABEL[k] + ' (' + f.patternPeople[k] + (f.patternPeople[k] === 1 ? ' person' : ' people') + ')').join(' · ') || 'Nothing matched' : 'Not checked (switched off in settings)'}{f.sameMessagePeople >= 3 ? ' · same text to ' + f.sameMessagePeople + ' people' : ''}</dd>
              <dt>Workouts logged</dt><dd>{f.workouts} synced</dd>
              <dt>Friends</dt><dd>{f.friends}</dd>
              <dt>Reported by</dt><dd>{f.spamReporters60d} for spam, scam or fake · {f.otherReporters60d} for other reasons (60 days)</dd>
              <dt>Email</dt><dd>{c.email ? <span className="mono">{c.email}</span> : <span><span className="mono">@{c.emailDomain || '—'}</span> <span className="muted small">(owners see the full address)</span></span>}{c.signupBlocked && <> · <Chip tone="bad">Blocked from signing up again</Chip></>}</dd>
              {c.lastSignInAt && <><dt>Last sign-in</dt><dd>{fmtDT(c.lastSignInAt)}</dd></>}
            </dl>
            <p className="abw-note small"><Icon name="lock" size={14} /> Private message text is never shown here. To read what was sent, open a report below: reports include the messages the member chose to share.</p>
          </section>

          <section className="adm-card" data-testid="adm-bot-profile">
            <div className="adm-card-h"><h2>Public profile</h2>{c.profileFlags.filter((x) => x !== 'link').length > 0 && <span className="adm-chips">{c.profileFlags.filter((x) => x !== 'link').map((x) => <Chip key={x} tone="warn">Mentions {FLAG_LABEL[x]}</Chip>)}</span>}</div>
            {c.publicBio ? <p className="adm-prose">{c.publicBio}</p> : <p className="muted">No public bio.</p>}
          </section>

          <section className="adm-card" data-testid="adm-bot-reports">
            <div className="adm-card-h"><h2>Reports about this account</h2><span className="muted small">{c.reports.length}</span></div>
            {c.reports.length === 0 ? <p className="muted">No reports in the last 180 days.</p> : <div className="adm-list">{c.reports.map((r) => (
              <Link key={r.store + r.id} className="abw-rep" to={'/case/' + r.store + '/' + encodeURIComponent(r.id)}>
                <span><b>{REPORT_REASONS.find((x) => x.v === r.reason)?.label || r.reason}</b><span className="muted small"> · {r.store === 'messages' ? (r.targetType === 'message' ? 'Message' : 'Chat') : r.targetType === 'user' ? 'Profile' : r.targetType} · {ago(r.createdAt)}</span></span>
                <span className="adm-chips"><Chip tone={CASE_STATUS[r.status]?.tone || 'mut'}>{CASE_STATUS[r.status]?.label || r.status}</Chip><Icon name="chevron" size={16} /></span>
              </Link>))}</div>}
          </section>

          <section className="adm-card" data-testid="adm-bot-history">
            <div className="adm-card-h"><h2>Decisions and review history</h2></div>
            {c.decisions.length === 0 ? <p className="muted">Nothing yet.</p> : <div className="adm-list">{c.decisions.map((d) => (
              <div key={d.id} className="adm-logline">
                <Chip tone={ACTION_TONE(d.action)}>{ACTION_LABEL[d.action] || d.action}</Chip>
                <span className="adm-logline-t"><span className="small">{d.moderator ? d.moderator.name : 'HYBRD'} · {fmtDT(d.createdAt)}{d.endsAt ? ' · until ' + fmtD(d.endsAt) : ''}{d.reversedAt ? ' · lifted ' + fmtD(d.reversedAt) : ''}</span>
                  {d.note && <span className="muted small">“{d.note}”</span>}{d.internal && <span className="muted small"><Icon name="lock" size={11} /> {d.internal}</span>}</span>
                {liftable(d) && (d.action !== 'terminate' || can(me.role, 'reinstate')) && <button className="btn ghost sm" onClick={() => setLift({ id: d.id, action: d.action })} data-testid={'adm-bot-lift-' + d.action}>{d.action === 'terminate' ? 'Reinstate' : d.action === 'warn' ? 'Withdraw' : 'Lift'}</button>}
              </div>))}</div>}
          </section>
        </div>

        <aside className="adm-split-side">
          <section className="adm-card abw-acts" data-testid="adm-bot-actions">
            <div className="adm-card-h"><h2>Decide</h2></div>
            {staffTarget || self ? <div className="adm-alert info">{self ? 'This is your own account.' : 'Staff accounts aren’t part of Bot & scam watch.'}</div> : <>
              <p className="muted small">Real person? Clear them. Otherwise choose the lightest step that keeps members safe. Every action is logged and can be appealed.</p>
              <div className="abw-actlist">
                {RISK_ACTION_ORDER.map((k) => {
                  const a = RISK_ACTIONS[k]; const ok = can(me.role, a.perm);
                  return <button key={k} className={'abw-act ' + a.tone} disabled={!ok || (k === 'remove' && c.userStatus === 'terminated')} onClick={() => setAct(k)} data-testid={'adm-bot-act-' + k}>
                    <Icon name={a.icon} size={17} /><span><b>{a.label}</b><small>{!ok ? 'Owners only' : k === 'remove' && c.userStatus === 'terminated' ? 'Already terminated' : a.sub.split('. ')[0] + '.'}</small></span></button>;
                })}
                {c.flag && c.flag.status !== 'open' && <button className="abw-act mut" onClick={() => setAct('reopen')} data-testid="adm-bot-act-reopen"><Icon name="refresh" size={17} /><span><b>Re-open review</b><small>Put them back in the queue.</small></span></button>}
              </div>
            </>}
            {c.flag?.reviewedBy && <p className="muted small">Last reviewed by {c.flag.reviewedBy.name}{c.flag.reviewedAt ? ' · ' + ago(c.flag.reviewedAt) : ''}</p>}
            <Link className="adm-link small" to={'/users/' + encodeURIComponent(c.user.id)}>Open full user record</Link>
          </section>
        </aside>
      </div>
      {act && <RiskActSheet c={c} action={act} onClose={() => setAct(null)} onDone={reload} />}
      {lift && <LiftSheet decision={lift} who={who} onClose={() => setLift(null)} onDone={reload} />}
    </div>
  );
}

function SignalItem({ s }: { s: RiskSignal }) {
  const info = SIGNAL_INFO[s.key];
  return <li className={s.points < 0 ? 'trust' : ''} data-testid={'adm-sig-' + s.key}><span className="abw-pts">{s.points > 0 ? '+' : ''}{s.points}</span><span><b>{s.label}</b>{s.detail && <span className="small"> · {s.detail}</span>}{info && <span className="muted small abw-why-line">{info.why}</span>}</span></li>;
}

export function RiskActSheet({ c, action: initial, onClose, onDone }: { c: RiskCase; action: RiskAction; onClose: () => void; onDone: () => void }) {
  const { backend, me } = useAdmin();
  const toast = useToast();
  const [action, setAction] = useState<RiskAction>(initial);
  const a = RISK_ACTIONS[action];
  const [guideline, setGuideline] = useState<GuidelineId>(a.guideline || 'spam');
  const [days, setDays] = useState(7);
  const [custom, setCustom] = useState('');
  const [note, setNote] = useState(''); const [edited, setEdited] = useState(false);
  const [internal, setInternal] = useState('');
  const [blockEmail, setBlockEmail] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const who = c.user.username ? '@' + c.user.username : c.user.name;
  const d = custom ? Number(custom) : days;
  const msg = edited ? note : riskNoteTemplate(action, a.days ? d : null, guideline);
  const choose = (k: RiskAction) => { setAction(k); setGuideline(RISK_ACTIONS[k].guideline || 'spam'); setEdited(false); setErr(''); };
  const input = useMemo(() => ({ userId: c.user.id, action, note: a.note ? msg : undefined, internal, days: a.days ? d : null, guideline: a.note ? guideline : undefined, blockEmail }), [c.user.id, action, a, msg, internal, d, guideline, blockEmail]);
  const g = guidelineById(guideline);
  const review = async () => {
    setErr('');
    const bad = validateRiskAct(input, me.role, me.userId, { staffRole: c.staffRole }); if (bad) { setErr(bad); return; }
    const titles: Record<RiskAction, string> = { clear: 'Mark ' + who + ' as a real person?', reopen: 'Re-open ' + who + '?', warn: 'Send ' + who + ' a warning?', restrict_messaging: 'Restrict ' + who + '’s messaging for ' + fmtDays(d) + '?', suspend: 'Suspend ' + who + ' for ' + fmtDays(d) + '?', remove: 'Remove ' + who + ' from HYBRD?' };
    const bodies: Record<RiskAction, string> = {
      clear: 'They leave the queue. They come back only if a new spam or scam report arrives or their score rises clearly. Nothing changes for them.',
      reopen: 'They go back into the review queue.',
      warn: 'They see this warning, with the guideline, the next time they open HYBRD. Nothing is limited.',
      restrict_messaging: 'They can’t message or call anyone until it ends. They see why in the app and can appeal.',
      suspend: 'They’re hidden from everyone and can’t post, comment, message or call until it ends. They can appeal.',
      remove: 'Their account is terminated and hidden everywhere. Pending friend requests are cancelled, unanswered message requests disappear from people’s inboxes, and they’re signed out on every device. They can still sign in to read the decision, appeal it and download their data. Only an owner can reinstate.',
    };
    const ok = await askConfirm({ title: titles[action], body: bodies[action], tone: a.tone === 'danger' ? 'danger' : 'caution', icon: a.icon, confirmLabel: a.verb, testid: 'adm-bot-confirm',
      facts: [a.note && g ? 'Guideline: ' + g.title : '', a.days ? 'Ends ' + fmtD(Date.now() + d * 86_400_000) : '', action === 'remove' && blockEmail ? 'Email blocked from signing up again' : ''].filter(Boolean) });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await backend.riskAct(input);
      toast(action === 'clear' ? who + ' marked as a real person' : action === 'reopen' ? 'Back in the queue' : action === 'remove'
        ? who + ' removed · ' + (r.friendRequestsCancelled || 0) + ' friend requests cancelled · ' + (r.messageRequestsHidden || 0) + ' message requests hidden · signed out'
        : RISK_ACTIONS[action].label + ': ' + who);
      onDone(); onClose();
    } catch (x) { setErr(friendlyAdminError(x)); } finally { setBusy(false); }
  };
  const simple = action === 'clear' || action === 'reopen';
  return (
    <Sheet open onClose={onClose} title={simple ? a.verb : 'Take action on ' + who}>
      <div className="adm-enf" data-testid="adm-bot-sheet">
        {!simple && <div className="adm-enf-acts" role="radiogroup" aria-label="Action">
          {(['warn', 'restrict_messaging', 'suspend', 'remove'] as RiskAction[]).map((k) => {
            const allowed = can(me.role, RISK_ACTIONS[k].perm);
            return <button key={k} role="radio" aria-checked={action === k} className={'adm-enf-act ' + (RISK_ACTIONS[k].tone === 'danger' ? 'danger' : 'caution') + (action === k ? ' on' : '')} disabled={!allowed} onClick={() => choose(k)} data-testid={'adm-bot-pick-' + k}>
              <Icon name={RISK_ACTIONS[k].icon} size={18} /><b>{RISK_ACTIONS[k].label}</b><span className="small">{allowed ? RISK_ACTIONS[k].sub : 'Owners only. Restrict or suspend now and add an internal note for an owner.'}</span></button>;
          })}
        </div>}
        {simple && <p className="muted">{a.sub}</p>}
        {a.note && <label className="field"><span>Guideline broken</span>
          <select value={guideline} onChange={(e) => { setGuideline(e.target.value as GuidelineId); setEdited(false); }} data-testid="adm-bot-guideline">
            {GUIDELINES.map((x) => <option key={x.id} value={x.id}>{x.title} — {x.short}</option>)}
          </select></label>}
        {a.days && <div className="field"><span>Duration</span>
          <div className="adm-days" role="radiogroup" aria-label="Duration">
            {DURATIONS.map((n) => <button key={n} role="radio" aria-checked={!custom && days === n} className={!custom && days === n ? 'on' : ''} onClick={() => { setDays(n); setCustom(''); }}>{fmtDays(n)}</button>)}
            <label className={'adm-days-custom' + (custom ? ' on' : '')}><input inputMode="numeric" value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder="Custom" aria-label={'Custom days, 1 to ' + MAX_DAYS} /><span>days</span></label>
          </div></div>}
        {a.note && <><label className="field"><span>Message they’ll see</span><textarea rows={4} maxLength={NOTE_LIMITS.max} value={msg} onChange={(e) => { setEdited(true); setNote(e.target.value); }} data-testid="adm-bot-note" /></label>
          <div className="muted small adm-count-r">{msg.trim().length}/{NOTE_LIMITS.max} · Never name who reported them.</div></>}
        <label className="field"><span>Internal note <span className="muted small">(staff only)</span></span><textarea rows={2} maxLength={NOTE_LIMITS.internal} value={internal} onChange={(e) => setInternal(e.target.value)} placeholder={simple ? 'Why you decided this (optional)' : 'Evidence and context for other staff'} data-testid="adm-bot-internal" /></label>
        {action === 'remove' && <>
          <button className="toggle abw-toggle" onClick={() => setBlockEmail((b) => !b)} aria-pressed={blockEmail} data-testid="adm-bot-block-email"><span><b>Block this email from signing up again</b><div className="muted small">Stored as a one-way fingerprint of the address (Gmail dots and +tags count as the same address). Reinstating the account removes the block.</div></span><span className={'switch ' + (blockEmail ? 'on' : '')} /></button>
          <ul className="abw-will small"><li>Terminate the account (hidden everywhere)</li><li>Cancel its pending friend requests</li><li>Hide its unanswered message requests</li><li>Sign it out on every device</li><li>They can still appeal, and you can reinstate</li></ul>
        </>}
        {err && <div className="adm-alert bad" role="alert" data-testid="adm-bot-err">{err}</div>}
        <button className={'btn block ' + (a.tone === 'danger' ? 'adm-btn-danger' : a.tone === 'ok' ? 'y' : 'adm-btn-caution')} disabled={busy} onClick={review} data-testid="adm-bot-review">{busy ? 'Working…' : simple ? a.verb : 'Review: ' + a.verb.toLowerCase()}</button>
      </div>
    </Sheet>
  );
}

function SettingsSheet({ initial, canEdit, onClose, onSaved }: { initial: RiskSettings; canEdit: boolean; onClose: () => void; onSaved: () => void }) {
  const { backend } = useAdmin();
  const toast = useToast();
  const [s, setS] = useState<RiskSettings>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const num = (k: keyof RiskSettings, label: string, hint?: string) => (
    <label className="field abw-num"><span>{label}{hint && <span className="muted small"> · {hint}</span>}</span>
      <input inputMode="numeric" disabled={!canEdit} value={String(s[k] ?? '')} onChange={(e) => setS({ ...s, [k]: Number(e.target.value.replace(/\D/g, '').slice(0, 3)) || 0 })} data-testid={'adm-bots-set-' + k} /></label>);
  const save = async () => {
    setErr(''); const bad = validateRiskSettings(s); if (bad) { setErr(bad); return; }
    if (s.dmScan === 'off' && initial.dmScan !== 'off' && !(await askConfirm({ title: 'Turn off message-request checks?', body: 'Stored pattern events are deleted and the off-app contact, payment, crypto, link and same-message signals stop counting. Reports and activity counts still work.', confirmLabel: 'Turn off', tone: 'caution', icon: 'eyeoff' }))) return;
    setBusy(true);
    try { await backend.setRiskSettings(s); toast('Bot & scam watch settings saved'); onSaved(); onClose(); } catch (x) { setErr(friendlyAdminError(x)); } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title="Bot & scam watch settings">
      <div className="abw-settings" data-testid="adm-bots-settings-sheet">
        {!canEdit && <div className="adm-alert info">Only owners can change these.</div>}
        <div className="abw-sub">Review queue</div>
        <div className="abw-grid2">{num('queueThreshold', 'Queue at score')}{num('highThreshold', 'High at score')}</div>
        <div className="abw-sub">Limits for new accounts</div>
        <div className="abw-grid2">{num('newAccountDays', 'New for', 'days')}<span /></div>
        <div className="abw-grid2">{num('newRequestsPerHour', 'Message requests', 'an hour')}{num('newRequestsPerDay', 'Message requests', 'a day')}</div>
        <div className="abw-grid2">{num('newFriendRequestsPerHour', 'Friend requests', 'an hour')}{num('newFriendRequestsPerDay', 'Friend requests', 'a day')}</div>
        <button className="toggle abw-toggle" disabled={!canEdit} onClick={() => setS({ ...s, throttleHighRisk: !s.throttleHighRisk })} aria-pressed={s.throttleHighRisk} data-testid="adm-bots-set-throttle"><span><b>Also limit High accounts under review</b><div className="muted small">Same limits for any account with an open High score until staff review it. They see a normal “slow down” message, not that they’re flagged.</div></span><span className={'switch ' + (s.throttleHighRisk ? 'on' : '')} /></button>
        <div className="abw-sub">Message requests</div>
        <div className="s-reasons" role="radiogroup" aria-label="Message request checks">
          {([['requests', 'Check message requests for patterns', 'Only messages from people who aren’t friends, before they’re accepted. Keeps the pattern type only, never the words.'], ['off', 'Don’t check message text', 'Scores use activity counts, reports and public profiles only.']] as const).map(([v, l, sub]) => (
            <button key={v} role="radio" aria-checked={s.dmScan === v} className={s.dmScan === v ? 'on' : ''} disabled={!canEdit} onClick={() => setS({ ...s, dmScan: v })} data-testid={'adm-bots-set-scan-' + v}><span className="s-radio" /><span><b>{l}</b><span className="muted small">{sub}</span></span></button>))}
        </div>
        <p className="muted small">{initial.signupBlocks} email{initial.signupBlocks === 1 ? '' : 's'} blocked from signing up again.{initial.updatedBy ? ' Last changed by ' + initial.updatedBy.name + (initial.updatedAt ? ' · ' + ago(initial.updatedAt) : '') + '.' : ''}</p>
        {err && <div className="adm-alert bad" role="alert">{err}</div>}
        {canEdit && <button className="btn y block" disabled={busy} onClick={save} data-testid="adm-bots-set-save">{busy ? 'Saving…' : 'Save settings'}</button>}
      </div>
    </Sheet>
  );
}
