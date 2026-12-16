// Staff console: user directory (with the verified checkmark), a person's record, the moderation log and staff management.
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { askConfirm } from '../lib/confirm';
import { useToast } from '../lib/toast';
import { guidelineById } from '../lib/safety';
import { ACTION_LABEL, ACTION_TONE, can, canActOn, friendlyAdminError, liftable, ROLE_LABEL, ROLE_SUB, USER_STATUS, type EnforceAction, type StaffRole, type UserFilter, type UserRow } from './core';
import { ago, Chip, fmtD, fmtDT, useAdmin, useLoad } from './AdminApp';
import { EnforceSheet, LiftSheet } from './enforce';
import { DECISION_TITLE, Empty, Loading, LogLine, PageHead } from './pages';

const FILTERS: { v: UserFilter; label: string }[] = [{ v: 'all', label: 'Everyone' }, { v: 'verified', label: 'Verified' }, { v: 'warned', label: 'Warned' }, { v: 'restricted', label: 'Restricted' }, { v: 'suspended', label: 'Suspended' }, { v: 'terminated', label: 'Terminated' }, { v: 'staff', label: 'Staff' }];
const handle = (u: { username?: string | null; displayName?: string | null }) => (u.username ? '@' + u.username : u.displayName || 'this account');

/** Grant / remove the checkmark with a confirm. Owners only (the database enforces it too). */
function useVerify(after: () => void) {
  const { backend, bump } = useAdmin();
  const toast = useToast();
  return async (u: Pick<UserRow, 'id' | 'username' | 'displayName' | 'verified' | 'hasProfile' | 'status'>) => {
    const on = !u.verified;
    const ok = await askConfirm(on
      ? { title: 'Verify ' + handle(u) + '?', body: 'A verified checkmark shows next to their name everywhere in HYBRD: profile, friends, comments, messages and calls. Only verify people whose identity you’ve confirmed.', confirmLabel: 'Add checkmark', tone: 'caution', icon: 'usercheck', testid: 'adm-verify-confirm' }
      : { title: 'Remove ' + handle(u) + '’s checkmark?', body: 'The checkmark disappears from their name everywhere.', confirmLabel: 'Remove checkmark', tone: 'caution', icon: 'x', testid: 'adm-verify-confirm' });
    if (!ok) return;
    try { await backend.setVerified(u.id, on); toast(on ? handle(u) + ' is verified' : 'Checkmark removed'); after(); bump(); } catch (x) { toast(friendlyAdminError(x)); }
  };
}

