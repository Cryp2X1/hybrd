// The Help Center panel: start a chat with HYBRD Staff (each chat = a ticket with its own number), see your tickets and
// their status, and keep chatting on an open ticket. Full screen on phones, a right-hand drawer on desktop.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Icon } from './Icon';
import { useStore } from '../lib/store';
import { APP_BUILD } from '../lib/version';
import { isStandalone } from '../lib/cues';
import { appContext } from '../lib/support';
import {
  friendlyHelpError, HELP_CHANGED_EVENT, HELP_DEMO_KEY, HELP_LIMITS, HELP_STATUS, HELP_TOPICS, helpUnavailable, topicLabel, validateHelpBody,
  type HelpBackend, type HelpTopic, type MyThread, type MyTicket,
} from '../lib/help';
import { closeHelp, setHelpStatus, showHelpView, useHelpCenter } from '../lib/helpCenter';
import { ChatAvatar, lastOfRun, useMyChatAvatar } from './ChatAvatar';

const supportEmail = () => window.HYBRD_CONFIG?.supportEmail || window.HYBRD_CONFIG?.contactEmail || '';
const when = (t: number, now = Date.now()) => {
  const d = new Date(t), today = new Date(now);
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return time;
  const y = new Date(now - 86_400_000);
  if (d.toDateString() === y.toDateString()) return 'Yesterday ' + time;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) }) + ', ' + time;
};
const short = (t: number, now = Date.now()) => {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return 'now'; const m = Math.round(s / 60); if (m < 60) return m + 'm'; const h = Math.round(m / 60); if (h < 24) return h + 'h';
  const d = Math.round(h / 24); return d < 7 ? d + 'd' : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

export default function HelpPanel({ backend }: { backend: HelpBackend | null }) {
  const { view, ticketId, available } = useHelpCenter();
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    document.documentElement.classList.add('hc-lock');
    panelRef.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closeHelp(); };
    window.addEventListener('keydown', key);
    return () => { document.documentElement.classList.remove('hc-lock'); window.removeEventListener('keydown', key); prev?.focus?.({ preventScroll: true }); };
  }, []);
  const back = view !== 'home' ? () => showHelpView('home') : null;
  return (
    <div className="hc-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) closeHelp(); }} data-testid="help-center">
      <section className="hc-panel" role="dialog" aria-modal="true" aria-labelledby="hc-title" ref={panelRef} tabIndex={-1}>
        <header className="hc-head">
          {back ? <button type="button" className="hc-ic" onClick={back} aria-label="Back to Help Center" data-testid="help-back"><Icon name="back" size={18} /></button> : <span className="hc-mark" aria-hidden="true">H</span>}
          <div className="hc-head-t">
            <span className="hc-kicker">Help Center</span>
            <h2 id="hc-title">{view === 'new' ? 'New chat' : view === 'thread' ? 'Your ticket' : 'Chat with HYBRD Staff'}</h2>
          </div>
          <button type="button" className="hc-ic" onClick={closeHelp} aria-label="Close Help Center" ref={closeRef} data-testid="help-close"><Icon name="x" size={18} /></button>
        </header>
        {!backend ? <div className="hc-body"><p className="muted hc-pad">Loading…</p></div>
          : view === 'new' ? <NewChat backend={backend} available={available} />
          : view === 'thread' && ticketId ? <Thread key={ticketId} backend={backend} id={ticketId} />
          : <Home backend={backend} available={available} />}
      </section>
    </div>
  );
}

function useTickets(backend: HelpBackend) {
  const [list, setList] = useState<MyTicket[] | null>(null);
  const [err, setErr] = useState('');
  const [off, setOff] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => backend.mine().then((l) => { if (alive) { setList(l); setErr(''); setOff(false); setHelpStatus({ unread: l.filter((t) => t.unread).length, available: true }); } })
      .catch((e) => { if (!alive) return; if (helpUnavailable(e)) { setOff(true); setList([]); setHelpStatus({ available: false, unread: 0 }); } else setErr(friendlyHelpError(e)); });
    load();
    const onStorage = (e: StorageEvent) => { if (e.key === HELP_DEMO_KEY) load(); };
    window.addEventListener(HELP_CHANGED_EVENT, load); window.addEventListener('storage', onStorage);
    const iv = backend.kind === 'live' ? window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30_000) : 0;
    return () => { alive = false; window.removeEventListener(HELP_CHANGED_EVENT, load); window.removeEventListener('storage', onStorage); if (iv) window.clearInterval(iv); };
  }, [backend]);
  return { list, err, off };
}

