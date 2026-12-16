// Staff console: dashboard, case queues (misconduct claims, content reports, app issues), case detail and appeals.
import { Fragment, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { askConfirm } from '../lib/confirm';
import { useToast } from '../lib/toast';
import { guidelineById, type GuidelineId } from '../lib/safety';
import { APP_ISSUE_CATEGORIES } from '../lib/support';
import {
  ACTION_LABEL, ACTION_TONE, can, CASE_STATUS, caseCategoryLabel, friendlyAdminError, KIND_LABEL, liftable, NOTE_LIMITS, PRIORITY, USER_STATUS,
  type CaseKind, type CaseRow, type CaseStatus, type CaseStore, type LogEntry, type StatusFilter,
} from './core';
import { ago, Chip, fmtD, fmtDT, PersonName, useAdmin, useLoad } from './AdminApp';
import { EnforceSheet, guidelineFor, LiftSheet } from './enforce';

const KIND_SLUG: Record<string, CaseKind> = { misconduct: 'misconduct', reports: 'report', 'app-issues': 'app_issue' };
const SLUG: Record<CaseKind, string> = { misconduct: 'misconduct', report: 'reports', app_issue: 'app-issues' };
const PRI_TONE = ['bad', 'warn', 'mut'];
const TARGET_LABEL: Record<string, string> = { user: 'Account', post: 'Post', comment: 'Comment', story: 'Story', activity: 'Shared activity', message: 'Message', conversation: 'Chat', profile: 'Profile' };
export const DECISION_TITLE = (a: string) => (a === 'terminate' ? 'Reinstate account' : a === 'warn' ? 'Withdraw warning' : a === 'suspend' ? 'Lift suspension' : 'Lift restriction');

export function PageHead({ title, sub, back, right }: { title: string; sub?: string; back?: string; right?: React.ReactNode }) {
  return (
    <div className="adm-head">
      <div>{back && <Link className="adm-back" to={back}><Icon name="back" size={16} />Back</Link>}<h1>{title}</h1>{sub && <p className="muted">{sub}</p>}</div>
      {right && <div className="adm-head-r">{right}</div>}
    </div>
  );
}
export function Loading({ err, onRetry }: { err?: string; onRetry?: () => void }) {
  return err ? <div className="adm-alert bad" role="alert">{err} {onRetry && <button className="adm-link" onClick={onRetry}>Try again</button>}</div> : <div className="adm-loading">Loading…</div>;
}

// ---------- dashboard ----------
export function DashboardPage() {
  const { backend, me } = useAdmin();
  const nav = useNavigate();
  const { data: d, err, reload } = useLoad(() => backend.dashboard(), []);
  const { data: urgent } = useLoad(() => backend.cases({ kind: 'all', status: 'active' }), []);
  if (!d) return <Loading err={err} onRetry={reload} />;
  const hi = new Date().getHours();
  const first = (me.person?.name || '').split(' ')[0];
  const top = (urgent || []).slice().sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt).slice(0, 6);
  const tiles: { label: string; n: number; to: string; icon: string; tone?: string; sub?: string }[] = [
    { label: 'Misconduct claims', n: d.misconductOpen, to: '/cases/misconduct', icon: 'alert', tone: d.misconductOpen ? 'y' : '' , sub: 'open or in review' },
    { label: 'Content reports', n: d.reportsOpen, to: '/cases/reports', icon: 'flag', tone: d.reportsOpen ? 'y' : '', sub: 'open or in review' },
    { label: 'App issues', n: d.appIssuesOpen, to: '/cases/app-issues', icon: 'bolt', sub: 'open or in review' },
    { label: 'Appeals', n: d.appealsOpen, to: '/appeals', icon: 'refresh', sub: 'waiting for a decision' },
    { label: 'Urgent', n: d.urgentOpen, to: '/cases/misconduct', icon: 'fire', tone: d.urgentOpen ? 'bad' : '', sub: 'safety of minors, threats, self-harm' },
    { label: 'Unassigned', n: d.unassignedOpen, to: '/cases/misconduct', icon: 'useradd', sub: 'no one has picked up' },
  ];
  const people: { label: string; n: number; to: string }[] = [
    { label: 'Users', n: d.totalUsers, to: '/users' }, { label: 'Verified', n: d.verifiedUsers, to: '/users?f=verified' }, { label: 'Suspended', n: d.suspendedUsers, to: '/users?f=suspended' },
    { label: 'Terminated', n: d.terminatedUsers, to: '/users?f=terminated' }, { label: 'Warnings (30 days)', n: d.warnings30d, to: '/log' }, { label: 'Staff', n: d.staff, to: can(me.role, 'staff') ? '/staff' : '/' },
  ];
  return (
    <div data-testid="adm-dashboard">
      <PageHead title={(hi < 12 ? 'Good morning' : hi < 18 ? 'Good afternoon' : 'Good evening') + (first ? ', ' + first : '')} sub="What needs attention across HYBRD right now." />
      <div className="adm-tiles">
        {tiles.map((t) => <button key={t.label} className={'adm-tile ' + (t.tone || '')} onClick={() => nav(t.to)}><span className="adm-tile-ic"><Icon name={t.icon} size={18} /></span><b className="num">{t.n}</b><span>{t.label}</span><small className="muted">{t.sub}</small></button>)}
      </div>
      <div className="adm-grid2">
        <section className="adm-card">
          <div className="adm-card-h"><h2>Up next</h2><Link className="adm-link" to="/cases/misconduct">All cases</Link></div>
          {!urgent ? <Loading /> : top.length === 0 ? <Empty icon="check" title="Queue is clear" sub="No open claims, reports or app issues." /> : <div className="adm-list">{top.map((c) => <CaseLine key={c.store + c.id} c={c} />)}</div>}
        </section>
        <section className="adm-card">
          <div className="adm-card-h"><h2>Recent actions</h2><Link className="adm-link" to="/log">Moderation log</Link></div>
          {d.recent.length === 0 ? <Empty icon="file" title="No actions yet" sub="Warnings, suspensions and verifications show up here." /> : <div className="adm-list">{d.recent.slice(0, 6).map((l) => <LogLine key={l.id} l={l} />)}</div>}
        </section>
      </div>
      <section className="adm-card">
        <div className="adm-card-h"><h2>Community</h2></div>
        <div className="adm-people">{people.map((p) => <button key={p.label} onClick={() => nav(p.to)}><b className="num">{p.n}</b><span className="muted">{p.label}</span></button>)}</div>
      </section>
    </div>
  );
}

