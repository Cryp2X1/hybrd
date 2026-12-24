// HYBRD Staff console (/hybrd/admin/): its own login, layout and routes; none of the consumer app's shell, tab bar,
// onboarding or beta gate. Live builds talk to Supabase (admin_* RPCs, staff checked by the database). Local-mode copies
// (no backend configured) run a clearly labelled demo with sample data instead.
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { isBackendConfigured } from '../lib/config';
import { APP_BUILD } from '../lib/version';
import { browserKV, readDemoCases } from '../lib/support';
import { can, friendlyAdminError, ROLE_LABEL, type Me } from './core';
import { LiveAdmin, type AdminBackend } from './api';
import '../admin.css';

const Dashboard = lazy(() => import('./pages').then((m) => ({ default: m.DashboardPage })));
const Cases = lazy(() => import('./pages').then((m) => ({ default: m.CasesPage })));
const CaseView = lazy(() => import('./pages').then((m) => ({ default: m.CasePage })));
const Appeals = lazy(() => import('./pages').then((m) => ({ default: m.AppealsPage })));
const Users = lazy(() => import('./users').then((m) => ({ default: m.UsersPage })));
const UserView = lazy(() => import('./users').then((m) => ({ default: m.UserPage })));
const Log = lazy(() => import('./users').then((m) => ({ default: m.LogPage })));
const Staff = lazy(() => import('./users').then((m) => ({ default: m.StaffPage })));
const HelpTickets = lazy(() => import('./help').then((m) => ({ default: m.HelpTicketsPage })));
const HelpTicket = lazy(() => import('./help').then((m) => ({ default: m.HelpTicketPage })));
const Code = lazy(() => import('./code').then((m) => ({ default: m.CodePage })));
const BotWatch = lazy(() => import('./botwatch').then((m) => ({ default: m.BotWatchPage })));
const BotCase = lazy(() => import('./botwatch').then((m) => ({ default: m.BotCasePage })));
const Insights = lazy(() => import('./insights').then((m) => ({ default: m.InsightsPage })));

interface AdminCtx { backend: AdminBackend; me: Me; signOut(reason?: string): Promise<void>; bump(): void; version: number }
const Ctx = createContext<AdminCtx>(null as unknown as AdminCtx);
export const useAdmin = () => useContext(Ctx);

const DEMO_KEY = 'hybrd:admin-demo:v1';
const CODE_DEMO_KEY = 'hybrd:admin-code-demo:v1';
const IDLE_MS = 30 * 60_000;
// The demo is compiled in ONLY for preview builds (VITE_ADMIN_DEMO=1 npm run build). Production builds contain no demo
// code or demo accounts at all, and even a preview build uses the demo only when no backend is configured.
declare const __ADMIN_DEMO__: boolean;
const ADMIN_DEMO: boolean = typeof __ADMIN_DEMO__ !== 'undefined' && __ADMIN_DEMO__; // VITE_ADMIN_DEMO=1 at build time
const DEMO_ME_ID = 'demo-me';
type DemoAccount = { email: string; password: string; role: string | null; label: string };
export const demoAllowed = () => ADMIN_DEMO && !isBackendConfigured();

async function makeBackend(): Promise<AdminBackend> {
  if (!__ADMIN_DEMO__ || isBackendConfigured()) {
    if (!isBackendConfigured()) throw new Error('This copy of HYBRD has no server configured, so the staff console can’t sign anyone in.');
    return LiveAdmin.create();
  }
  const { DemoAdmin } = await import('./demo');
  type AdminDemoState = import('./demo').AdminDemoState;
  return new DemoAdmin({
    load: () => { try { const v = JSON.parse(localStorage.getItem(DEMO_KEY) || 'null'); return v?.v === 1 ? (v as AdminDemoState) : null; } catch { return null; } },
    save: (s) => { try { localStorage.setItem(DEMO_KEY, JSON.stringify(s)); } catch { /* full */ } },
    deviceCases: () => readDemoCases(browserKV),
    helpKV: browserKV,
    codeLoad: () => { try { const v = JSON.parse(localStorage.getItem(CODE_DEMO_KEY) || 'null'); return v?.v === 1 ? v : null; } catch { return null; } },
    codeSave: (s) => { try { localStorage.setItem(CODE_DEMO_KEY, JSON.stringify(s)); } catch { /* full */ } },
    onDeviceDecision: async (d) => {
      const { makeSafetyDemo } = await import('../lib/safetyStore');
      await makeSafetyDemo().simulateDecision!({ kind: d.kind, guideline: d.guideline, note: d.note, days: d.days });
    },
  });
}

