// HYBRD Staff › Code (owner only). The app's full source (the snapshot built with this release), a code editor, and
// draft history, behind a SECOND lock: its own username + password that an owner sets up here the first time. The lock
// is checked by the database (code_* RPCs, owner-only, rate limited, sessions that expire); this screen only keeps the
// session token in memory, so reloading, leaving Code, 10 idle minutes or 60 minutes always lock it again.
// Saving never publishes anything: each save is a draft revision for review, download and a later, approved deploy.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/ui';
import { askConfirm } from '../lib/confirm';
import { useToast } from '../lib/toast';
import { useAdmin, ago, fmtDT, Chip } from './AdminApp';
import { PageHead, Loading } from './pages';
import { friendlyAdminError } from './core';
import {
  buildExport, buildPatch, buildTree, byteLength, diffStats, draftStale, DRAFT_STATUS_LABEL, fmtBytes, hunks, lineDiff, lockFailText, MAX_DRAFT_BYTES, openDrafts,
  passwordStrength, searchSource, validateLock, type Draft, type LockFail, type LockStatus, type SourceBundle, type SrcAsset, type SrcFile, type TreeNode, type Unlocked,
} from './codeCore';
import '../admin-code.css';

const CodeEditor = lazy(() => import('./codeEditor'));
const HIDDEN_RELOCK_MS = 2 * 60_000;
const isLocked = (e: unknown) => /code_locked|locked itself/.test(String((e as Error)?.message || e));
const download = (name: string, text: string, type = 'text/plain') => {
  const url = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};
const baseName = (p: string) => p.split('/').pop() || p;
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');

// ====================================================================================================================
export function CodePage() {
  const { backend } = useAdmin();
  const code = backend.code;
  const [status, setStatus] = useState<LockStatus | null>(null);
  const [err, setErr] = useState('');
  const [session, setSession] = useState<Unlocked | null>(null);
  const [notice, setNotice] = useState('');
  const tok = useRef<string | null>(null);
  const last = useRef(Date.now());

  const refresh = useCallback(() => { setErr(''); code.status().then(setStatus).catch((e) => setErr(friendlyAdminError(e))); }, [code]);
  useEffect(() => { document.title = 'Code · HYBRD Staff'; refresh(); return () => { document.title = 'HYBRD Staff'; }; }, [refresh]);
  const lock = useCallback((why = '') => {
    const t = tok.current; tok.current = null; setSession(null); setNotice(why);
    if (t) code.relock(t).catch(() => undefined);
    refresh();
  }, [code, refresh]);
  const opened = (s: Unlocked) => { tok.current = s.token; last.current = Date.now(); setNotice(''); setSession(s); };

  // Leaving the Code section (or signing out) always locks it.
  useEffect(() => () => { const t = tok.current; tok.current = null; if (t) code.relock(t).catch(() => undefined); }, [code]);
  // 10 minutes without activity, 60 minutes at most, or a couple of minutes in the background → locked.
  useEffect(() => {
    if (!session) return;
    const idleMs = (status?.idleMinutes || 10) * 60_000;
    const touch = () => { last.current = Date.now(); };
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    evs.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const iv = window.setInterval(() => {
      if (Date.now() - last.current > idleMs) lock('Code locked itself after ' + (status?.idleMinutes || 10) + ' minutes without activity.');
      else if (session.expiresAt && Date.now() >= session.expiresAt) lock('Code locks after ' + (status?.maxMinutes || 60) + ' minutes. Unlock it again to keep going.');
    }, 5_000);
    let hiddenAt = 0;
    const vis = () => { if (document.visibilityState === 'hidden') hiddenAt = Date.now(); else if (hiddenAt && Date.now() - hiddenAt > HIDDEN_RELOCK_MS) lock('Code locked while HYBRD Staff was in the background.'); };
    document.addEventListener('visibilitychange', vis);
    return () => { evs.forEach((e) => window.removeEventListener(e, touch)); window.clearInterval(iv); document.removeEventListener('visibilitychange', vis); };
  }, [session, status, lock]);

  if (!status) return <div data-testid="code-page"><PageHead title="Code" /><Loading err={err} onRetry={refresh} /></div>;
  if (!session) return <LockGate status={status} notice={notice} onOpen={opened} onRefresh={refresh} />;
  return <Workspace session={session} token={() => tok.current} onLock={lock} />;
}