export function Empty({ icon, title, sub }: { icon: string; title: string; sub?: string }) {
  return <div className="adm-empty"><Icon name={icon} size={26} /><b>{title}</b>{sub && <span className="muted small">{sub}</span>}</div>;
}

export function LogLine({ l }: { l: LogEntry }) {
  return (
    <div className="adm-logline">
      <Chip tone={ACTION_TONE(l.action)}>{ACTION_LABEL[l.action] || l.action}</Chip>
      <span className="adm-logline-t"><PersonName p={l.target} /><span className="muted small">by {l.moderator?.name || 'staff'} · {ago(l.createdAt)}{l.guideline ? ' · ' + guidelineById(l.guideline).title : ''}{l.endsAt && !l.reversedAt ? ' · until ' + fmtD(l.endsAt) : ''}{l.reversedAt ? ' · lifted' : ''}</span></span>
    </div>
  );
}

function CaseLine({ c }: { c: CaseRow }) {
  const nav = useNavigate();
  const st = CASE_STATUS[c.status];
  return (
    <div className="adm-caseline" role="link" tabIndex={0} onClick={() => nav('/case/' + c.store + '/' + encodeURIComponent(c.id))} onKeyDown={(e) => { if (e.key === 'Enter') nav('/case/' + c.store + '/' + encodeURIComponent(c.id)); }} data-testid={'adm-case-' + c.id}>
      <span className={'adm-pri p' + c.priority} title={PRIORITY[c.priority]} />
      <span className="adm-caseline-main">
        <span className="adm-caseline-top"><Chip tone={c.kind === 'app_issue' ? 'info' : c.kind === 'misconduct' ? 'y' : 'mut'}>{KIND_LABEL[c.kind]}</Chip><span className="muted small">{caseCategoryLabel(c.kind, c.category)}</span></span>
        <b className="adm-caseline-title">{c.title}</b>
        {c.preview && <span className="muted small adm-clip">{c.preview}</span>}
        <span className="adm-caseline-meta small">{c.targetUser && <>About <PersonName p={c.targetUser} /> · </>}<span className="muted">{ago(c.createdAt)}{c.reportCount > 1 ? ' · ' + c.reportCount + ' reports' : ''}</span></span>
      </span>
      <span className="adm-caseline-side">
        <Chip tone={st.tone}>{st.label}</Chip>
        {c.priority < 2 && <Chip tone={PRI_TONE[c.priority]}>{PRIORITY[c.priority]}</Chip>}
        <span className="muted small">{c.assignee ? c.assignee.name : 'Unassigned'}</span>
      </span>
    </div>
  );
}

