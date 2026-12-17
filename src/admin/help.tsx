// HYBRD Staff › Help tickets: every chat people start from the in-app Help Center, each with its own ticket number
// (HYB-000123, made by the database). List with status filters + search by ticket number, and one page per ticket with
// the full conversation, replies, internal notes, status and assignee. Owner and moderator ('cases' permission).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { askConfirm } from '../lib/confirm';
import { useToast } from '../lib/toast';
import { topicLabel, type HelpStatus } from '../lib/help';
import { friendlyAdminError, HELP_FILTERS, HELP_REPLY_MAX, HELP_STAFF_STATUS, PRIORITY, USER_STATUS, type HelpFilter, type HelpTicketRow, type UserStatus } from './core';
import { ago, Chip, fmtDT, PersonName, useAdmin, useLoad } from './AdminApp';
import { Empty, Loading, PageHead } from './pages';
import { ChatAvatar, lastOfRun } from '../components/ChatAvatar';
import '../admin-help.css';
import '../help.css';

const PRI_TONE = ['bad', 'warn', 'mut'];
const CTX_LABEL: Record<string, string> = { build: 'App build', platform: 'Device', browser: 'Browser', installed: 'Installed app', online: 'Online', screen: 'Screen', theme: 'Theme' };

export function HelpTicketsPage() {
  const { backend } = useAdmin();
  const [sp, setSp] = useSearchParams();
  const status = (sp.get('s') as HelpFilter) || 'active';
  const who = (sp.get('a') as 'me' | 'none' | null) || null;
  const [q, setQ] = useState(sp.get('q') || '');
  const set = (k: string, v: string | null) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const { data, err, reload } = useLoad(() => backend.helpTickets({ status, assignee: who, q: sp.get('q') || '' }), [status, who, sp.get('q')]);
  const { data: counts } = useLoad(() => backend.helpCounts(), []);
  const rows = data || [];
  return (
    <div data-testid="adm-help-list">
      <PageHead title="Help tickets" sub="Every chat people start from the Help Center in the app. Each chat has its own ticket number." />
      {counts && <div className="ahc-stats" data-testid="adm-help-stats">
        <span><b className="num">{counts.open}</b> open</span><span><b className="num">{counts.inProgress}</b> in progress</span><span><b className="num">{counts.unread}</b> with new messages</span><span><b className="num">{counts.mine}</b> assigned to you</span>
      </div>}
      <div className="adm-filters">
        <div className="adm-seg" role="tablist" aria-label="Status">{HELP_FILTERS.map((t) => <button key={t.v} role="tab" aria-selected={status === t.v} className={status === t.v ? 'on' : ''} onClick={() => set('s', t.v === 'active' ? null : t.v)} data-testid={'adm-help-filter-' + t.v}>{t.label}</button>)}</div>
        <select value={who || ''} onChange={(e) => set('a', e.target.value || null)} aria-label="Assigned to"><option value="">Anyone</option><option value="me">Assigned to me</option><option value="none">Unassigned</option></select>
        <form onSubmit={(e) => { e.preventDefault(); set('q', q.trim() || null); }} className="adm-search inline"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ticket number (HYB-000123) or words" aria-label="Search help tickets" data-testid="adm-help-search" /></form>
      </div>
      {!data ? <Loading err={err} onRetry={reload} /> : rows.length === 0
        ? <Empty icon="chat" title={sp.get('q') ? 'No ticket matches' : 'No tickets here'} sub={sp.get('q') ? 'Check the number, or try All statuses.' : 'New chats from the Help Center show up here.'} />
        : <div className="adm-list adm-box">{rows.map((t) => <HelpLine key={t.id} t={t} />)}</div>}
    </div>
  );
}

function HelpLine({ t }: { t: HelpTicketRow }) {
  const nav = useNavigate();
  const st = HELP_STAFF_STATUS[t.status];
  const open = () => nav('/help/' + encodeURIComponent(t.id));
  return (
    <div className={'adm-caseline ahc-line' + (t.unread ? ' unread' : '')} role="link" tabIndex={0} onClick={open} onKeyDown={(e) => { if (e.key === 'Enter') open(); }} data-testid={'adm-help-' + t.code}>
      <span className={'adm-pri p' + t.priority} title={PRIORITY[t.priority]} />
      <span className="adm-caseline-main">
        <span className="adm-caseline-top"><span className="ahc-code mono">{t.code}</span><span className="muted small">{topicLabel(t.topic)}</span>{t.unread && <Chip tone="y">New message</Chip>}</span>
        <b className="adm-caseline-title">{t.subject}</b>
        {t.preview && <span className="muted small adm-clip">{t.lastFrom === 'staff' ? 'Staff: ' : ''}{t.preview}</span>}
        <span className="adm-caseline-meta small"><PersonName p={t.user} /> · <span className="muted">{ago(t.lastMessageAt)} · {t.messages} message{t.messages === 1 ? '' : 's'}</span></span>
      </span>
      <span className="adm-caseline-side">
        <Chip tone={st.tone}>{st.label}</Chip>
        {t.priority < 2 && <Chip tone={PRI_TONE[t.priority]}>{PRIORITY[t.priority]}</Chip>}
        <span className="muted small">{t.assignee ? t.assignee.name : 'Unassigned'}</span>
      </span>
    </div>
  );
}