// ====================================================================================================================
// Lock screen: first-time setup, then unlock.
function PwField({ label, value, onChange, auto, testid, autoFocus }: { label: string; value: string; onChange: (v: string) => void; auto: string; testid: string; autoFocus?: boolean }) {
  const [show, setShow] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  // Two separate inputs instead of switching one input's type between "password" and "text": iPhone Safari can keep a
  // field masked after it has been a password field (its secure entry isn't dropped when the type changes), so the
  // reveal swaps in a plain text input that was never a password field. Only one is mounted at a time.
  const common = { value, onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value), autoComplete: auto, spellCheck: false, autoCapitalize: 'off', autoCorrect: 'off', 'data-testid': testid } as const;
  const toggle = () => {
    const hadFocus = document.activeElement === ref.current;
    const pos = hadFocus ? ref.current?.selectionStart ?? null : null;
    setShow((s) => !s);
    if (hadFocus) requestAnimationFrame(() => { const el = ref.current; if (!el) return; el.focus({ preventScroll: true }); if (pos !== null) { try { el.setSelectionRange(pos, pos); } catch { /* unsupported */ } } });
  };
  return (
    <div className="field"><label htmlFor={testid + '-input'}><span>{label}</span></label>
      <span className="adm-pw">
        {show
          ? <input key="shown" ref={ref} id={testid + '-input'} type="text" className="code-pw-shown" {...common} />
          : <input key="hidden" ref={ref} id={testid + '-input'} type="password" autoFocus={autoFocus} {...common} />}
        <button type="button" className="adm-pw-eye" onClick={toggle} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} data-testid={testid + '-eye'}><Icon name={show ? 'eyeoff' : 'eye'} size={18} /></button></span>
    </div>
  );
}
function UserField({ label = 'Lock username', value, onChange, testid, auto = 'username', autoFocus }: { label?: string; value: string; onChange: (v: string) => void; testid: string; auto?: string; autoFocus?: boolean }) {
  return <label className="field"><span>{label}</span><input value={value} onChange={(e) => onChange(e.target.value)} autoComplete={auto} autoCapitalize="off" spellCheck={false} data-testid={testid} autoFocus={autoFocus} /></label>;
}
function useCountdown(until: number | null) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!until || until <= Date.now()) return; const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, [until]);
  return until && until > now ? until - now : 0;
}
const mmss = (ms: number) => { const s = Math.ceil(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

function LockGate({ status, notice, onOpen, onRefresh }: { status: LockStatus; notice: string; onOpen: (s: Unlocked) => void; onRefresh: () => void }) {
  const { backend } = useAdmin();
  const setup = !status.configured;
  const [u, setU] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [blockedUntil, setBlockedUntil] = useState<number | null>(status.lockedUntil);
  useEffect(() => setBlockedUntil(status.lockedUntil), [status.lockedUntil]);
  const left = useCountdown(blockedUntil);
  useEffect(() => { if (blockedUntil && !left) { setErr(''); setBlockedUntil(null); onRefresh(); } }, [left]); // eslint-disable-line react-hooks/exhaustive-deps
  const strength = passwordStrength(pw);
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (setup) { const bad = validateLock(u, pw, pw2); if (bad) { setErr(bad); return; } }
    else if (!u.trim() || !pw) { setErr('Enter the Code lock username and password.'); return; }
    setBusy(true);
    try {
      const r = setup ? await backend.code.setup(u, pw) : await backend.code.unlock(u, pw);
      if (r.ok) { setPw(''); setPw2(''); onOpen(r); return; }
      setErr(lockFailText(r)); setPw('');
      if (r.error === 'code_lock_blocked') setBlockedUntil(r.lockedUntil || Date.now() + 15 * 60_000);
      if (r.error === 'code_lock_not_set') onRefresh();
    } catch (x) { setErr(friendlyAdminError(x)); } finally { setBusy(false); }
  };
  return (
    <div data-testid="code-page">
      <PageHead title="Code" sub="The HYBRD app’s source code. Owners only, behind its own lock." />
      <div className="code-gate">
        <form className="code-gate-card" onSubmit={submit} data-testid={setup ? 'code-setup' : 'code-unlock'}>
          <div className={'adm-lock' + (left ? ' bad' : ' y')}><Icon name="lock" size={26} /></div>
          <h2>{setup ? 'Set up the Code lock' : 'Code is locked'}</h2>
          <p className="muted">{setup
            ? 'Choose a username and password just for the Code section. It’s separate from your staff sign-in, and you’ll need it to open Code and again every time you save a change.'
            : 'Enter the Code lock username and password. This is separate from your staff sign-in.'}</p>
          {notice && <div className="adm-alert info" role="status" data-testid="code-notice">{notice}</div>}
          {left > 0 && <div className="adm-alert bad" role="alert" data-testid="code-blocked">Too many wrong tries. Try again in <b className="num">{mmss(left)}</b>.</div>}
          {err && !left && <div className="adm-alert bad" role="alert" data-testid="code-lock-err">{err}</div>}
          <UserField value={u} onChange={(v) => { setU(v); setErr(''); }} testid="code-user" auto={setup ? 'off' : 'username'} autoFocus />
          <PwField label={setup ? 'Lock password' : 'Lock password'} value={pw} onChange={(v) => { setPw(v); setErr(''); }} auto={setup ? 'new-password' : 'current-password'} testid="code-pass" />
          {setup && pw && <div className={'code-strength s' + strength} aria-live="polite"><i /><i /><i /><span>{['Too short (12 characters minimum)', 'Okay: longer is stronger', 'Good', 'Strong'][strength]}</span></div>}
          {setup && <PwField label="Type the password again" value={pw2} onChange={(v) => { setPw2(v); setErr(''); }} auto="new-password" testid="code-pass2" />}
          <button className="btn y block" disabled={busy || left > 0} data-testid="code-lock-go">{busy ? 'Checking…' : setup ? 'Set up lock and open Code' : 'Unlock Code'}</button>
          <ul className="code-gate-facts">
            <li><Icon name="shield" size={15} />Checked on the HYBRD server, for owners only. Only a scrambled (bcrypt) copy of the password is stored.</li>
            <li><Icon name="timer" size={15} />Locks after {status.idleMinutes} minutes without activity, after {status.maxMinutes} minutes, and when you leave Code.</li>
            <li><Icon name="alert" size={15} />5 wrong tries closes it for 15 minutes.</li>
            {setup && <li><Icon name="info" size={15} />Forgot it later? It can be reset from the Supabase SQL editor, then set up again here.</li>}
          </ul>
          {backend.kind === 'demo' && <p className="muted small code-demo-note"><Chip tone="warn">Demo</Chip> This preview keeps the lock and drafts on this device only.</p>}
        </form>
      </div>
    </div>
  );
}

// ====================================================================================================================
// Re-enter the lock username + password (save, revert, change the lock).
function useReauth() {
  const [u, setU] = useState('');
  const [pw, setPw] = useState('');
  const fields = (
    <div className="code-reauth">
      <div className="code-reauth-h"><Icon name="lock" size={15} /><b>Confirm with the Code lock</b></div>
      <UserField value={u} onChange={setU} testid="code-re-user" />
      <PwField label="Lock password" value={pw} onChange={setPw} auto="current-password" testid="code-re-pass" />
    </div>
  );
  return { u, pw, setPw, fields, ready: !!u.trim() && !!pw };
}

// ---------- Back / Forward inside Code ----------
// Each Code view (the overview, or one open file) is one browser history entry tagged in history.state, so the Back and
// Forward buttons, the browser buttons, the Mac back/forward swipe and the phone back swipe all do the same thing. The
// URL never changes and entries are only added while a file is opened from inside Code, so Back from the overview
// leaves Code exactly as it did before, and the Code lock (which lives in memory) is never touched by moving around.
interface NavEntry { path: string | null; line?: number | null }
interface CodeHist { sid: string; i: number; e: NavEntry }
interface NavCtl { canBack: boolean; canForward: boolean; back: () => void; forward: () => void }
const readHist = (): CodeHist | null => { const h = (history.state as { hybrdCode?: CodeHist } | null)?.hybrdCode; return h && typeof h.i === 'number' ? h : null; };
const writeHist = (h: CodeHist, push: boolean) => {
  const cur = history.state && typeof history.state === 'object' ? history.state : {};
  const next = { ...cur, hybrdCode: h };
  if (push) history.pushState(next, ''); else history.replaceState(next, '');
};

function NavButtons({ nav }: { nav: NavCtl }) {
  return (
    <div className="code-nav" role="group" aria-label="Back and forward">
      <button type="button" className="btn ghost sm code-navb" onClick={nav.back} disabled={!nav.canBack} aria-label="Back" title="Back (Alt + ←)" data-testid="code-nav-back">
        <Icon name="back" size={16} /><span className="code-navlbl">Back</span></button>
      <button type="button" className="btn ghost sm code-navb fwd" onClick={nav.forward} disabled={!nav.canForward} aria-label="Forward" title="Forward (Alt + →)" data-testid="code-nav-forward">
        <Icon name="back" size={16} /></button>
    </div>
  );
}

type Pane = 'list' | 'file';
type Tab = 'files' | 'search' | 'drafts';
interface Sel { path: string; line?: number | null; nonce: number }

function Workspace({ session, token, onLock }: { session: Unlocked; token: () => string | null; onLock: (why?: string) => void }) {
  const { backend } = useAdmin();
  const toast = useToast();
  const [bundle, setBundle] = useState<SourceBundle | null>(null);
  const [bErr, setBErr] = useState('');
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [tab, setTab] = useState<Tab>('files');
  const [pane, setPane] = useState<Pane>('list');
  const [sel, setSel] = useState<Sel | null>(null);
  const [dirty, setDirty] = useState(false);
  const [settings, setSettings] = useState(false);
  const [revertD, setRevertDraft] = useState<Draft | null>(null);
  const contents = useRef(new Map<string, string>());
  // Code history: our entries for this visit, the current position, and how far this visit has gone back from its start.
  const sid = useRef(Math.random().toString(36).slice(2));
  const entries = useRef(new Map<number, NavEntry>());
  const pos = useRef(0);
  const minPos = useRef(0);
  const maxPos = useRef(0);
  const dirtyRef = useRef(false);
  const asking = useRef(false);
  const [, bumpNav] = useState(0);
  dirtyRef.current = dirty;

  const guard = useCallback(async <T,>(p: Promise<T>): Promise<T> => {
    try { return await p; } catch (e) { if (isLocked(e)) onLock('Code locked itself. Unlock it again.'); throw e; }
  }, [onLock]);
  const tk = () => token() || '';
  const loadBundle = useCallback(async () => {
    setBErr('');
    try {
      const url = (await import('virtual:hybrd-source')).default;
      const res = await fetch(url, { cache: 'force-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      setBundle(await res.json());
    } catch (e) { setBErr('Couldn’t load the source snapshot (' + ((e as Error).message || 'network') + '). Check your connection and try again.'); }
  }, []);
  const loadDrafts = useCallback(() => guard(backend.code.drafts(tk())).then(setDrafts).catch((e) => { if (!isLocked(e)) toast(friendlyAdminError(e)); }), [backend, guard]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadBundle(); loadDrafts(); }, [loadBundle, loadDrafts]);
  const draftContent = useCallback(async (d: Draft) => {
    const hit = contents.current.get(d.id); if (hit !== undefined) return hit;
    const full = await guard(backend.code.draft(tk(), d.id)); contents.current.set(d.id, full.content); return full.content;
  }, [backend, guard]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = useMemo(() => openDrafts(drafts || []), [drafts]);
  const files = useMemo(() => new Map((bundle?.files || []).map((f) => [f.p, f])), [bundle]);
  const assets = useMemo(() => new Map((bundle?.assets || []).map((a) => [a.p, a])), [bundle]);
  const confirmLeaveEdits = () => askConfirm({ title: 'Discard your unsaved edits?', body: 'You changed ' + baseName(sel?.path || '') + ' but didn’t save a draft.', confirmLabel: 'Discard edits', tone: 'danger' });
  const showEntry = (e: NavEntry) => {
    if (e.path) { setSel({ path: e.path, line: e.line, nonce: Date.now() }); setPane('file'); }
    else { setSel(null); setPane('list'); }
  };
  // Tag the current browser entry as this visit's overview (position 0).
  useEffect(() => {
    entries.current = new Map([[0, { path: null }]]); pos.current = 0; minPos.current = 0; maxPos.current = 0;
    const h = readHist();
    if (!h || h.sid !== sid.current) writeHist({ sid: sid.current, i: 0, e: { path: null } }, false);
    bumpNav((n) => n + 1);
  }, []);
  const pick = async (path: string, line?: number | null) => {
    if (dirty && sel?.path !== path && !(await confirmLeaveEdits())) return;
    if (sel?.path !== path) setDirty(false);
    const cur = entries.current.get(pos.current);
    setSel({ path, line, nonce: Date.now() }); setPane('file');
    if (cur && cur.path === path && pane === 'file' && (line ?? null) === (cur.line ?? null)) return; // same view again
    const i = pos.current + 1;
    const e: NavEntry = { path, line: line ?? null };
    for (const k of [...entries.current.keys()]) if (k >= i) entries.current.delete(k); // a new file clears Forward
    entries.current.set(i, e); pos.current = i; maxPos.current = i;
    writeHist({ sid: sid.current, i, e }, true);
    bumpNav((n) => n + 1);
  };
  // Browser Back / Forward (buttons, gestures, swipes, Alt + arrows) lands here.
  const popRef = useRef<() => void>(() => undefined);
  popRef.current = () => {
      const h = readHist();
      if (!h || h.sid !== sid.current) return; // left this visit's Code entries: the route change handles it
      if (h.i === pos.current) return;
      const from = pos.current;
      if (dirtyRef.current && !asking.current) {
        // Put the view back first (keeps the Forward entries), then ask before discarding unsaved edits.
        asking.current = true;
        history.go(from - h.i);
        const target = h;
        const back1 = h.i < from;
        setTimeout(async () => {
          const ok = await confirmLeaveEdits();
          asking.current = false;
          if (ok) { dirtyRef.current = false; setDirty(false); history.go(target.i - from); }
          else if (back1) toast('Stayed here so your unsaved edits aren’t lost. Save a draft or cancel the edit first.');
        }, 60);
        return;
      }
      pos.current = h.i; minPos.current = Math.min(minPos.current, h.i);
      entries.current.set(h.i, h.e);
      showEntry(h.e);
      bumpNav((n) => n + 1);
  };
  // One listener for the life of the page, not tied to React's effect re-runs.
  useEffect(() => {
    const onPop = () => popRef.current();
    window.addEventListener('popstate', onPop, true);
    return () => window.removeEventListener('popstate', onPop, true);
  }, []);
  const canBack = pos.current > minPos.current;
  const canForward = pos.current < maxPos.current;
  const goBack = () => { if (pos.current > minPos.current) history.back(); };
  const goForward = () => { if (pos.current < maxPos.current) history.forward(); };
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (!ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest('.cm-editor'))) return; // keep Option + arrow word jumps while typing
      if (ev.key === 'ArrowLeft' && pos.current > minPos.current) { ev.preventDefault(); history.back(); }
      else if (ev.key === 'ArrowRight' && pos.current < maxPos.current) { ev.preventDefault(); history.forward(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const nav: NavCtl = { canBack, canForward, back: goBack, forward: goForward };

  const openCount = open.size;
  return (
    <div data-testid="code-page" className="code-page">
      <PageHead title="Code" sub={bundle ? 'HYBRD source as of Build ' + bundle.build + ' · ' + bundle.files.length + ' files' : 'HYBRD source code'}
        right={<>
          <span className="code-unlocked" data-testid="code-unlocked"><Icon name="check" size={14} />Unlocked</span>
          <button className="btn ghost sm" onClick={() => setSettings(true)} data-testid="code-settings" aria-label="Lock settings"><Icon name="gear" size={16} /><span className="code-hide-sm">Lock settings</span></button>
          <button className="btn ghost sm" onClick={() => onLock('')} data-testid="code-lock-now"><Icon name="lock" size={16} />Lock now</button>
        </>} />
      <div className="code-banner" data-testid="code-banner"><Icon name="info" size={16} /><span><b>Saving creates a draft. Nothing here changes the live app.</b> Drafts go live only when you approve a deploy.{backend.kind === 'demo' ? ' Demo: drafts stay on this device.' : ''}</span></div>
      {!bundle ? <Loading err={bErr} onRetry={loadBundle} /> : (
        <div className={'code-ws pane-' + pane}>
          <aside className="code-side" aria-label="Files">
            {canForward && <div className="code-listnav"><NavButtons nav={nav} /></div>}
            <div className="adm-seg code-tabs" role="tablist">
              {(['files', 'search', 'drafts'] as Tab[]).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)} data-testid={'code-tab-' + t}>
                {t === 'files' ? 'Files' : t === 'search' ? 'Search' : 'Drafts'}{t === 'drafts' && openCount ? <span className="code-tabn">{openCount}</span> : null}</button>)}
            </div>
            {tab === 'files' && <FilesTab bundle={bundle} open={open} current={sel?.path} onPick={(p) => pick(p)} />}
            {tab === 'search' && <SearchTab bundle={bundle} onPick={pick} />}
            {tab === 'drafts' && <DraftsTab drafts={drafts} files={files} current={sel?.path} onPick={(p) => pick(p)} draftContent={draftContent} bundle={bundle}
              reload={loadDrafts} revert={(d) => setRevertDraft(d)} />}
          </aside>
          <section className="code-main">
            {!sel ? <Welcome bundle={bundle} openCount={openCount} onPick={(p) => pick(p)} nav={nav} /> :
              files.has(sel.path) ? <FileView key={sel.path} file={files.get(sel.path)!} sel={sel} build={bundle.build} draft={open.get(sel.path) || null} draftContent={draftContent}
                nav={nav} onDirty={setDirty}
                onSave={async (content, note, u, pw) => {
                  const f = files.get(sel.path)!;
                  const r = await guard(backend.code.save(tk(), u, pw, { path: f.p, content, baseSha: f.h, baseBuild: bundle.build, note }));
                  if (r.ok) { contents.current.set(r.draft.id, content); await loadDrafts(); }
                  return r;
                }} onHistory={() => setTab('drafts')} history={(drafts || []).filter((d) => d.path === sel.path)} />
              : assets.has(sel.path) ? <AssetView asset={assets.get(sel.path)!} nav={nav} />
              : <div className="adm-empty"><Icon name="file" size={28} /><h2>Not in this build</h2><p className="muted">{sel.path} isn’t part of Build {bundle.build}.</p><NavButtons nav={nav} /></div>}
          </section>
        </div>
      )}
      {revertD && <RevertSheet draft={revertD} onClose={() => setRevertDraft(null)} onDone={async () => { setRevertDraft(null); await loadDrafts(); toast('Draft reverted'); }}
        run={(u, pw) => guard(backend.code.revert(tk(), u, pw, revertD.id))} />}
      {settings && <LockSettings token={tk} onClose={() => setSettings(false)} onLocked={() => onLock('Code locked itself. Unlock it again.')} />}
      <p className="muted small code-foot">Session ends {fmtDT(session.expiresAt)} at the latest.</p>
    </div>
  );

}

// ====================================================================================================================
function TreeItem({ n, depth, openDirs, toggle, current, draftPaths, onPick }: { n: TreeNode; depth: number; openDirs: Set<string>; toggle: (p: string) => void; current?: string; draftPaths: Set<string>; onPick: (p: string) => void }) {
  const pad = { paddingLeft: 8 + depth * 14 };
  if (n.dir) {
    const isOpen = openDirs.has(n.path);
    const hasDraft = [...draftPaths].some((p) => p.startsWith(n.path + '/'));
    return (
      <>
        <button className="code-row dir" style={pad} onClick={() => toggle(n.path)} aria-expanded={isOpen} role="treeitem">
          <Icon name="chevron" size={14} className={'code-chev' + (isOpen ? ' open' : '')} /><Icon name="folder" size={16} className="code-fold" /><span className="code-name">{n.name}</span>
          {hasDraft && !isOpen && <i className="code-dot" title="Has drafts" />}
        </button>
        {isOpen && n.children.map((c) => <TreeItem key={c.path + (c.dir ? '/' : '')} n={c} depth={depth + 1} openDirs={openDirs} toggle={toggle} current={current} draftPaths={draftPaths} onPick={onPick} />)}
      </>
    );
  }
  return (
    <button className={'code-row file' + (current === n.path ? ' on' : '') + (n.asset ? ' asset' : '')} style={pad} onClick={() => onPick(n.path)} role="treeitem" data-path={n.path}>
      <span className="code-chev-sp" /><Icon name={n.asset === 'image' ? 'image' : n.asset === 'video' ? 'video' : 'file'} size={15} /><span className="code-name">{n.name}</span>
      {draftPaths.has(n.path) && <i className="code-dot" title="Has a draft" />}
    </button>
  );
}
function FilesTab({ bundle, open, current, onPick }: { bundle: SourceBundle; open: Map<string, Draft>; current?: string; onPick: (p: string) => void }) {
  const [q, setQ] = useState('');
  const items = useMemo(() => [...bundle.files.map((f) => ({ p: f.p, s: f.s })), ...bundle.assets.map((a) => ({ p: a.p, s: a.s, k: a.k }))], [bundle]);
  const tree = useMemo(() => buildTree(items), [items]);
  const [openDirs, setOpenDirs] = useState<Set<string>>(() => new Set(['src']));
  useEffect(() => { if (!current) return; setOpenDirs((s) => { const n = new Set(s); const parts = current.split('/'); for (let i = 1; i < parts.length; i++) n.add(parts.slice(0, i).join('/')); return n; }); }, [current]);
  const toggle = (p: string) => setOpenDirs((s) => { const n = new Set(s); if (n.has(p)) n.delete(p); else n.add(p); return n; });
  const draftPaths = useMemo(() => new Set(open.keys()), [open]);
  const ql = q.trim().toLowerCase();
  const matches = ql ? items.filter((i) => i.p.toLowerCase().includes(ql)).slice(0, 300) : null;
  return (
    <div className="code-files">
      <div className="adm-search inline code-filter"><Icon name="search" size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by file name" aria-label="Filter files" data-testid="code-filter" /></div>
      {matches ? (
        <div className="code-scroll">
          {matches.map((i) => <button key={i.p} className={'code-row file flat' + (current === i.p ? ' on' : '')} onClick={() => onPick(i.p)}><Icon name="file" size={15} /><span className="code-name"><b>{baseName(i.p)}</b><small className="muted">{i.p}</small></span>{draftPaths.has(i.p) && <i className="code-dot" />}</button>)}
          {!matches.length && <p className="muted small code-none">No file names match “{q}”.</p>}
        </div>
      ) : (
        <div className="code-scroll code-tree" role="tree" data-testid="code-tree">
          {tree.map((n) => <TreeItem key={n.path + (n.dir ? '/' : '')} n={n} depth={0} openDirs={openDirs} toggle={toggle} current={current} draftPaths={draftPaths} onPick={onPick} />)}
        </div>
      )}
      {bundle.hidden.length > 0 && (
        <details className="code-hidden"><summary><Icon name="shield" size={14} />{bundle.hidden.length} file{bundle.hidden.length === 1 ? '' : 's'} left out for safety</summary>
          <ul>{bundle.hidden.map((h) => <li key={h.p}><span className="mono">{h.p}</span><span className="muted">{h.why}</span></li>)}</ul>
          <p className="muted small">Secrets, keys and .env files are never included. Neither is anything outside src, supabase, public, tools and the root config files.</p>
        </details>
      )}
    </div>
  );
}

function Mark({ text, q, cs }: { text: string; q: string; cs: boolean }) {
  const i = (cs ? text : text.toLowerCase()).indexOf(cs ? q : q.toLowerCase());
  if (i < 0 || !q) return <>{text}</>;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}
function SearchTab({ bundle, onPick }: { bundle: SourceBundle; onPick: (p: string, line?: number) => void }) {
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [cs, setCs] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setDq(q), 220); return () => window.clearTimeout(t); }, [q]);
  const res = useMemo(() => searchSource(bundle.files, dq, { caseSensitive: cs }), [bundle, dq, cs]);
  const groups = useMemo(() => { const m = new Map<string, typeof res.hits>(); for (const h of res.hits) { const a = m.get(h.p) || []; a.push(h); m.set(h.p, a); } return [...m]; }, [res]);
  return (
    <div className="code-files">
      <div className="code-searchbar">
        <div className="adm-search inline code-filter"><Icon name="search" size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search all code" aria-label="Search all code" autoFocus data-testid="code-search" /></div>
        <button className={'code-cs' + (cs ? ' on' : '')} onClick={() => setCs((x) => !x)} aria-pressed={cs} title="Match case">Aa</button>
      </div>
      {dq.length >= 2 && <p className="muted small code-count" data-testid="code-search-count">{res.hits.length}{res.capped ? '+' : ''} match{res.hits.length === 1 ? '' : 'es'} in {res.files} file{res.files === 1 ? '' : 's'}{res.capped ? ' (showing the first ' + res.hits.length + ')' : ''}</p>}
      <div className="code-scroll">
        {dq.length < 2 && <p className="muted small code-none">Type at least 2 characters. Searches every file in this build (plain text, not regex).</p>}
        {groups.map(([p, hs]) => (
          <div key={p} className="code-hitgroup">
            <button className="code-hitfile" onClick={() => onPick(p, hs[0].line)}><Icon name="file" size={14} /><b>{baseName(p)}</b><small className="muted">{p}</small><span className="code-tabn">{hs.length}</span></button>
            {hs.slice(0, 30).map((h) => <button key={h.line} className="code-hit" onClick={() => onPick(p, h.line)}><span className="code-ln">{h.line}</span><code><Mark text={h.text.trim()} q={dq} cs={cs} /></code></button>)}
            {hs.length > 30 && <p className="muted small code-none">+ {hs.length - 30} more in this file</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

function DraftsTab({ drafts, files, current, onPick, draftContent, bundle, reload, revert }: {
  drafts: Draft[] | null; files: Map<string, SrcFile>; current?: string; onPick: (p: string) => void; draftContent: (d: Draft) => Promise<string>; bundle: SourceBundle; reload: () => void; revert: (d: Draft) => void;
}) {
  const toast = useToast();
  const [show, setShow] = useState<'open' | 'all'>('open');
  const [busy, setBusy] = useState('');
  if (!drafts) return <div className="code-files"><Loading /></div>;
  const open = [...openDrafts(drafts).values()];
  const list = show === 'open' ? drafts.filter((d) => d.status === 'draft') : drafts;
  const exp = async (kind: 'json' | 'patch') => {
    if (!open.length) return;
    setBusy(kind);
    try {
      const full = await Promise.all(open.map(async (d) => ({ ...d, content: await draftContent(d) })));
      if (kind === 'json') download('hybrd-code-drafts-' + stamp() + '.json', JSON.stringify(buildExport(bundle, full), null, 2), 'application/json');
      else download('hybrd-code-drafts-' + stamp() + '.patch', buildPatch(bundle, full), 'text/x-diff');
      toast('Downloaded ' + open.length + ' draft' + (open.length === 1 ? '' : 's'));
    } catch (e) { toast(friendlyAdminError(e)); } finally { setBusy(''); }
  };
  return (
    <div className="code-files" data-testid="code-drafts">
      <div className="code-drafts-h">
        <div className="adm-seg"><button className={show === 'open' ? 'on' : ''} onClick={() => setShow('open')}>Open ({open.length})</button><button className={show === 'all' ? 'on' : ''} onClick={() => setShow('all')} data-testid="code-drafts-all">All history ({drafts.length})</button></div>
        <button className="icon-btn" onClick={reload} aria-label="Refresh drafts"><Icon name="refresh" size={16} /></button>
      </div>
      <div className="code-dl">
        <button className="btn ghost sm" disabled={!open.length || !!busy} onClick={() => exp('json')} data-testid="code-dl-json"><Icon name="download" size={15} />{busy === 'json' ? 'Preparing…' : 'Drafts (.json)'}</button>
        <button className="btn ghost sm" disabled={!open.length || !!busy} onClick={() => exp('patch')}><Icon name="download" size={15} />{busy === 'patch' ? 'Preparing…' : 'Patch (.patch)'}</button>
      </div>
      <div className="code-scroll">
        {!list.length && <div className="adm-empty small"><Icon name="edit" size={22} /><b>{show === 'open' ? 'No open drafts' : 'No drafts yet'}</b><p className="muted small">Open a file, tap Edit, then Save draft. Each save is kept here with who saved it and when.</p></div>}
        {list.map((d) => {
          const stale = draftStale(d, files.get(d.path));
          const latest = open.find((o) => o.id === d.id);
          return (
            <div key={d.id} className={'code-draft' + (current === d.path ? ' on' : '')} data-testid="code-draft-row">
              <button className="code-draft-path" onClick={() => onPick(d.path)}><b>{baseName(d.path)}</b><small className="muted mono">{d.path}</small></button>
              <div className="adm-chips">
                <Chip tone={d.status === 'draft' ? 'y' : d.status === 'deployed' ? 'ok' : 'mut'}>{DRAFT_STATUS_LABEL[d.status]}</Chip>
                {d.status === 'draft' && !latest && <Chip>Older revision</Chip>}
                {stale && d.status === 'draft' && <Chip tone="warn">File changed since</Chip>}
                {!files.has(d.path) && <Chip tone="warn">Not in this build</Chip>}
              </div>
              <p className="small muted">Saved by <b className="code-who">{d.author?.name || 'Unknown'}</b> · <span title={fmtDT(d.createdAt)}>{ago(d.createdAt)}</span> · {fmtBytes(d.size)}{d.baseBuild ? ' · from Build ' + d.baseBuild : ''}</p>
              {d.note && <p className="small code-note">“{d.note}”</p>}
              {d.status === 'reverted' && <p className="small muted">Reverted by {d.revertedBy?.name || 'Unknown'} · {d.revertedAt ? ago(d.revertedAt) : ''}</p>}
              {d.status === 'deployed' && d.deployedAt && <p className="small muted">Went live {fmtDT(d.deployedAt)}</p>}
              <div className="code-draft-a">
                <button className="btn ghost sm" onClick={() => onPick(d.path)}>Open</button>
                <button className="btn ghost sm" onClick={async () => { try { download(baseName(d.path), await draftContent(d)); } catch (e) { toast(friendlyAdminError(e)); } }}><Icon name="download" size={14} />Download</button>
                {d.status === 'draft' && <button className="btn ghost sm adm-danger-text" onClick={() => revert(d)} data-testid="code-revert"><Icon name="undo" size={14} />Revert</button>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Welcome({ bundle, openCount, onPick, nav }: { bundle: SourceBundle; openCount: number; onPick: (p: string) => void; nav: NavCtl }) {
  const has = (p: string) => bundle.files.some((f) => f.p === p);
  const quick = ['src/App.tsx', 'src/admin/AdminApp.tsx', 'src/styles.css', 'src/lib/version.ts', 'supabase/schema.sql', 'package.json'].filter(has);
  const total = bundle.files.reduce((s, f) => s + f.s, 0);
  return (
    <div className="code-welcome" data-testid="code-welcome">
      {nav.canForward && <div className="code-welcomenav"><NavButtons nav={nav} /></div>}
      <div className="code-stats">
        <div><b className="num">{bundle.files.length}</b><span>source files</span></div>
        <div><b className="num">{fmtBytes(total)}</b><span>of code</span></div>
        <div><b className="num">{bundle.assets.length}</b><span>assets listed</span></div>
        <div><b className="num">{openCount}</b><span>open drafts</span></div>
      </div>
      <h3>Jump to</h3>
      <div className="code-quick">{quick.map((p) => <button key={p} className="code-qbtn" onClick={() => onPick(p)}><Icon name="file" size={15} /><span><b>{baseName(p)}</b><small className="muted mono">{p}</small></span></button>)}</div>
      <h3>How a change reaches the live app</h3>
      <ol className="code-steps">
        <li><b>Edit and save a draft.</b> Saving asks for the Code lock again and stores a revision on the server. The app doesn’t change.</li>
        <li><b>Review.</b> Compare it with the build, check the history, revert anything you don’t want, or download the drafts.</li>
        <li><b>Approve a deploy.</b> The drafts are applied to the source, built and tested, and you see previews. It goes live only after you say yes.</li>
      </ol>
      <p className="muted small">Snapshot built {fmtDT(Date.parse(bundle.generatedAt))} with Build {bundle.build}.</p>
    </div>
  );
}

// ====================================================================================================================
function DiffView({ before, after, labels }: { before: string; after: string; labels: [string, string] }) {
  const ops = useMemo(() => lineDiff(before, after), [before, after]);
  const hs = useMemo(() => hunks(ops, 3), [ops]);
  const st = diffStats(ops);
  if (!hs.length) return <div className="adm-empty"><Icon name="check" size={24} /><b>No differences</b><p className="muted small">{labels[1]} is the same as {labels[0]}.</p></div>;
  return (
    <div className="code-diff" data-testid="code-diff">
      <div className="code-diff-h"><span><span className="code-del">−</span> {labels[0]}</span><span><span className="code-add">+</span> {labels[1]}</span><span className="code-diff-st"><b className="code-add">+{st.added}</b> <b className="code-del">−{st.removed}</b> lines</span></div>
      {hs.map((h, i) => (
        <div key={i} className="code-hunk">
          <div className="code-hunk-h mono">@@ −{h.aStart},{h.aLen} +{h.bStart},{h.bLen} @@</div>
          {h.ops.map((o, j) => <div key={j} className={'code-dline ' + (o.t === '+' ? 'add' : o.t === '-' ? 'del' : '')}><span className="code-ln">{o.a ?? ''}</span><span className="code-ln">{o.b ?? ''}</span><span className="code-sign">{o.t === ' ' ? '' : o.t === '-' ? '−' : '+'}</span><code>{o.s || ' '}</code></div>)}
        </div>
      ))}
    </div>
  );
}

function FileView({ file, sel, build, draft, draftContent, nav, onDirty, onSave, onHistory, history }: {
  file: SrcFile; sel: Sel; build: string; draft: Draft | null; draftContent: (d: Draft) => Promise<string>; nav: NavCtl; onDirty: (d: boolean) => void;
  onSave: (content: string, note: string, u: string, pw: string) => Promise<{ ok: true; draft: Draft } | LockFail>; onHistory: () => void; history: Draft[];
}) {
  const toast = useToast();
  const [version, setVersion] = useState<'draft' | 'live'>(draft ? 'draft' : 'live');
  const [dText, setDText] = useState<string | null>(null);
  const [diff, setDiff] = useState(false);
  const [buf, setBuf] = useState<string | null>(null); // non-null while editing
  const [nonce, setNonce] = useState(0);
  const [find, setFind] = useState(0);
  const [wrap, setWrap] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(max-width: 640px)').matches);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!draft) { setDText(null); setVersion('live'); return; }
    let alive = true; setDText(null);
    draftContent(draft).then((c) => { if (alive) { setDText(c); setVersion('draft'); } }).catch((e) => { if (alive) { toast(friendlyAdminError(e)); setVersion('live'); } });
    return () => { alive = false; };
  }, [draft?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const editing = buf !== null;
  const showDraft = version === 'draft' && !!draft && dText !== null;
  const shown = showDraft ? dText! : file.c;
  const text = editing ? buf! : shown;
  const dirty = editing && buf !== shown;
  useEffect(() => { onDirty(dirty); }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onDirty(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = text.split('\n').length;
  const stale = draft ? draftStale(draft, file) : false;
  const parts = file.p.split('/');
  const name = parts[parts.length - 1];
  const tooBig = byteLength(text) > MAX_DRAFT_BYTES;
  const loading = !!draft && version === 'draft' && dText === null;
  const stopEditing = () => { setBuf(null); setDiff(false); setNonce((n) => n + 1); };
  const cancel = async () => {
    if (dirty && !(await askConfirm({ title: 'Discard your edits?', body: 'Nothing was saved.', confirmLabel: 'Discard edits', tone: 'danger' }))) return;
    stopEditing();
  };
  return (
    <div className="code-file" data-testid="code-file">
      <div className="code-fh">
        <NavButtons nav={nav} />
        <div className="code-path" title={file.p}><span className="muted">{parts.slice(0, -1).join(' / ')}{parts.length > 1 ? ' / ' : ''}</span><b data-testid="code-filename">{name}</b></div>
        <div className="code-meta">
          {draft && <Chip tone="y">Draft</Chip>}
          {stale && <Chip tone="warn">File changed since draft</Chip>}
          {editing && <Chip tone="info">{dirty ? 'Editing · unsaved' : 'Editing'}</Chip>}
          <span className="muted small">{lines.toLocaleString()} lines · {fmtBytes(byteLength(text))}</span>
        </div>
        <div className="code-actions">
          {!editing && draft && <div className="adm-seg sm" role="tablist" aria-label="Version"><button className={version === 'draft' ? 'on' : ''} onClick={() => { setVersion('draft'); setDiff(false); }} data-testid="code-v-draft">Draft</button><button className={version === 'live' ? 'on' : ''} onClick={() => { setVersion('live'); setDiff(false); }} data-testid="code-v-live">Build</button></div>}
          {(editing || draft) && <button className={'btn ghost sm' + (diff ? ' on' : '')} disabled={editing && !dirty} onClick={() => setDiff((d) => !d)} data-testid="code-compare"><Icon name="compare" size={15} />{diff ? (editing ? 'Back to editor' : 'Close compare') : editing ? 'Changes' : 'Compare'}</button>}
          {!diff && <button className="btn ghost sm" onClick={() => setFind((n) => n + 1)} title="Find in file (Ctrl/Cmd+F)"><Icon name="search" size={15} /><span className="code-hide-sm">Find</span></button>}
          {!diff && <button className={'btn ghost sm' + (wrap ? ' on' : '')} onClick={() => setWrap((w) => !w)} aria-pressed={wrap} title="Wrap long lines"><Icon name="swap" size={15} /><span className="code-hide-sm">Wrap</span></button>}
          {!editing && <button className="btn ghost sm" onClick={() => download(name, text)} title="Download this version"><Icon name="download" size={15} /><span className="code-hide-sm">Download</span></button>}
          {!editing ? <button className="btn y sm" disabled={loading} onClick={() => { setDiff(false); setBuf(shown); }} data-testid="code-edit"><Icon name="edit" size={15} />Edit</button> : <>
            <button className="btn ghost sm" onClick={cancel} data-testid="code-cancel">Cancel</button>
            <button className="btn y sm" disabled={!dirty || tooBig} onClick={() => setSaving(true)} data-testid="code-save"><Icon name="check" size={15} />Save draft</button>
          </>}
        </div>
      </div>
      {draft && version === 'draft' && !editing && <div className="code-draftbar" data-testid="code-draftbar"><Icon name="edit" size={14} /><span>Showing the draft saved by <b>{draft.author?.name || 'Unknown'}</b> {ago(draft.createdAt)}{draft.note ? ' · “' + draft.note + '”' : ''}. The live app still uses Build {draft.baseBuild || build}.</span><button className="adm-link" onClick={onHistory}>History ({history.length})</button></div>}
      {editing && <div className="code-draftbar edit"><Icon name="info" size={14} /><span>Editing {showDraft ? 'your draft' : 'the Build ' + build + ' version'}. Save draft keeps it on the server for review. It won’t go live by itself.</span></div>}
      {tooBig && <div className="adm-alert bad">This file is over 600 KB, so it can’t be saved as a draft.</div>}
      <div className="code-body">
        {loading ? <div className="adm-loading">Loading draft…</div>
          : diff ? <DiffView before={editing ? shown : file.c} after={editing ? buf! : dText ?? file.c} labels={editing ? [showDraft ? 'Saved draft' : 'Build ' + build, 'Your edits'] : ['Build ' + build, 'Draft']} />
          : (
            <Suspense fallback={<div className="adm-loading">Loading editor…</div>}>
              <CodeEditor key={file.p + ':' + version + ':' + nonce + ':' + (editing ? 'e' : 'v')} path={file.p} value={text} readOnly={!editing} wrap={wrap} line={sel.line} findSignal={find}
                onChange={(v) => { if (editing) setBuf(v); }} />
            </Suspense>
          )}
      </div>
      {saving && editing && <SaveSheet path={file.p} before={shown} after={buf!} beforeLabel={showDraft ? 'your saved draft' : 'Build ' + build} build={build}
        onClose={(saved) => { setSaving(false); if (saved) stopEditing(); }} run={onSave} onHistory={onHistory} />}
    </div>
  );
}

function SaveSheet({ path, before, after, beforeLabel, build, onClose, run, onHistory }: {
  path: string; before: string; after: string; beforeLabel: string; build: string; onClose: (saved: boolean) => void;
  run: (content: string, note: string, u: string, pw: string) => Promise<{ ok: true; draft: Draft } | LockFail>; onHistory: () => void;
}) {
  const re = useReauth();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState<Draft | null>(null);
  // Frozen when the sheet opens: after saving, the file view switches to the new draft and these props change.
  const [st] = useState(() => diffStats(lineDiff(before, after)));
  const [label] = useState(beforeLabel);
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!re.ready) { setErr('Enter the Code lock username and password to save.'); return; }
    setBusy(true);
    try { const r = await run(after, note.trim(), re.u, re.pw); if (r.ok) setSaved(r.draft); else { setErr(lockFailText(r)); re.setPw(''); } }
    catch (x) { setErr(friendlyAdminError(x)); } finally { setBusy(false); }
  };
  if (saved) return (
    <Sheet open onClose={() => onClose(true)} title="Draft saved">
      <div className="code-saved" data-testid="code-saved">
        <div className="code-saved-ic"><Icon name="check" size={30} /></div>
        <h3>Draft saved. The live app hasn’t changed.</h3>
        <dl className="adm-dl">
          <dt>File</dt><dd className="mono">{path}</dd>
          <dt>Saved by</dt><dd>{saved.author?.name || 'You'} · {fmtDT(saved.createdAt)}</dd>
          <dt>Changes</dt><dd><b className="code-add">+{st.added}</b> <b className="code-del">−{st.removed}</b> line{st.added + st.removed === 1 ? '' : 's'}, compared with {label}</dd>
          <dt>Based on</dt><dd>Build {build}</dd>
          {saved.note && <><dt>Note</dt><dd>{saved.note}</dd></>}
        </dl>
        <div className="adm-alert info">It stays a draft until you approve a deploy. You can compare it, revert it, or download it from Drafts at any time.</div>
        <div className="code-saved-a">
          <button className="btn ghost" onClick={() => { onClose(true); onHistory(); }} data-testid="code-saved-history">View draft history</button>
          <button className="btn y" onClick={() => onClose(true)} data-testid="code-saved-done">Done</button>
        </div>
      </div>
    </Sheet>
  );
  return (
    <Sheet open onClose={() => onClose(false)} title="Save draft">
      <form onSubmit={go} className="code-sheet" data-testid="code-save-sheet">
        <p className="mono code-sheet-path">{path}</p>
        <div className="adm-chips"><Chip tone="ok">+{st.added} line{st.added === 1 ? '' : 's'}</Chip><Chip tone="bad">−{st.removed} line{st.removed === 1 ? '' : 's'}</Chip><Chip>vs {label}</Chip></div>
        <label className="field"><span>What changed? (optional)</span><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="e.g. New headline on the home screen" data-testid="code-note" /></label>
        {re.fields}
        {err && <div className="adm-alert bad" role="alert" data-testid="code-save-err">{err}</div>}
        <button className="btn y block" disabled={busy} data-testid="code-save-go">{busy ? 'Saving…' : 'Save draft'}</button>
        <p className="muted small">Saves a revision on the HYBRD server for review. It does <b>not</b> change the live app.</p>
      </form>
    </Sheet>
  );
}

function RevertSheet({ draft, onClose, onDone, run }: { draft: Draft; onClose: () => void; onDone: () => void; run: (u: string, pw: string) => Promise<{ ok: true; draft: Draft } | LockFail> }) {
  const re = useReauth();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!re.ready) { setErr('Enter the Code lock username and password.'); return; }
    setBusy(true);
    try { const r = await run(re.u, re.pw); if (r.ok) onDone(); else { setErr(lockFailText(r)); re.setPw(''); } }
    catch (x) { setErr(friendlyAdminError(x)); } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title="Revert draft">
      <form onSubmit={go} className="code-sheet" data-testid="code-revert-sheet">
        <p className="mono code-sheet-path">{draft.path}</p>
        <p className="small">Saved by {draft.author?.name || 'Unknown'} {ago(draft.createdAt)}{draft.note ? ' · “' + draft.note + '”' : ''}.</p>
        <p className="muted small">It stays in the history, marked Reverted. The file goes back to its previous draft, or to the build version if there isn’t one.</p>
        {re.fields}
        {err && <div className="adm-alert bad" role="alert">{err}</div>}
        <button className="btn block code-danger" disabled={busy} data-testid="code-revert-go"><Icon name="undo" size={16} />{busy ? 'Reverting…' : 'Revert draft'}</button>
      </form>
    </Sheet>
  );
}

function LockSettings({ token, onClose, onLocked }: { token: () => string; onClose: () => void; onLocked: () => void }) {
  const { backend } = useAdmin();
  const toast = useToast();
  const re = useReauth();
  const [nu, setNu] = useState('');
  const [np, setNp] = useState('');
  const [np2, setNp2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!re.ready) { setErr('Enter the current Code lock username and password.'); return; }
    const bad = validateLock(nu, np, np2); if (bad) { setErr(bad); return; }
    setBusy(true);
    try {
      const r = await backend.code.change(token(), re.u, re.pw, nu, np);
      if (r.ok) { toast('Code lock changed'); onClose(); } else { setErr(lockFailText(r)); re.setPw(''); }
    } catch (x) { if (isLocked(x)) { onClose(); onLocked(); return; } setErr(friendlyAdminError(x)); } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title="Change the Code lock">
      <form onSubmit={go} className="code-sheet" data-testid="code-lock-settings">
        {re.fields}
        <div className="code-reauth"><div className="code-reauth-h"><Icon name="lock" size={15} /><b>New username and password</b></div>
          <UserField label="New username" value={nu} onChange={setNu} testid="code-new-user" auto="off" />
          <PwField label="New password" value={np} onChange={setNp} auto="new-password" testid="code-new-pass" />
          <PwField label="Type it again" value={np2} onChange={setNp2} auto="new-password" testid="code-new-pass2" />
        </div>
        {err && <div className="adm-alert bad" role="alert">{err}</div>}
        <button className="btn y block" disabled={busy}>{busy ? 'Saving…' : 'Change lock'}</button>
        <p className="muted small">Other devices and owners that have Code open are locked out right away.</p>
      </form>
    </Sheet>
  );
}

function AssetView({ asset, nav }: { asset: SrcAsset; nav: NavCtl }) {
  const pub = asset.p.startsWith('public/') ? import.meta.env.BASE_URL + asset.p.slice('public/'.length) : null;
  const parts = asset.p.split('/');
  return (
    <div className="code-file" data-testid="code-asset">
      <div className="code-fh">
        <NavButtons nav={nav} />
        <div className="code-path"><span className="muted">{parts.slice(0, -1).join(' / ')} / </span><b>{parts[parts.length - 1]}</b></div>
        <div className="code-meta"><Chip>{asset.k === 'large' ? 'Too large to show' : asset.k}</Chip><span className="muted small">{fmtBytes(asset.s)}</span></div>
        <div className="code-actions">{pub && <a className="btn ghost sm" href={pub} download><Icon name="download" size={15} />Download</a>}</div>
      </div>
      <div className="code-asset">
        {pub && asset.k === 'image' && <img src={pub} alt={asset.p} />}
        {pub && asset.k === 'video' && <video src={pub} controls muted playsInline preload="metadata" />}
        <p className="muted small">{asset.k === 'large' ? 'This file is over 400 KB, so it’s listed but not shown here.' : 'Images, videos, fonts and data files are listed so you know what ships with the app. They can’t be edited here.'}</p>
        <p className="muted small mono">sha256 {asset.h.slice(0, 16)}…</p>
      </div>
    </div>
  );
}