// ---------- queues ----------
const STATUS_TABS: { v: StatusFilter; label: string }[] = [{ v: 'active', label: 'Active' }, { v: 'open', label: 'Open' }, { v: 'in_review', label: 'In review' }, { v: 'resolved', label: 'Resolved' }, { v: 'dismissed', label: 'Dismissed' }, { v: 'all', label: 'All' }];
export function CasesPage() {
  const { kind: slug = 'misconduct' } = useParams();
  const kind = KIND_SLUG[slug] || 'misconduct';
  const { backend } = useAdmin();
  const [sp, setSp] = useSearchParams();
  const status = (sp.get('s') as StatusFilter) || 'active';
  const who = (sp.get('a') as 'me' | 'none' | null) || null;
  const [q, setQ] = useState(sp.get('q') || '');
  const set = (k: string, v: string | null) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const { data, err, reload } = useLoad(() => backend.cases({ kind, status, assignee: who, q: sp.get('q') || '' }), [kind, status, who, sp.get('q')]);
  const rows = useMemo(() => (data || []).slice().sort((a, b) => a.priority - b.priority || b.createdAt - a.createdAt), [data]);
  const sub = kind === 'misconduct' ? 'Claims people file about another member’s behavior.' : kind === 'report' ? 'Posts, comments, stories, activities, profiles and messages people reported.' : 'Bugs, sync, GPS and account problems people send from the app.';
  return (
    <div data-testid={'adm-queue-' + kind}>
      <PageHead title={kind === 'misconduct' ? 'Misconduct claims' : kind === 'report' ? 'Content reports' : 'App issues'} sub={sub} />
      <div className="adm-filters">
        <div className="adm-seg" role="tablist">{STATUS_TABS.map((t) => <button key={t.v} role="tab" aria-selected={status === t.v} className={status === t.v ? 'on' : ''} onClick={() => set('s', t.v === 'active' ? null : t.v)}>{t.label}</button>)}</div>
        <select value={who || ''} onChange={(e) => set('a', e.target.value || null)} aria-label="Assigned to"><option value="">Anyone</option><option value="me">Assigned to me</option><option value="none">Unassigned</option></select>
        <form onSubmit={(e) => { e.preventDefault(); set('q', q.trim() || null); }} className="adm-search inline"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, details or @user" aria-label="Search cases" /></form>
      </div>
      {!data ? <Loading err={err} onRetry={reload} /> : rows.length === 0 ? <Empty icon="check" title="Nothing here" sub="No cases match these filters." /> : <div className="adm-list adm-box">{rows.map((c) => <CaseLine key={c.store + c.id} c={c} />)}</div>}
    </div>
  );
}