export function UsersPage() {
  const { backend, me } = useAdmin();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const f = (sp.get('f') as UserFilter) || 'all';
  const [q, setQ] = useState(sp.get('q') || '');
  const set = (k: string, v: string | null) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const { data, err, reload } = useLoad(() => backend.users(sp.get('q') || '', f), [sp.get('q'), f]);
  const verify = useVerify(reload);
  const owner = can(me.role, 'verify');
  return (
    <div data-testid="adm-users">
      <PageHead title="Users" sub={owner ? 'Search accounts, check their standing and manage verified checkmarks.' : 'Search accounts and check their standing.'} />
      <div className="adm-filters">
        <form onSubmit={(e) => { e.preventDefault(); set('q', q.trim() || null); }} className="adm-search inline grow"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={can(me.role, 'emails') ? 'Username, name or email' : 'Username or name'} aria-label="Search users" data-testid="adm-user-search" /></form>
        <div className="adm-seg scroll" role="tablist">{FILTERS.map((x) => <button key={x.v} role="tab" aria-selected={f === x.v} className={f === x.v ? 'on' : ''} onClick={() => set('f', x.v === 'all' ? null : x.v)}>{x.label}</button>)}</div>
      </div>
      {!data ? <Loading err={err} onRetry={reload} /> : data.length === 0 ? <Empty icon="search" title="No one found" sub="Try another name or filter." /> : (
        <div className="adm-table adm-box" role="table" aria-label="Users">
          <div className="adm-tr adm-th" role="row"><span>Member</span><span>Status</span><span>Joined</span><span>Flags</span><span className="r">Verified</span></div>
          {data.map((u) => (
            <div key={u.id} className="adm-tr" role="row" data-testid={'adm-user-' + (u.username || u.id)}>
              <button className="adm-usercell" onClick={() => nav('/users/' + encodeURIComponent(u.id))}>
                <span className="adm-av">{(u.displayName || u.username || '?').slice(0, 1).toUpperCase()}</span>
                <span className="adm-usercell-t"><span className="adm-name"><b>{u.displayName || (u.hasProfile ? u.username : 'No social profile')}</b>{u.verified && <VerifiedBadge size={14} />}</span><span className="muted small">{u.username ? '@' + u.username : ''}{u.email ? (u.username ? ' · ' : '') + u.email : ''}</span></span>
              </button>
              <span><Chip tone={USER_STATUS[u.status].tone}>{USER_STATUS[u.status].label}</Chip>{u.suspendedUntil && u.status === 'suspended' ? <span className="muted small"> until {fmtD(u.suspendedUntil)}</span> : null}</span>
              <span className="muted small adm-hide-sm">{fmtD(u.createdAt)}</span>
              <span className="adm-chips">{u.staffRole && <Chip tone="info">{ROLE_LABEL[u.staffRole]}</Chip>}{u.warnings > 0 && <Chip tone="warn">{u.warnings} warn</Chip>}{u.openReports > 0 && <Chip tone="bad">{u.openReports} open</Chip>}</span>
              <span className="r">
                {owner ? (
                  <button className={'adm-vbtn' + (u.verified ? ' on' : '')} disabled={!u.hasProfile || (!u.verified && u.status === 'terminated')} title={!u.hasProfile ? 'Needs a social profile first' : u.status === 'terminated' ? 'Terminated accounts can’t be verified' : ''} onClick={() => verify(u)} data-testid={'adm-verify-' + (u.username || u.id)} aria-pressed={u.verified}>
                    {u.verified ? <><VerifiedBadge size={14} />Verified</> : <><Icon name="plus" size={14} />Verify</>}
                  </button>
                ) : u.verified ? <VerifiedBadge size={16} /> : <span className="muted small">—</span>}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function UserPage() {
  const { id = '' } = useParams();
  const { backend, me } = useAdmin();
  const { data: u, err, reload } = useLoad(() => backend.user(id), [id]);
  const [enf, setEnf] = useState<EnforceAction | null>(null);
  const [lift, setLift] = useState<null | { id: string; action: string }>(null);
  const verify = useVerify(reload);
  if (!u) return <Loading err={err} onRetry={reload} />;
  const target = { id: u.id, name: u.displayName || u.username || 'HYBRD user', username: u.username, staffRole: u.staffRole };
  const gate = canActOn(me, target);
  const active = u.decisions.filter((d) => liftable(d));
  return (
    <div data-testid="adm-user">
      <PageHead back="/users" title={u.displayName || u.username || 'HYBRD user'} sub={(u.username ? '@' + u.username + ' · ' : '') + 'joined ' + fmtD(u.createdAt) + (u.email ? ' · ' + u.email : '')} />
      <div className="adm-split">
        <div className="adm-split-main">
          <section className="adm-card adm-profile">
            <span className="adm-av xl">{target.name.slice(0, 1).toUpperCase()}</span>
            <div>
              <h2 className="adm-name">{target.name}{u.verified && <VerifiedBadge size={20} />}</h2>
              <div className="adm-chips"><Chip tone={USER_STATUS[u.status].tone}>{USER_STATUS[u.status].label}</Chip>{u.staffRole && <Chip tone="info">{ROLE_LABEL[u.staffRole]}</Chip>}{u.isMinor && <Chip tone="warn">Under 18</Chip>}{u.privacy && <Chip>{u.privacy}</Chip>}{!u.hasProfile && <Chip>No social profile</Chip>}</div>
              {u.publicBio && <p className="adm-prose">{u.publicBio}</p>}
              <p className="muted small">{u.friendCount} friends · {u.postCount} posts · {u.filed} requests filed{u.verifiedAt ? ' · verified ' + fmtD(u.verifiedAt) : ''}</p>
            </div>
          </section>
          <section className="adm-card">
            <h2>Enforcement history</h2>
            {u.decisions.length === 0 ? <Empty icon="check" title="Clean record" sub="No warnings or actions." /> : (
              <ol className="adm-timeline">{u.decisions.map((d) => (
                <li key={d.id}><span className="adm-tl-dot" /><div>
                  <Chip tone={ACTION_TONE(d.action)}>{ACTION_LABEL[d.action] || d.action}</Chip> <span className="muted small">{fmtDT(d.createdAt)} by {d.moderator?.name || 'staff'}{d.guideline ? ' · ' + guidelineById(d.guideline).title : ''}{d.endsAt ? ' · until ' + fmtD(d.endsAt) : ''}{d.reversedAt ? ' · lifted ' + fmtD(d.reversedAt) : ''}{d.action === 'warn' && d.acknowledgedAt ? ' · seen ' + fmtD(d.acknowledgedAt) : ''}</span>
                  {d.note && <p className="adm-prose">{d.note}</p>}
                  {d.internal && <p className="muted small"><Icon name="lock" size={12} /> {d.internal}</p>}
                  {d.contentPreview && <blockquote className="adm-quote">{d.contentPreview}</blockquote>}
                  {d.appeal && <p className="small"><Chip tone="info">Appeal {d.appeal.status.replace('_', ' ')}</Chip> {d.appeal.body}</p>}
                </div></li>
              ))}</ol>
            )}
          </section>
          <section className="adm-card">
            <h2>Cases about this person</h2>
            {u.cases.length === 0 ? <p className="muted small">None.</p> : <div className="adm-list">{u.cases.map((c) => <Link key={c.store + c.id} className="adm-mini" to={'/case/' + c.store + '/' + encodeURIComponent(c.id)}><b>{c.title}</b><span className="muted small">{ago(c.createdAt)} · {c.status.replace('_', ' ')}</span></Link>)}</div>}
          </section>
        </div>
        <aside className="adm-split-side">
          <section className="adm-card">
            <h2>Verified checkmark</h2>
            <div className="adm-vrow"><VerifiedBadge size={28} /><span className="small">{u.verified ? 'Shows next to their name everywhere in HYBRD.' : 'Not verified.'}</span></div>
            {can(me.role, 'verify') ? <button className={'btn block sm ' + (u.verified ? 'ghost' : 'y')} disabled={!u.hasProfile || (!u.verified && u.status === 'terminated')} onClick={() => verify(u)} data-testid="adm-verify-toggle">{u.verified ? 'Remove checkmark' : 'Verify this account'}</button> : <p className="muted small">Owners manage checkmarks.</p>}
            {!u.hasProfile && <p className="muted small">They need a Friends & Stories profile before they can be verified.</p>}
          </section>
          <section className="adm-card">
            <h2>Take action</h2>
            {!gate.ok ? <p className="muted small">{gate.why}</p> : (
              <div className="adm-actgrid">
                <button className="btn sm adm-btn-caution" onClick={() => setEnf('warn')} data-testid="adm-user-warn">Warn</button>
                <button className="btn sm adm-btn-caution" onClick={() => setEnf('restrict_messaging')}>Restrict messaging</button>
                <button className="btn sm adm-btn-caution" onClick={() => setEnf('suspend')} data-testid="adm-user-suspend">Suspend</button>
                {can(me.role, 'terminate') && <button className="btn sm adm-btn-danger" onClick={() => setEnf('terminate')} data-testid="adm-user-terminate">Terminate</button>}
              </div>
            )}
            {active.map((d) => (d.action !== 'terminate' || can(me.role, 'reinstate')) && <button key={d.id} className="btn ghost sm block" onClick={() => setLift({ id: d.id, action: d.action })} data-testid={'adm-lift-' + d.action}>{DECISION_TITLE(d.action)}</button>)}
          </section>
        </aside>
      </div>
      {enf && <EnforceSheet target={target} preset={enf} onClose={() => setEnf(null)} onDone={reload} />}
      {lift && <LiftSheet decision={lift} who={handle(u)} onClose={() => setLift(null)} onDone={reload} />}
    </div>
  );
}

export function LogPage() {
  const { backend } = useAdmin();
  const { data, err, reload } = useLoad(() => backend.log({ limit: 200 }), []);
  const [f, setF] = useState('all');
  const rows = (data || []).filter((l) => f === 'all' || (f === 'enf' ? ['warn', 'restrict_messaging', 'suspend', 'terminate'].includes(l.action) : f === 'rev' ? ['lift', 'reinstate', 'appeal_reversed'].includes(l.action) : f === 'ver' ? l.action === 'verify' || l.action === 'unverify' : l.action.startsWith('staff')));
  return (
    <div data-testid="adm-log">
      <PageHead title="Moderation log" sub="Every decision staff make, newest first. Entries can’t be edited or deleted." />
      <div className="adm-filters"><div className="adm-seg scroll">{[['all', 'All'], ['enf', 'Enforcement'], ['rev', 'Lifted & reinstated'], ['ver', 'Verification'], ['staff', 'Staff changes']].map(([v, l]) => <button key={v} className={f === v ? 'on' : ''} onClick={() => setF(v)}>{l}</button>)}</div></div>
      {!data ? <Loading err={err} onRetry={reload} /> : rows.length === 0 ? <Empty icon="file" title="Nothing logged yet" /> : (
        <div className="adm-list adm-box">{rows.map((l) => <div key={l.id} className="adm-logrow"><LogLine l={l} />{(l.note || l.internal) && <p className="small adm-lognote">{l.note}{l.internal && <span className="muted"> · <Icon name="lock" size={11} /> {l.internal}</span>}</p>}</div>)}</div>
      )}
    </div>
  );
}

export function StaffPage() {
  const { backend, me, bump } = useAdmin();
  const toast = useToast();
  const { data, err, reload } = useLoad(() => backend.staff(), []);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole>('moderator');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const owners = (data || []).filter((s) => s.role === 'owner').length;
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setMsg('Enter their HYBRD account email.'); return; }
    if (!(await askConfirm({ title: 'Make ' + email.trim() + ' ' + (role === 'owner' ? 'an owner' : 'a moderator') + '?', body: ROLE_SUB[role] + ' They sign in here with their HYBRD account.', confirmLabel: 'Add to staff', tone: 'caution', icon: 'useradd' }))) return;
    setBusy(true);
    try { await backend.addStaff(email.trim(), role); toast('Added to staff'); setEmail(''); reload(); bump(); } catch (x) { setMsg(friendlyAdminError(x)); } finally { setBusy(false); }
  };
  const change = async (id: string, name: string, r: StaffRole) => {
    if (!(await askConfirm({ title: 'Make ' + name + ' ' + (r === 'owner' ? 'an owner' : 'a moderator') + '?', body: ROLE_SUB[r], confirmLabel: 'Change role', tone: 'caution' }))) return;
    try { await backend.setStaffRole(id, r); toast('Role changed'); reload(); } catch (x) { toast(friendlyAdminError(x)); }
  };
  const remove = async (id: string, name: string) => {
    if (!(await askConfirm({ title: 'Remove ' + name + ' from staff?', body: 'They lose access to this console right away. Their past actions stay in the log.', confirmLabel: 'Remove from staff', tone: 'danger', icon: 'trash' }))) return;
    try { await backend.removeStaff(id); toast('Removed from staff'); reload(); bump(); } catch (x) { toast(friendlyAdminError(x)); }
  };
  return (
    <div data-testid="adm-staff">
      <PageHead title="Staff" sub="Who can open this console, and what they can do." />
      <div className="adm-roles">{(['owner', 'moderator'] as StaffRole[]).map((r) => <div key={r} className="adm-card"><span className={'adm-role ' + r}>{ROLE_LABEL[r]}</span><p className="small">{ROLE_SUB[r]}</p></div>)}</div>
      <section className="adm-card">
        <h2>Add a staff member</h2>
        <p className="muted small">They need a HYBRD account first (they can sign up in the app). Then add them by the email on that account.</p>
        <form className="adm-addstaff" onSubmit={add}>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="their@email.com" aria-label="Email" data-testid="adm-staff-email" />
          <select value={role} onChange={(e) => setRole(e.target.value as StaffRole)} aria-label="Role"><option value="moderator">Moderator</option><option value="owner">Owner</option></select>
          <button className="btn y" disabled={busy} data-testid="adm-staff-add">Add</button>
        </form>
        {msg && <div className="adm-alert bad" role="alert">{msg}</div>}
      </section>
      {!data ? <Loading err={err} onRetry={reload} /> : (
        <div className="adm-list adm-box">{data.map((s) => {
          const name = s.person?.name || s.email || 'Staff member';
          const self = s.userId === me.userId;
          const lastOwner = s.role === 'owner' && owners <= 1;
          return (
            <div key={s.userId} className="adm-staffrow">
              <span className="adm-av">{name.slice(0, 1).toUpperCase()}</span>
              <span className="adm-usercell-t"><b>{name}{self ? ' (you)' : ''}</b><span className="muted small">{s.email || ''}{s.person?.username ? ' · @' + s.person.username : ''} · since {fmtD(s.createdAt)}{s.addedBy ? ' · added by ' + s.addedBy.name : ''}</span></span>
              <span className={'adm-role ' + s.role}>{ROLE_LABEL[s.role]}</span>
              <span className="adm-row-r">
                <button className="btn ghost sm" disabled={lastOwner} title={lastOwner ? 'HYBRD always needs at least one owner' : ''} onClick={() => change(s.userId, name, s.role === 'owner' ? 'moderator' : 'owner')}>{s.role === 'owner' ? 'Make moderator' : 'Make owner'}</button>
                <button className="btn ghost sm adm-danger-text" disabled={lastOwner} onClick={() => remove(s.userId, name)}>Remove</button>
              </span>
            </div>
          );
        })}</div>
      )}
    </div>
  );
}