export function HelpTicketPage() {
  const { id = '' } = useParams();
  const { backend, me, bump } = useAdmin();
  const toast = useToast();
  const { data: t, err, reload } = useLoad(() => backend.helpTicket(id), [id]);
  const { data: staff } = useLoad(() => backend.staff(), []);
  const [mode, setMode] = useState<'reply' | 'note'>('reply');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const n = t?.messages.length || 0;
  useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [n]);
  const ctx = useMemo(() => (t?.context ? Object.entries(t.context).filter(([, v]) => v !== null && v !== '' && v !== undefined) : []), [t]);
  if (!t) return <Loading err={err} onRetry={reload} />;
  const run = async (f: () => Promise<unknown>, msg: string) => { setBusy(true); try { await f(); toast(msg); reload(); bump(); return true; } catch (x) { toast(friendlyAdminError(x)); return false; } finally { setBusy(false); } };
  const send = async (resolve = false) => {
    const b = body.trim(); if (!b) return;
    const ok = await run(async () => { await backend.helpReply(t.id, b, mode === 'note'); if (resolve) await backend.helpUpdate(t.id, { status: 'resolved' }); }, mode === 'note' ? 'Internal note added' : resolve ? 'Reply sent, ticket resolved' : 'Reply sent');
    if (ok) setBody('');
  };
  const setStatus = async (s: HelpStatus) => {
    if (s === 'closed' && !(await askConfirm({ title: 'Close ' + t.code + '?', body: 'They can still read the chat, but they can’t reply. If they need more help they start a new chat with a new ticket number.', confirmLabel: 'Close ticket', tone: 'caution', icon: 'x' }))) return;
    run(() => backend.helpUpdate(t.id, { status: s }), t.code + ' ' + HELP_STAFF_STATUS[s].label.toLowerCase());
  };
  const st = HELP_STAFF_STATUS[t.status];
  const us = t.userStatus && (USER_STATUS as Record<string, { label: string; tone: string }>)[t.userStatus as UserStatus];
  return (
    <div data-testid="adm-help-ticket">
      <PageHead back="/help" title={t.subject} sub={t.code + ' · ' + topicLabel(t.topic) + ' · opened ' + fmtDT(t.createdAt)}
        right={<><Chip tone={st.tone}>{st.label}</Chip>{t.priority < 2 && <Chip tone={PRI_TONE[t.priority]}>{PRIORITY[t.priority]}</Chip>}</>} />
      <div className="adm-split">
        <div className="adm-split-main">
          <section className="adm-card ahc-conv">
            <div className="adm-card-h"><h2>Conversation</h2><span className="ahc-code mono" data-testid="adm-help-code">{t.code}</span></div>
            <div className="ahc-thread" ref={listRef} data-testid="adm-help-thread">
              <div className="ahc-sys">{t.user?.name || 'Member'} opened {t.code} · {fmtDT(t.createdAt)}</div>
              {t.messages.map((m) => m.kind === 'status'
                ? <div key={m.id} className={'ahc-sys' + (m.internal ? ' internal' : '')}>{m.body}{m.author ? ' by ' + m.author.name : ''} · {fmtDT(m.createdAt)}{m.internal ? ' · staff only' : ''}</div>
                : (() => {
                  const end = lastOfRun(t.messages, t.messages.indexOf(m), (a, b) => a.fromStaff === b.fromStaff && !!a.internal === !!b.internal && a.author?.id === b.author?.id, (x) => x.kind === 'status');
                  const who = m.fromStaff ? 'staff' : 'member';
                  return <div key={m.id} className={'ahc-msg ' + (m.internal ? 'note' : who) + (end ? ' run-end' : ' run-mid')}>
                    <span className="ahc-av-slot">{end
                      ? (m.fromStaff ? <ChatAvatar staff /> : <ChatAvatar url={t.user?.avatarUrl} name={t.user?.name || 'Member'} />)
                      : <ChatAvatar hidden />}</span>
                    <div className="ahc-msg-col">
                      <span className="ahc-from">{m.internal ? <><Icon name="lock" size={12} />Internal note · {m.author?.name || 'Staff'}</> : m.fromStaff ? <>HYBRD Staff · {m.author?.name || 'Staff'}</> : (t.user?.name || 'Member')}</span>
                      <div className="ahc-bubble">{m.body}</div>
                      <span className="ahc-at muted">{fmtDT(m.createdAt)}</span>
                    </div>
                  </div>;
                })())}
            </div>
            <div className="ahc-compose">
              <div className="adm-seg" role="tablist" aria-label="Message type">
                <button role="tab" aria-selected={mode === 'reply'} className={mode === 'reply' ? 'on' : ''} onClick={() => setMode('reply')} data-testid="adm-help-mode-reply">Reply to member</button>
                <button role="tab" aria-selected={mode === 'note'} className={mode === 'note' ? 'on' : ''} onClick={() => setMode('note')} data-testid="adm-help-mode-note">Internal note</button>
              </div>
              <textarea rows={3} maxLength={HELP_REPLY_MAX} value={body} onChange={(e) => setBody(e.target.value)} className={mode === 'note' ? 'note' : ''}
                placeholder={mode === 'note' ? 'Only staff see internal notes.' : 'They see this as “HYBRD Staff” in their Help Center. Don’t share details about other people’s accounts.'} data-testid="adm-help-reply" />
              <div className="adm-row-r ahc-actions">
                {mode === 'reply' && t.status !== 'resolved' && t.status !== 'closed' && <button className="btn ghost sm" disabled={busy || !body.trim()} onClick={() => send(true)} data-testid="adm-help-send-resolve">Send & resolve</button>}
                <button className="btn y sm" disabled={busy || !body.trim()} onClick={() => send(false)} data-testid="adm-help-send">{mode === 'note' ? 'Add note' : 'Send reply'}</button>
              </div>
              {t.status === 'closed' && mode === 'reply' && <p className="muted small" style={{ margin: 0 }}>This ticket is closed: they can read your reply but can’t answer. Reopen it to let them reply.</p>}
            </div>
          </section>
        </div>
        <aside className="adm-split-side">
          <section className="adm-card">
            <h2>Status</h2>
            <div className="adm-status-btns">
              {(['open', 'in_progress', 'resolved', 'closed'] as HelpStatus[]).map((s) => <button key={s} className={'adm-stbtn ' + (t.status === s ? 'on ' + HELP_STAFF_STATUS[s].tone : '')} disabled={busy || t.status === s} onClick={() => setStatus(s)} data-testid={'adm-help-status-' + s}>{HELP_STAFF_STATUS[s].label}</button>)}
            </div>
            <p className="muted small" style={{ marginTop: -6 }}>{st.sub}.</p>
            <label className="field"><span>Assigned to</span>
              <select value={t.assignee?.id || ''} disabled={busy} onChange={(e) => run(() => backend.helpUpdate(t.id, { assignee: e.target.value || null }), e.target.value ? 'Assigned' : 'Unassigned')} data-testid="adm-help-assignee">
                <option value="">Unassigned</option>
                {(staff || []).map((s) => <option key={s.userId} value={s.userId}>{(s.person?.name || s.email || 'Staff') + (s.userId === me.userId ? ' (you)' : '') + ' · ' + (s.role === 'owner' ? 'Owner' : 'Moderator')}</option>)}
                {t.assignee && !(staff || []).some((s) => s.userId === t.assignee!.id) && <option value={t.assignee.id}>{t.assignee.name}</option>}
              </select>
            </label>
            {t.assignee?.id !== me.userId && <button className="btn ghost sm block" disabled={busy} onClick={() => run(() => backend.helpUpdate(t.id, { assignee: me.userId }), 'Assigned to you')}>Assign to me</button>}
          </section>
          <section className="adm-card">
            <h2>Member</h2>
            <dl className="adm-dl">
              <dt>Name</dt><dd><PersonName p={t.user} /></dd>
              {us && <><dt>Account</dt><dd><Chip tone={us.tone}>{us.label}</Chip></dd></>}
              <dt>Ticket</dt><dd className="mono">{t.code}</dd>
              <dt>Topic</dt><dd>{topicLabel(t.topic)}</dd>
              <dt>Last activity</dt><dd>{fmtDT(t.lastMessageAt)}</dd>
              {ctx.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{CTX_LABEL[k] || k}</dt><dd className="small">{typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)}</dd></div>)}
            </dl>
          </section>
          {t.otherTickets.length > 0 && <section className="adm-card">
            <h2>Their other tickets</h2>
            <div className="ahc-others">{t.otherTickets.map((o) => <Link key={o.id} to={'/help/' + encodeURIComponent(o.id)} className="ahc-other"><span className="ahc-code mono">{o.code}</span><span className="ahc-other-s">{o.subject}</span><Chip tone={HELP_STAFF_STATUS[o.status].tone}>{HELP_STAFF_STATUS[o.status].label}</Chip></Link>)}</div>
          </section>}
        </aside>
      </div>
    </div>
  );
}