// ---------- case detail ----------
export function CasePage() {
  const { store = 'case', id = '' } = useParams() as { store: CaseStore; id: string };
  const { backend, me, bump } = useAdmin();
  const toast = useToast();
  const nav = useNavigate();
  const { data: c, err, reload } = useLoad(() => backend.caseDetail(store, id), [store, id]);
  const { data: staff } = useLoad(() => backend.staff(), []);
  const [note, setNote] = useState('');
  const [reply, setReply] = useState('');
  const [enf, setEnf] = useState<null | 'warn' | 'suspend' | 'terminate' | 'restrict_messaging'>(null);
  const [lift, setLift] = useState<null | { id: string; action: string }>(null);
  const [busy, setBusy] = useState(false);
  if (!c) return <Loading err={err} onRetry={reload} />;
  const done = () => { reload(); bump(); };
  const run = async (f: () => Promise<unknown>, msg: string) => { setBusy(true); try { await f(); toast(msg); done(); } catch (x) { toast(friendlyAdminError(x)); } finally { setBusy(false); } };
  const setStatus = async (s: CaseStatus) => {
    if ((s === 'dismissed' || s === 'resolved') && !(await askConfirm({ title: s === 'dismissed' ? 'Dismiss this case?' : 'Mark as resolved?', body: s === 'dismissed' ? 'Use this when nothing broke the rules. The person who filed it sees “Closed, no action”.' : 'The person who filed it sees that it was resolved.' + (store === 'case' && !reply.trim() && !c.reply ? ' Tip: add a short reply first so they know what happened.' : ''), confirmLabel: s === 'dismissed' ? 'Dismiss case' : 'Mark resolved', tone: 'caution', icon: s === 'dismissed' ? 'x' : 'check' }))) return;
    run(() => backend.updateCase(store, id, { status: s, ...(reply.trim() ? { reply: reply.trim() } : {}) }), 'Case ' + CASE_STATUS[s].label.toLowerCase());
  };
  const g = guidelineFor(c.kind, c.category);
  const removable = c.kind === 'report' && c.targetType !== 'user' && c.targetType !== 'conversation' && !c.contentRemoved && can(me.role, 'remove_content');
  const removeContent = async () => {
    const gl = (g || 'respect') as GuidelineId;
    if (!(await askConfirm({ title: 'Remove this ' + (c.targetType || 'content') + '?', body: 'It’s hidden from everyone. The author is told which guideline it broke and can appeal.', facts: ['Guideline: ' + guidelineById(gl).title], confirmLabel: 'Remove content', tone: 'danger', icon: 'trash', testid: 'adm-remove-confirm' }))) return;
    run(() => backend.removeContent(store as 'social' | 'messages', id, gl, 'Removed for breaking the “' + guidelineById(gl).title + '” guideline.'), 'Content removed');
  };
  const activeDecisions = c.actions.filter((a) => liftable(a));
  const ctx = c.context ? Object.entries(c.context).filter(([, v]) => v !== null && v !== '' && v !== undefined) : [];
  const t = c.target;
  return (
    <div data-testid="adm-case">
      <PageHead back={'/cases/' + SLUG[c.kind]} title={c.title} sub={KIND_LABEL[c.kind] + ' · ' + caseCategoryLabel(c.kind, c.category) + ' · filed ' + fmtDT(c.createdAt)}
        right={<><Chip tone={CASE_STATUS[c.status].tone}>{CASE_STATUS[c.status].label}</Chip>{c.priority < 2 && <Chip tone={PRI_TONE[c.priority]}>{PRIORITY[c.priority]}</Chip>}</>} />
      <div className="adm-split">
        <div className="adm-split-main">
          <section className="adm-card">
            <h2>{c.kind === 'report' ? 'What was reported' : 'What they told us'}</h2>
            {c.details && <p className="adm-prose">{c.details}</p>}
            {c.preview && c.kind === 'report' && <blockquote className="adm-quote">{c.preview}{c.contentRemoved && <Chip tone="bad">Removed</Chip>}</blockquote>}
            <dl className="adm-dl">
              {c.occurredAt && <><dt>When it happened</dt><dd>{fmtDT(c.occurredAt)}</dd></>}
              {c.targetType && <><dt>Reported item</dt><dd>{TARGET_LABEL[c.targetType] || c.targetType}{c.reportCount > 1 ? ' · ' + c.reportCount + ' reports' : ''}</dd></>}
              <dt>Filed by</dt><dd><PersonName p={c.reporter} /> <span className="muted small">(never shown to the other person)</span></dd>
              {ctx.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd className="mono small">{String(v)}</dd></Fragment>)}
            </dl>
            {c.kind === 'app_issue' && <p className="muted small">Category: {APP_ISSUE_CATEGORIES.find((x) => x.v === c.category)?.sub || c.category}</p>}
          </section>

          {store === 'case' && (
            <section className="adm-card">
              <h2>Reply to the person who filed it</h2>
              {c.reply && <p className="adm-prose adm-sent"><Icon name="check" size={14} /> Sent: {c.reply}</p>}
              <textarea rows={3} maxLength={NOTE_LIMITS.reply} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="They see this in Help › My requests. Don’t share details about the other person’s account." data-testid="adm-reply" />
              <div className="adm-row-r"><button className="btn ghost sm" disabled={busy || reply.trim().length < 2} onClick={() => run(() => backend.updateCase(store, id, { reply: reply.trim() }).then(() => setReply('')), 'Reply saved')}>Save reply</button></div>
            </section>
          )}

          <section className="adm-card">
            <h2>Timeline</h2>
            <div className="adm-composer">
              <textarea rows={2} maxLength={NOTE_LIMITS.caseNote} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add an internal note for staff" data-testid="adm-note-input" />
              <button className="btn sm" disabled={busy || !note.trim()} onClick={() => run(() => backend.addNote(store, id, note.trim()).then(() => setNote('')), 'Note added')} data-testid="adm-note-add">Add note</button>
            </div>
            <ol className="adm-timeline">
              {[...c.events].sort((a, b) => b.createdAt - a.createdAt).map((e) => (
                <li key={e.id} className={'ev-' + e.kind}>
                  <span className="adm-tl-dot" />
                  <div><b>{e.actor?.name || 'HYBRD'}</b> <span className="muted">{e.kind === 'created' ? 'filed this' : e.kind === 'status' ? 'set status to ' + (CASE_STATUS[(e.data?.to as CaseStatus) || 'open']?.label || String(e.data?.to)) : e.kind === 'assign' ? (e.data?.to ? 'assigned it to ' + (e.data?.to_name || 'staff') : 'unassigned it') : e.kind === 'action' ? (ACTION_LABEL[String(e.data?.action)] || 'took action') : 'added a note'}</span> <span className="muted small">· {fmtDT(e.createdAt)}</span>
                    {e.body && <p className="adm-prose">{e.body}</p>}</div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="adm-split-side">
          <section className="adm-card">
            <h2>Status</h2>
            <div className="adm-status-btns">
              {(['open', 'in_review', 'resolved', 'dismissed'] as CaseStatus[]).map((s) => <button key={s} className={'adm-stbtn ' + (c.status === s ? 'on ' + CASE_STATUS[s].tone : '')} disabled={busy || c.status === s} onClick={() => (s === 'open' || s === 'in_review' ? run(() => backend.updateCase(store, id, { status: s }), 'Case ' + CASE_STATUS[s].label.toLowerCase()) : setStatus(s))} data-testid={'adm-status-' + s}>{CASE_STATUS[s].label}</button>)}
            </div>
            <label className="field"><span>Assigned to</span>
              <select value={c.assignee?.id || ''} disabled={busy} onChange={(e) => run(() => backend.updateCase(store, id, { assignee: e.target.value || null }), e.target.value ? 'Assigned' : 'Unassigned')} data-testid="adm-assignee">
                <option value="">Unassigned</option>
                {(staff || []).map((s) => <option key={s.userId} value={s.userId}>{(s.person?.name || s.email || 'Staff') + (s.userId === me.userId ? ' (you)' : '') + ' · ' + (s.role === 'owner' ? 'Owner' : 'Moderator')}</option>)}
              </select>
            </label>
            {!c.assignee && <button className="btn sm block ghost" disabled={busy} onClick={() => run(() => backend.updateCase(store, id, { assignee: me.userId, ...(c.status === 'open' ? { status: 'in_review' as CaseStatus } : {}) }), 'Assigned to you')} data-testid="adm-take">Take this case</button>}
          </section>

          {t ? (
            <section className="adm-card" data-testid="adm-target">
              <h2>{c.kind === 'app_issue' ? 'Account' : 'Reported member'}</h2>
              <div className="adm-target"><span className="adm-av lg">{t.name.slice(0, 1).toUpperCase()}</span><div><PersonName p={t} /><div className="adm-chips"><Chip tone={USER_STATUS[t.status].tone}>{USER_STATUS[t.status].label}</Chip>{t.warnings > 0 && <Chip tone="warn">{t.warnings} warning{t.warnings === 1 ? '' : 's'}</Chip>}{t.staffRole && <Chip tone="info">Staff</Chip>}</div></div></div>
              {c.kind !== 'app_issue' && <>
                <div className="adm-actgrid">
                  <button className="btn sm adm-btn-caution" onClick={() => setEnf('warn')} data-testid="adm-warn">Warn</button>
                  <button className="btn sm adm-btn-caution" onClick={() => setEnf('suspend')} data-testid="adm-suspend">Suspend</button>
                  {can(me.role, 'terminate') && <button className="btn sm adm-btn-danger" onClick={() => setEnf('terminate')} data-testid="adm-terminate">Terminate</button>}
                  {removable && <button className="btn sm adm-btn-danger" disabled={busy} onClick={removeContent} data-testid="adm-remove">Remove content</button>}
                </div>
                {!can(me.role, 'terminate') && <p className="muted small">Termination is for owners. Assign this case to an owner with a note to escalate.</p>}
              </>}
              <Link className="adm-link" to={'/users/' + encodeURIComponent(t.id)}>Open profile & history</Link>
            </section>
          ) : c.kind !== 'app_issue' ? <section className="adm-card"><h2>Reported member</h2><p className="muted small">No account is linked to this case.</p></section> : null}

          {c.actions.length > 0 && (
            <section className="adm-card">
              <h2>Actions on this case</h2>
              <div className="adm-list">{c.actions.map((a) => (
                <div key={a.id} className="adm-logline"><Chip tone={ACTION_TONE(a.action)}>{ACTION_LABEL[a.action] || a.action}</Chip><span className="adm-logline-t"><span className="small">{a.note}</span><span className="muted small">{a.moderator?.name} · {ago(a.createdAt)}{a.endsAt ? ' · until ' + fmtD(a.endsAt) : ''}{a.reversedAt ? ' · lifted' : ''}</span></span></div>
              ))}</div>
              {activeDecisions.map((a) => (a.action !== 'terminate' || can(me.role, 'reinstate')) && <button key={a.id} className="btn ghost sm block" onClick={() => setLift({ id: a.id, action: a.action })}>{DECISION_TITLE(a.action)}</button>)}
            </section>
          )}
        </aside>
      </div>
      {enf && t && <EnforceSheet target={t} preset={enf} caseRef={{ store, id, kind: c.kind, category: c.category }} onClose={() => setEnf(null)} onDone={() => { done(); }} />}
      {lift && t && <LiftSheet decision={lift} who={t.username ? '@' + t.username : t.name} onClose={() => setLift(null)} onDone={done} />}
      {c.status === 'resolved' && c.resolvedAt && <p className="muted small">Resolved {fmtDT(c.resolvedAt)}. <button className="adm-link" onClick={() => nav('/cases/' + SLUG[c.kind])}>Back to the queue</button></p>}
    </div>
  );
}

// ---------- appeals ----------
export function AppealsPage() {
  const { backend, me, bump } = useAdmin();
  const toast = useToast();
  const { data, err, reload } = useLoad(() => backend.appeals(), []);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const decide = async (id: string, kind: string, s: 'under_review' | 'upheld' | 'reversed') => {
    if (s === 'reversed' && kind === 'terminate' && !can(me.role, 'reinstate')) { toast('Only an owner can reverse a termination.'); return; }
    if (s !== 'under_review' && !(await askConfirm({ title: s === 'reversed' ? 'Reverse this decision?' : 'Keep this decision?', body: s === 'reversed' ? 'The decision is lifted right away and the person is told.' : 'The person is told the decision stands. They can’t appeal it again.', confirmLabel: s === 'reversed' ? 'Reverse decision' : 'Uphold decision', tone: 'caution' }))) return;
    try { await backend.decideAppeal(id, s, notes[id]); toast(s === 'reversed' ? 'Decision reversed' : s === 'upheld' ? 'Decision upheld' : 'Marked as reviewing'); reload(); bump(); } catch (x) { toast(friendlyAdminError(x)); }
  };
  return (
    <div data-testid="adm-appeals">
      <PageHead title="Appeals" sub="People asking us to take another look at a decision. Decide each one within 7 days." />
      {!data ? <Loading err={err} onRetry={reload} /> : data.length === 0 ? <Empty icon="check" title="No appeals waiting" /> : (
        <div className="adm-stack">{data.map((a) => (
          <section key={a.id} className="adm-card">
            <div className="adm-card-h"><h2>{a.userName || 'HYBRD user'}</h2><Chip tone={a.status === 'under_review' ? 'info' : 'y'}>{a.status === 'under_review' ? 'Reviewing' : 'New'}</Chip></div>
            <p className="muted small"><Chip tone={ACTION_TONE(a.decision.kind)}>{ACTION_LABEL[a.decision.kind] || a.decision.kind}</Chip> {guidelineById(a.decision.guideline).title} · {fmtD(a.decision.createdAt)}{a.decision.endsAt ? ' · until ' + fmtD(a.decision.endsAt) : ''}</p>
            {a.decision.note && <blockquote className="adm-quote">{a.decision.note}</blockquote>}
            <p className="adm-prose"><b>Their appeal:</b> {a.text}</p>
            <textarea rows={2} value={notes[a.id] || ''} onChange={(e) => setNotes({ ...notes, [a.id]: e.target.value })} placeholder="Note to them (optional)" />
            <div className="adm-row-r">
              <Link className="adm-link" to={'/users/' + encodeURIComponent(a.userId)}>Profile</Link>
              {a.status !== 'under_review' && <button className="btn ghost sm" onClick={() => decide(a.id, a.decision.kind, 'under_review')}>Start review</button>}
              <button className="btn ghost sm" onClick={() => decide(a.id, a.decision.kind, 'upheld')}>Uphold</button>
              <button className="btn y sm" disabled={a.decision.kind === 'terminate' && !can(me.role, 'reinstate')} onClick={() => decide(a.id, a.decision.kind, 'reversed')}>Reverse</button>
            </div>
          </section>
        ))}</div>
      )}
    </div>
  );
}