export default function AdminApp() {
  const [backend, setBackend] = useState<AdminBackend | null>(null);
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [notStaff, setNotStaff] = useState<string>('');
  const [notice, setNotice] = useState('');
  const [version, setVersion] = useState(0);
  useEffect(() => { document.title = 'HYBRD Staff'; makeBackend().then(setBackend).catch((e) => { setNotice(friendlyAdminError(e)); setMe(null); }); }, []);
  useEffect(() => {
    if (!backend) return;
    backend.restore().then(setMe).catch((e) => { if (/not_staff/.test(String(e?.message))) setNotStaff('Your staff access isn’t active.'); else setNotice(friendlyAdminError(e)); setMe(null); });
  }, [backend]);
  const signOut = useCallback(async (reason?: string) => { if (backend) await backend.signOut(); setMe(null); setNotStaff(''); setNotice(reason || ''); }, [backend]);

  // Session handling: sign out after 30 minutes without input; re-check staff access when the tab comes back.
  const last = useRef(Date.now());
  useEffect(() => {
    if (!me || !backend) return;
    const touch = () => { last.current = Date.now(); };
    const evs = ['pointerdown', 'keydown', 'scroll'];
    evs.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const t = window.setInterval(() => { if (Date.now() - last.current > IDLE_MS) signOut('You were signed out after 30 minutes without activity.'); }, 30_000);
    const vis = () => { if (document.visibilityState === 'visible') backend.whoami().then((m) => setMe((x) => (x && x.role === m.role ? x : m))).catch((e) => { if (/not_staff|JWT|session/i.test(String(e?.message))) signOut(/not_staff/.test(String(e?.message)) ? 'Your staff access was removed.' : 'Your session ended. Sign in again.'); }); };
    document.addEventListener('visibilitychange', vis);
    return () => { evs.forEach((e) => window.removeEventListener(e, touch)); window.clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [me, backend, signOut]);

  if (!backend || me === undefined) return <div className="adm-splash"><span className="brand-mark">H</span></div>;
  if (notStaff) return <NotAuthorized why={notStaff} onSignOut={() => signOut()} />;
  if (!me) return <Login backend={backend} notice={notice} onIn={(m) => { setNotice(''); last.current = Date.now(); setMe(m); }} />;
  return (
    <Ctx.Provider value={{ backend, me, signOut, bump: () => setVersion((v) => v + 1), version }}>
      <Shell />
    </Ctx.Provider>
  );
}

function NotAuthorized({ why, onSignOut }: { why: string; onSignOut: () => void }) {
  return (
    <div className="adm-login"><div className="adm-login-card" data-testid="adm-not-authorized">
      <div className="adm-lock bad"><Icon name="lock" size={26} /></div>
      <h1>Not authorized</h1>
      <p>{why} This console is only for HYBRD staff. If you should have access, ask an owner to add you.</p>
      <button className="btn y block" onClick={onSignOut}>Sign out</button>
      <a className="btn ghost block" href={import.meta.env.BASE_URL}>Open the HYBRD app</a>
    </div></div>
  );
}

function Login({ backend, notice, onIn }: { backend: AdminBackend; notice: string; onIn: (m: Me) => void }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState(notice);
  const [forgot, setForgot] = useState(false);
  const demo = backend.kind === 'demo';
  const accounts: DemoAccount[] = demo ? (backend as unknown as { accounts: DemoAccount[] }).accounts || [] : [];
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault(); setErr(''); setInfo('');
    if (!email.trim() || (!forgot && !pw)) { setErr(forgot ? 'Enter your staff email.' : 'Enter your email and password.'); return; }
    setBusy(true);
    try {
      if (forgot) { await backend.sendReset(email); setInfo('If that email has an account, a reset link is on its way. After resetting, come back here to sign in.'); setForgot(false); }
      else onIn(await backend.signIn(email, pw, keep));
    } catch (x) { setErr(friendlyAdminError(x)); } finally { setBusy(false); }
  };
  return (
    <div className="adm-login">
      <aside className="adm-login-side" aria-hidden="true">
        <div className="adm-side-brand"><span className="brand-mark">H</span><span><b>HYBRD</b><span>Staff console</span></span></div>
        <div className="adm-side-copy">
          <h2>Keep HYBRD safe</h2>
          <ul>
            <li><Icon name="flag" size={18} />Misconduct claims, content reports and app issues in one queue</li>
            <li><Icon name="shield" size={18} />Warnings, suspensions and terminations tied to the Community Guidelines</li>
            <li><VerifiedBadge size={18} />Verified checkmarks for real athletes and coaches</li>
            <li><Icon name="file" size={18} />Every action logged: who, what, when and why</li>
          </ul>
        </div>
        <p className="adm-side-foot">Authorized HYBRD staff only. Activity is logged.</p>
      </aside>
      <main className="adm-login-main">
        <form className="adm-login-card" onSubmit={submit} data-testid="adm-login">
          <div className="adm-login-brand"><span className="brand-mark">H</span><span className="adm-kicker">HYBRD Staff</span></div>
          <h1>{forgot ? 'Reset password' : 'Sign in'}</h1>
          <p className="muted">{forgot ? 'We’ll email a link to reset your HYBRD password.' : 'Use your HYBRD account. Only accounts on the staff list can open the console.'}</p>
          {info && <div className="adm-alert info" role="status">{info}</div>}
          {err && <div className="adm-alert bad" role="alert" data-testid="adm-login-err">{err}</div>}
          <label className="field"><span>Email</span><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" data-testid="adm-email" /></label>
          {!forgot && <label className="field"><span>Password</span><span className="adm-pw"><input type={show ? 'text' : 'password'} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} data-testid="adm-password" /><button type="button" className="adm-pw-eye" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}><Icon name={show ? 'eyeoff' : 'eye'} size={18} /></button></span></label>}
          {!forgot && <label className="adm-check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /><span>Keep me signed in on this device</span></label>}
          <button className="btn y block" disabled={busy} data-testid="adm-signin">{busy ? 'Please wait…' : forgot ? 'Send reset link' : 'Sign in'}</button>
          <button type="button" className="adm-link" onClick={() => { setForgot((f) => !f); setErr(''); }}>{forgot ? 'Back to sign in' : 'Forgot password?'}</button>
          {demo && (
            <div className="adm-demo" data-testid="adm-demo-box">
              <div className="adm-demo-h"><span className="adm-chip warn">Demo</span><b>Preview with sample data</b></div>
              <p className="muted small">This copy of HYBRD isn’t connected to a server, so the console runs a demo on this device. These accounts only exist here and never work on the live site.</p>
              <div className="adm-demo-accts">
                {accounts.map((a) => <button type="button" key={a.email} className="adm-demo-acct" onClick={() => { setEmail(a.email); setPw(a.password); setErr(''); }} data-testid={'adm-demo-' + (a.role || 'none')}><b>{a.label}</b><span className="mono">{a.email}</span><span className="mono muted">{a.password}</span></button>)}
              </div>
            </div>
          )}
          <p className="adm-login-foot muted small">Build {APP_BUILD} · <a className="adm-link" href={import.meta.env.BASE_URL}>HYBRD app</a></p>
        </form>
      </main>
    </div>
  );
}