function Home({ backend, available }: { backend: HelpBackend; available: boolean | null }) {
  const { profile } = useStore();
  const nav = useNavigate();
  const { list, err, off } = useTickets(backend);
  const unavailable = off || available === false;
  const first = (profile.name || '').trim().split(' ')[0];
  const go = (to: string) => { closeHelp(); nav(to); };
  const email = supportEmail();
  const active = (list || []).filter((t) => t.status === 'open' || t.status === 'in_progress');
  const past = (list || []).filter((t) => t.status === 'resolved' || t.status === 'closed');
  return (
    <div className="hc-body" data-testid="help-home">
      <div className="hc-hero">
        <h3>{first ? 'Hi ' + first + ', how can we help?' : 'How can we help?'}</h3>
        <p className="muted">Start a chat with HYBRD Staff about anything: a bug, your account, workouts, GPS, nutrition or an idea. Every chat gets its own ticket number so you can follow it here.</p>
        <button type="button" className="btn y block" onClick={() => showHelpView('new')} disabled={unavailable} data-testid="help-new"><Icon name="plus" size={18} />Start a new chat</button>
        {backend.kind === 'demo' && <p className="hc-note" data-testid="help-local-note"><Icon name="info" size={14} />Local mode: chats are saved on this device only. Nobody at HYBRD receives them until this copy is connected to a server.</p>}
        {unavailable && <p className="hc-note warn" role="status" data-testid="help-unavailable"><Icon name="alert" size={14} />Help chat isn’t switched on for this server yet.{email ? <> Email <a href={'mailto:' + email}>{email}</a> or use Report a problem below.</> : ' Use Report a problem below.'}</p>}
      </div>

      {err && <p className="hc-note warn" role="alert">{err}</p>}
      {list === null ? <p className="muted hc-pad">Loading your tickets…</p> : list.length > 0 && (
        <>
          {active.length > 0 && <TicketGroup title="Open tickets" items={active} />}
          {past.length > 0 && <TicketGroup title="Past tickets" items={past} />}
        </>
      )}
      {list !== null && list.length === 0 && !unavailable && <p className="muted small hc-pad" data-testid="help-no-tickets">You haven’t started any chats yet. Your tickets will show up here.</p>}

      <div className="hc-sec">
        <h4>More help</h4>
        <button type="button" className="hc-link" onClick={() => go('/help/report-problem')}><Icon name="alert" size={17} /><span><b>Report a problem</b><small>Send a bug report with details</small></span><Icon name="chevron" size={15} /></button>
        <button type="button" className="hc-link" onClick={() => go('/help/misconduct')}><Icon name="flag" size={17} /><span><b>Report someone’s behavior</b><small>Harassment, threats, scams, impersonation</small></span><Icon name="chevron" size={15} /></button>
        <button type="button" className="hc-link" onClick={() => go('/settings/help')}><Icon name="book" size={17} /><span><b>Help & tips</b><small>Install, GPS, steps, music, iPhone limits</small></span><Icon name="chevron" size={15} /></button>
      </div>
      <p className="muted small hc-pad hc-911">If you or someone else is in immediate danger, call 911.</p>
    </div>
  );
}

