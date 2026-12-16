// Help › Report a problem (app issues), File a misconduct claim (about a person) and My requests. Cases go to the staff
// console queues (/admin). Live accounts use the support_* RPCs; Local mode / signed out keeps a demo copy on this device.
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Page, Card, Empty } from '../components/ui';
import { Icon } from '../components/Icon';
import { Verified } from '../components/VerifiedBadge';
import { useAuth } from '../lib/auth';
import { getSupabase } from '../lib/supabase';
import { useSocial } from '../lib/socialStore';
import { APP_BUILD } from '../lib/version';
import { CRISIS_LINES } from '../lib/safety';
import type { PublicProfile } from '../lib/social';
import {
  appContext, browserKV, CASE_STATUS, categoriesOf, categoryLabel, DemoSupport, friendlySupportError, SupabaseSupport, SUPPORT_LIMITS, validateSupport,
  type MyCase, type SupportBackend, type SupportKind,
} from '../lib/support';

function useSupportBackend(): SupportBackend | null {
  const { configured, ready, user } = useAuth();
  const [b, setB] = useState<SupportBackend | null>(null);
  useEffect(() => {
    let alive = true;
    if (configured && !ready) return;
    if (configured && user) getSupabase().then((sb) => { if (alive) setB(sb ? new SupabaseSupport(sb) : new DemoSupport(browserKV)); });
    else setB(new DemoSupport(browserKV));
    return () => { alive = false; };
  }, [configured, ready, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return b;
}
const supportEmail = () => window.HYBRD_CONFIG?.supportEmail || window.HYBRD_CONFIG?.contactEmail || '';

function SupportForm({ kind }: { kind: SupportKind }) {
  const backend = useSupportBackend();
  const social = useSocial();
  const loc = useLocation();
  const nav = useNavigate();
  const q = useMemo(() => new URLSearchParams(loc.search), [loc.search]);
  const [category, setCategory] = useState(q.get('c') || '');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [when, setWhen] = useState('');
  const [subject, setSubject] = useState<{ id: string; username: string; p?: PublicProfile } | null>(q.get('u') ? { id: q.get('u')!, username: q.get('n') || '' } : null);
  const [who, setWho] = useState('');
  const [hits, setHits] = useState<PublicProfile[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const misconduct = kind === 'misconduct';

  useEffect(() => {
    if (!misconduct || subject || who.trim().length < 2 || !social.backend) { setHits([]); return; }
    const t = window.setTimeout(() => { social.backend!.search(who.trim().replace(/^@/, '')).then((r) => setHits(r.slice(0, 6))).catch(() => setHits([])); }, 250);
    return () => window.clearTimeout(t);
  }, [who, subject, misconduct, social.backend]);

  const send = async () => {
    setErr('');
    const bad = validateSupport({ kind, category, title, details });
    if (bad) { setErr(bad); return; }
    if (!backend) return;
    setBusy(true);
    try {
      await backend.submit({
        kind, category, title, details, subjectId: misconduct ? subject?.id || null : null, subjectName: subject?.username ? '@' + subject.username : undefined,
        occurredAt: misconduct && when ? Date.parse(when) : null,
        context: misconduct ? null : appContext({ build: APP_BUILD, route: q.get('from') || document.referrer.replace(location.origin, '') || '/', ua: navigator.userAgent, standalone: matchMedia('(display-mode: standalone)').matches, online: navigator.onLine, theme: document.documentElement.dataset.theme }),
      });
      setDone(true); window.scrollTo(0, 0);
    } catch (e) { setErr(friendlySupportError(e)); } finally { setBusy(false); }
  };

  if (done) return (
    <Card>
      <div className="sf-done" data-testid="support-done">
        <div className="sf-done-ic"><Icon name="check" size={26} stroke={3} /></div>
        <h3>{misconduct ? 'Claim received' : 'Thanks, we got it'}</h3>
        <p className="muted">{misconduct ? 'Our team will review it against the Community Guidelines. The person won’t be told who filed it.' : 'Our team will look into it. Fixes ship in app updates, so keep HYBRD up to date.'}</p>
        {backend?.kind === 'demo' && <p className="muted small">Preview on this device: nothing was sent. Sign in to send it to the HYBRD team.</p>}
        <div className="sf-done-acts">
          <Link className="btn ghost" to="/help/requests" data-testid="support-done-mine">See my requests</Link>
          <button className="btn y" onClick={() => nav(-1)}>Done</button>
        </div>
      </div>
    </Card>
  );

  const cats = categoriesOf(kind);
  return (
    <>
      <Card>
        <div className="card-head"><h3>{misconduct ? 'What happened?' : 'What’s wrong?'}</h3></div>
        <div className="s-reasons" role="radiogroup" aria-label="Category" data-testid="support-cats">
          {cats.map((c) => (
            <button key={c.v} role="radio" aria-checked={category === c.v} className={category === c.v ? 'on' : ''} onClick={() => setCategory(c.v)} data-testid={'cat-' + c.v}>
              <span className="s-radio" /><span><b>{c.label}</b><span className="muted small">{c.sub}</span></span>
            </button>
          ))}
        </div>
        {category === 'minor_safety' && <p className="sf-inline-help small">If a child is in danger right now, call 911. You can also report child exploitation to the NCMEC CyberTipline at <a className="link" href="https://report.cybertip.org" target="_blank" rel="noreferrer">report.cybertip.org</a>.</p>}
        {category === 'threats' && <p className="sf-inline-help small">If someone is in immediate danger, call 911 or your local emergency number. For crisis support call or text <a className="link" href={CRISIS_LINES.call988}>988</a>.</p>}
      </Card>
      <Card>
        {misconduct && (
          <div className="field sup-who">
            <span>Who is this about? <span className="muted small">(optional if you don’t know their username)</span></span>
            {subject
              ? <div className="sup-subject" data-testid="support-subject"><Icon name="me" size={16} /><b>@{subject.username || 'selected account'}</b>{subject.p && <Verified p={subject.p} />}<button className="btn sm ghost" onClick={() => { setSubject(null); setWho(''); }}>Change</button></div>
              : <>
                <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="@username" autoCapitalize="off" autoCorrect="off" data-testid="support-who" />
                {hits.length > 0 && <div className="sup-hits">{hits.map((h) => <button key={h.id} onClick={() => { setSubject({ id: h.id, username: h.username, p: h }); setHits([]); }}><b>{h.displayName}</b><Verified p={h} /><span className="muted small">@{h.username}</span></button>)}</div>}
              </>}
          </div>
        )}
        <label className="field"><span>Title</span><input value={title} maxLength={SUPPORT_LIMITS.titleMax} onChange={(e) => setTitle(e.target.value)} placeholder={misconduct ? 'e.g. Insulting comments on my runs' : 'e.g. GPS stops when the screen locks'} data-testid="support-title" /></label>
        <label className="field"><span>{misconduct ? 'What happened' : 'What happened, and what did you expect?'}</span><textarea rows={6} value={details} maxLength={SUPPORT_LIMITS.detailsMax} onChange={(e) => setDetails(e.target.value)} placeholder={misconduct ? 'Where it happened (posts, comments, messages, a challenge…), when, and anything that helps us review it.' : 'Steps to make it happen again help a lot: what you tapped, which screen, and what you saw.'} data-testid="support-details" /></label>
        <div className="muted small" style={{ textAlign: 'right' }}>{details.trim().length}/{SUPPORT_LIMITS.detailsMax}</div>
        {misconduct && <label className="field"><span>When did it happen? <span className="muted small">(optional)</span></span><input type="date" value={when} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setWhen(e.target.value)} /></label>}
        {!misconduct && <p className="muted small">We’ll include your app build ({APP_BUILD}), device type, browser and the screen you came from, so we can reproduce it. No location, workouts or messages are included.</p>}
        {misconduct && <p className="muted small">The person won’t see your claim or who filed it. To report a single post, comment or message, you can also use Report on it directly.</p>}
        {err && <p className="sup-err" role="alert" data-testid="support-err">{err}{/email us/.test(err) && supportEmail() ? <> <a className="link" href={'mailto:' + supportEmail()}>{supportEmail()}</a></> : null}</p>}
        <button className="btn y block" disabled={busy || !category} onClick={send} data-testid="support-send">{busy ? 'Sending…' : misconduct ? 'Send claim' : 'Send report'}</button>
      </Card>
    </>
  );
}

export function ReportProblemPage() {
  return <Page title="Report a problem" kicker="Help · App issues" back="/settings/help"><SupportForm kind="app_issue" /></Page>;
}
export function MisconductClaimPage() {
  return (
    <Page title="Misconduct claim" kicker="Help · Safety" back="/settings/help">
      <SupportForm kind="misconduct" />
      <p className="muted small" style={{ padding: '0 4px' }}>See the <Link className="link" to="/safety/guidelines">Community Guidelines</Link> and <Link className="link" to="/safety/reporting">how reporting works</Link>.</p>
    </Page>
  );
}

export function MyRequestsPage() {
  const backend = useSupportBackend();
  const [list, setList] = useState<MyCase[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { if (backend) backend.mine().then(setList).catch((e) => { setErr(friendlySupportError(e)); setList([]); }); }, [backend]);
  return (
    <Page title="My requests" kicker="Help · Claims & app issues" back="/settings/help">
      <div className="sup-new">
        <Link className="btn sm" to="/help/report-problem"><Icon name="alert" size={16} />Report a problem</Link>
        <Link className="btn sm" to="/help/misconduct"><Icon name="flag" size={16} />File a misconduct claim</Link>
      </div>
      {err && <p className="sup-err">{err}</p>}
      {list === null ? <p className="muted">Loading…</p> : list.length === 0 ? <Empty icon="check" title="Nothing yet">Claims and app issues you send show up here with their status. Reports on posts and messages are in Settings › Safety › My reports.</Empty> : (
        <Card>
          <ul className="sup-list" data-testid="support-mine">
            {list.map((c) => (
              <li key={c.id}>
                <div className="sup-li-h"><b>{c.title}</b><span className={'sup-chip ' + CASE_STATUS[c.status].tone}>{CASE_STATUS[c.status].label}</span></div>
                <div className="muted small">{c.kind === 'misconduct' ? 'Misconduct claim' : 'App issue'} · {categoryLabel(c.kind, c.category)}{c.subjectName ? ' · ' + c.subjectName : ''} · {new Date(c.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</div>
                {c.reply && <div className="sup-reply"><span className="muted small">Reply from HYBRD</span><p>{c.reply}</p></div>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </Page>
  );
}