const NAV: { to: string; label: string; icon: string; end?: boolean; owner?: boolean; count?: 'misconduct' | 'app' | 'reports' | 'appeals' | 'help' | 'bots' }[] = [
  { to: '/', label: 'Dashboard', icon: 'home', end: true },
  { to: '/help', label: 'Help tickets', icon: 'chat', count: 'help' },
  { to: '/cases/misconduct', label: 'Misconduct', icon: 'alert', count: 'misconduct' },
  { to: '/cases/reports', label: 'Content reports', icon: 'flag', count: 'reports' },
  { to: '/cases/app-issues', label: 'App issues', icon: 'bolt', count: 'app' },
  { to: '/appeals', label: 'Appeals', icon: 'refresh', count: 'appeals' },
  { to: '/bots', label: 'Bot & scam watch', icon: 'target', count: 'bots' },
  { to: '/users', label: 'Users', icon: 'users' },
  { to: '/log', label: 'Moderation log', icon: 'file' },
  { to: '/staff', label: 'Staff', icon: 'shield', owner: true },
  { to: '/code', label: 'Code', icon: 'code', owner: true },
  { to: '/insights', label: 'Insights', icon: 'globe', owner: true },
];

function Shell() {
  const { me, signOut, backend, version } = useAdmin();
  const loc = useLocation();
  const nav = useNavigate();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [q, setQ] = useState('');
  useEffect(() => { backend.dashboard().then((d) => setCounts((c) => ({ ...c, misconduct: d.misconductOpen, app: d.appIssuesOpen, reports: d.reportsOpen, appeals: d.appealsOpen }))).catch(() => undefined); }, [backend, version, loc.pathname]);
  // Help tickets badge: open + in progress. Hidden if the Help Center migration isn't on the server yet.
  useEffect(() => { backend.helpCounts().then((h) => setCounts((c) => ({ ...c, help: h.open + h.inProgress }))).catch(() => undefined); }, [backend, version, loc.pathname]);
  // Bot & scam watch badge: open reviews. Hidden if the v2.1 migration isn't on the server yet.
  useEffect(() => { backend.riskCounts().then((r) => setCounts((c) => ({ ...c, bots: r.open }))).catch(() => undefined); }, [backend, version, loc.pathname]);
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  const items = NAV.filter((n) => !n.owner || can(me.role, 'staff'));
  const name = me.person?.name || me.email;
  return (
    <div className="adm-shell">
      <nav className="adm-side" aria-label="Staff console">
        <div className="adm-side-top"><span className="brand-mark">H</span><span><b>HYBRD</b><span className="adm-kicker">Staff</span></span></div>
        <div className="adm-nav">
          {items.map((n) => <NavLink key={n.to} to={n.to} end={n.end} data-testid={'adm-nav-' + n.to.replace(/\W+/g, '') }><Icon name={n.icon} size={18} /><span>{n.label}</span>{n.count && counts[n.count] ? <span className="adm-count">{counts[n.count]}</span> : null}</NavLink>)}
        </div>
        <div className="adm-side-me">
          <div className="adm-me"><span className="adm-av">{name.slice(0, 1).toUpperCase()}</span><span className="adm-me-t"><b>{name}</b><span className={'adm-role ' + me.role}>{ROLE_LABEL[me.role]}</span></span></div>
          <button className="btn ghost sm block" onClick={() => signOut()} data-testid="adm-signout"><Icon name="back" size={16} />Sign out</button>
          {backend.kind === 'demo' && <DemoReset />}
        </div>
      </nav>
      <div className="adm-main">
        <header className="adm-top">
          <span className="adm-top-brand"><span className="brand-mark">H</span><b>Staff</b></span>
          <form className="adm-search" onSubmit={(e) => { e.preventDefault(); nav('/users?q=' + encodeURIComponent(q.trim())); }} role="search">
            <Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={can(me.role, 'emails') ? 'Find a user by username, name or email' : 'Find a user by username or name'} aria-label="Find a user" />
          </form>
          {backend.kind === 'demo' && <span className="adm-chip warn adm-demo-chip" title="Sample data on this device">Demo data</span>}
          <span className={'adm-role ' + me.role + ' adm-top-role'}>{ROLE_LABEL[me.role]}</span>
          <button className="icon-btn adm-top-out" onClick={() => signOut()} aria-label="Sign out"><Icon name="back" size={18} /></button>
        </header>
        <div className="adm-tabs" role="navigation" aria-label="Sections">
          {items.map((n) => <NavLink key={n.to} to={n.to} end={n.end}><Icon name={n.icon} size={16} />{n.label}{n.count && counts[n.count] ? <span className="adm-count">{counts[n.count]}</span> : null}</NavLink>)}
        </div>
        <main className="adm-content">
          <Suspense fallback={<div className="adm-loading">Loading…</div>}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/cases/:kind" element={<Cases />} />
              <Route path="/case/:store/:id" element={<CaseView />} />
              <Route path="/appeals" element={<Appeals />} />
              <Route path="/help" element={<HelpTickets />} />
              <Route path="/help/:id" element={<HelpTicket />} />
              <Route path="/bots" element={<BotWatch />} />
              <Route path="/bots/:id" element={<BotCase />} />
              <Route path="/users" element={<Users />} />
              <Route path="/users/:id" element={<UserView />} />
              <Route path="/log" element={<Log />} />
              <Route path="/staff" element={can(me.role, 'staff') ? <Staff /> : <OwnerOnly />} />
              <Route path="/code/*" element={can(me.role, 'code') ? <Code /> : <OwnerOnly />} />
              <Route path="/insights" element={can(me.role, 'staff') ? <Insights /> : <OwnerOnly />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  );
}

function OwnerOnly() { return <div className="adm-empty"><Icon name="lock" size={28} /><h2>Owners only</h2><p className="muted">Ask an owner if you need this.</p></div>; }
function DemoReset() {
  const { backend, bump } = useAdmin();
  return <button className="adm-link small" onClick={() => { (backend as unknown as { reset(): void }).reset(); bump(); }}>Reset demo data</button>;
}

// ---------- small shared bits ----------
export function Chip({ tone = 'mut', children }: { tone?: string; children: ReactNode }) { return <span className={'adm-chip ' + tone}>{children}</span>; }
export function PersonName({ p, link = true }: { p?: { id: string; name: string; username?: string | null; verified?: boolean } | null; link?: boolean }) {
  const nav = useNavigate();
  if (!p) return <span className="muted">—</span>;
  const inner = <><b>{p.name}</b>{p.verified && <VerifiedBadge size={14} />}{p.username && <span className="muted"> @{p.username}</span>}{p.id === DEMO_ME_ID && <Chip tone="info">this device</Chip>}</>;
  return link ? <button className="adm-person" onClick={(e) => { e.stopPropagation(); nav('/users/' + encodeURIComponent(p.id)); }}>{inner}</button> : <span className="adm-person">{inner}</span>;
}
export const ago = (t: number, now = Date.now()) => {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return 'just now'; const m = Math.round(s / 60); if (m < 60) return m + 'm ago'; const h = Math.round(m / 60); if (h < 24) return h + 'h ago';
  const d = Math.round(h / 24); return d < 30 ? d + 'd ago' : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};
export const fmtDT = (t: number) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
export const fmtD = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | null; err: string; reload: () => void; loading: boolean } {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [n, setN] = useState(0);
  const { version } = useAdmin();
  useEffect(() => {
    let alive = true; setLoading(true);
    fn().then((d) => { if (alive) { setData(d); setErr(''); } }).catch((e) => { if (alive) setErr(friendlyAdminError(e)); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [...deps, n, version]); // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => ({ data, err, loading, reload: () => setN((x) => x + 1) }), [data, err, loading]);
}