function TicketGroup({ title, items }: { title: string; items: MyTicket[] }) {
  return (
    <div className="hc-sec" data-testid={'help-group-' + (title.startsWith('Open') ? 'open' : 'past')}>
      <h4>{title}</h4>
      <div className="hc-tickets">
        {items.map((t) => (
          <button type="button" key={t.id} className={'hc-ticket' + (t.unread ? ' unread' : '')} onClick={() => showHelpView('thread', t.id)} data-testid={'help-ticket-' + t.code}>
            <span className="hc-ticket-top"><span className="hc-code mono">{t.code}</span><StatusChip s={t.status} />{t.unread && <span className="hc-new">New reply</span>}<span className="hc-time muted">{short(t.lastMessageAt)}</span></span>
            <b className="hc-ticket-subj">{t.subject}</b>
            {t.last && <span className="hc-ticket-last muted">{t.last.fromStaff ? 'HYBRD Staff: ' : 'You: '}{t.last.body}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

function StatusChip({ s }: { s: MyTicket['status'] }) { const st = HELP_STATUS[s]; return <span className={'hc-chip ' + st.tone}>{st.label}</span>; }

function useAutoGrow(v: string, max = 160) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const el = ref.current; if (!el) return; el.style.height = 'auto'; el.style.height = Math.min(max, el.scrollHeight) + 'px'; }, [v, max]);
  return ref;
}

function NewChat({ backend, available }: { backend: HelpBackend; available: boolean | null }) {
  const loc = useLocation();
  const [topic, setTopic] = useState<HelpTopic | ''>('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ta = useAutoGrow(body, 240);
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault(); setErr('');
    if (!topic) { setErr('Choose what it’s about.'); return; }
    const bad = validateHelpBody(body, true); if (bad) { setErr(bad); return; }
    setBusy(true);
    try {
      const ctx = appContext({ build: APP_BUILD, route: loc.pathname, ua: navigator.userAgent, standalone: isStandalone(), online: navigator.onLine, theme: document.documentElement.dataset.theme || undefined });
      const r = await backend.open({ topic, body: body.trim(), context: ctx });
      sessionStorage.setItem('hybrd:help-created', r.id);
      showHelpView('thread', r.id);
    } catch (x) { setErr(friendlyHelpError(x)); if (helpUnavailable(x)) setHelpStatus({ available: false }); } finally { setBusy(false); }
  };
  return (
    <form className="hc-body hc-form" onSubmit={submit} data-testid="help-new-form">
      <div className="hc-sec">
        <h4>What’s it about?</h4>
        <div className="hc-topics" role="radiogroup" aria-label="Topic">
          {HELP_TOPICS.map((t) => <button type="button" key={t.v} role="radio" aria-checked={topic === t.v} className={'hc-topic' + (topic === t.v ? ' on' : '')} onClick={() => setTopic(t.v)} data-testid={'help-topic-' + t.v}><Icon name={t.icon} size={16} /><span>{t.label}</span></button>)}
        </div>
      </div>
      <div className="hc-sec">
        <label className="hc-label" htmlFor="hc-first">Your message</label>
        <textarea id="hc-first" ref={ta} className="hc-input" rows={5} maxLength={HELP_LIMITS.bodyMax} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Tell us what’s going on. If something isn’t working, say which screen, what you expected and what happened." data-testid="help-first-message" />
        <div className="hc-count muted small">{body.trim().length} / {HELP_LIMITS.bodyMax}</div>
        <p className="muted small hc-fine">We add your app build, device type, browser and the screen you were on so staff can help faster. No location or health data.</p>
      </div>
      {err && <p className="hc-note warn" role="alert" data-testid="help-error">{err}</p>}
      <div className="hc-foot"><button type="submit" className="btn y block" disabled={busy || available === false} data-testid="help-start">{busy ? 'Starting chat…' : 'Start chat'}</button></div>
    </form>
  );
}

/** Index of the first message of the run of consecutive messages from the same side that message i belongs to. */
function runStart(list: MyThread['messages'], i: number) {
  let k = i;
  while (k > 0 && list[k - 1].kind !== 'status' && list[k - 1].fromStaff === list[i].fromStaff) k--;
  return k;
}

function Thread({ backend, id }: { backend: HelpBackend; id: string }) {
  const [t, setT] = useState<MyThread | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [created] = useState(() => { try { const v = sessionStorage.getItem('hybrd:help-created') === id; if (v) sessionStorage.removeItem('hybrd:help-created'); return v; } catch { return false; } });
  const listRef = useRef<HTMLDivElement>(null);
  const ta = useAutoGrow(msg, 140);
  const myAv = useMyChatAvatar();
  const lastStaff = useMemo(() => (t ? Math.max(0, ...t.messages.filter((m) => m.fromStaff).map((m) => m.createdAt)) : 0), [t]);
  useEffect(() => {
    let alive = true;
    const load = () => backend.thread(id).then((x) => { if (alive) { setT(x); setErr(''); } }).catch((e) => { if (alive) setErr(friendlyHelpError(e)); });
    load();
    const onStorage = (e: StorageEvent) => { if (e.key === HELP_DEMO_KEY) load(); };
    window.addEventListener(HELP_CHANGED_EVENT, load); window.addEventListener('storage', onStorage);
    const iv = backend.kind === 'live' ? window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, 15_000) : 0;
    return () => { alive = false; window.removeEventListener(HELP_CHANGED_EVENT, load); window.removeEventListener('storage', onStorage); if (iv) window.clearInterval(iv); };
  }, [backend, id]);
  // Seen: mark read whenever a new staff message shows up while the ticket is open.
  const seen = useRef(0);
  useEffect(() => { if (t && lastStaff > seen.current) { seen.current = lastStaff; backend.markRead(id).catch(() => undefined); } }, [t, lastStaff, backend, id]);
  const count = t?.messages.length || 0;
  useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [count]);
  const send = async (e?: React.FormEvent) => {
    e?.preventDefault(); if (!t) return;
    const bad = validateHelpBody(msg, false); if (bad) { setErr(bad); return; }
    setBusy(true); setErr('');
    try { await backend.send(id, msg.trim()); setMsg(''); setT(await backend.thread(id)); } catch (x) { setErr(friendlyHelpError(x)); } finally { setBusy(false); }
  };
  const copy = async () => { if (!t) return; try { await navigator.clipboard.writeText(t.code); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* clipboard blocked */ } };
  if (!t) return <div className="hc-body">{err ? <p className="hc-note warn" role="alert">{err}</p> : <p className="muted hc-pad">Loading…</p>}</div>;
  const closed = t.status === 'closed';
  return (
    <>
      <div className="hc-tbar" data-testid="help-thread-head">
        <div className="hc-tbar-l">
          <span className="hc-code big mono" data-testid="help-ticket-code">{t.code}</span>
          <button type="button" className="hc-copy" onClick={copy} aria-label={'Copy ticket number ' + t.code}>{copied ? <><Icon name="check" size={13} />Copied</> : <><Icon name="copy" size={13} />Copy</>}</button>
        </div>
        <StatusChip s={t.status} />
        <div className="hc-tbar-sub muted small">{topicLabel(t.topic)} · opened {when(t.createdAt)}</div>
      </div>
      <div className="hc-body hc-thread" ref={listRef} data-testid="help-thread">
        {created && <div className="hc-created" role="status" data-testid="help-created"><Icon name="check" size={16} /><span>Ticket <b className="mono">{t.code}</b> created. HYBRD Staff will reply in this chat, and the Help button shows a dot when they do.</span></div>}
        <div className="hc-sys">Ticket {t.code} opened · {when(t.createdAt)}</div>
        {t.messages.map((m, i) => m.kind === 'status'
          ? <div key={m.id} className="hc-sys">{m.body} · {when(m.createdAt)}</div>
          : <div key={m.id} className={'hc-msg ' + (m.fromStaff ? 'staff' : 'me') + (lastOfRun(t.messages, i, (a, b) => a.fromStaff === b.fromStaff, (x) => x.kind === 'status') ? ' run-end' : ' run-mid')}>
              <span className="hc-av-slot">{lastOfRun(t.messages, i, (a, b) => a.fromStaff === b.fromStaff, (x) => x.kind === 'status')
                ? (m.fromStaff ? <ChatAvatar staff /> : <ChatAvatar url={myAv.url} name={myAv.name} />)
                : <ChatAvatar hidden />}</span>
              <div className="hc-msg-col">
                {m.fromStaff && <span className="hc-from">HYBRD Staff</span>}
                {!m.fromStaff && i === runStart(t.messages, i) && myAv.name && <span className="hc-from me">{myAv.name}</span>}
                <div className="hc-bubble">{m.body}</div>
                <span className="hc-at muted">{when(m.createdAt)}</span>
              </div>
            </div>)}
        {!t.messages.some((m) => m.fromStaff) && !closed && <div className="hc-sys soft">{HELP_STATUS[t.status].sub}</div>}
      </div>
      {closed ? (
        <div className="hc-foot hc-closed" data-testid="help-closed">
          <p className="muted small">This ticket is closed. Start a new chat if you still need help.</p>
          <button type="button" className="btn y block" onClick={() => showHelpView('new')}>Start a new chat</button>
        </div>
      ) : (
        <form className="hc-foot hc-compose" onSubmit={send} data-testid="help-composer">
          {t.status === 'resolved' && <p className="muted small hc-resolved">Marked resolved. Send a message to reopen it.</p>}
          {err && <p className="hc-note warn" role="alert">{err}</p>}
          <div className="hc-compose-row">
            <textarea ref={ta} className="hc-input" rows={1} maxLength={HELP_LIMITS.bodyMax} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={'Message about ' + t.code} aria-label="Message HYBRD Staff"
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); send(); } }} data-testid="help-message" />
            <button type="submit" className="hc-send" disabled={busy || !msg.trim()} aria-label="Send" data-testid="help-send"><Icon name="send" size={18} /></button>
          </div>
        </form>
      )}
    </>
  );
}
