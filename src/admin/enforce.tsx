// Enforcement sheet: warn, restrict messaging, suspend (1, 3, 7, 30 days or custom) or terminate, always tied to a
// Community Guideline, with the exact message the person will see, then the in-app warning dialog to confirm.
import { useMemo, useState } from 'react';
import { Sheet } from '../components/ui';
import { Icon } from '../components/Icon';
import { askConfirm } from '../lib/confirm';
import { useToast } from '../lib/toast';
import { GUIDELINES, guidelineById, REPORT_REASONS, type GuidelineId } from '../lib/safety';
import { MISCONDUCT_CATEGORIES } from '../lib/support';
import { can, canActOn, DURATIONS, ENFORCE, fmtDays, friendlyAdminError, MAX_DAYS, noteTemplate, NOTE_LIMITS, validateEnforce, type CaseKind, type CaseStore, type EnforceAction, type StaffRole } from './core';
import { useAdmin, fmtD } from './AdminApp';

export function guidelineFor(kind: CaseKind | undefined, category: string | undefined): GuidelineId | '' {
  if (!kind || !category) return '';
  if (kind === 'report') return (REPORT_REASONS.find((r) => r.v === category)?.guideline as GuidelineId) || '';
  if (kind === 'misconduct') return (MISCONDUCT_CATEGORIES.find((c) => c.v === category)?.guideline as GuidelineId) || '';
  return '';
}

export interface EnforceTarget { id: string; name: string; username?: string | null; staffRole?: StaffRole | null }
export function EnforceSheet({ target, preset = 'warn', caseRef, onClose, onDone }: {
  target: EnforceTarget; preset?: EnforceAction; caseRef?: { store: CaseStore; id: string; kind?: CaseKind; category?: string }; onClose: () => void; onDone: () => void;
}) {
  const { backend, me } = useAdmin();
  const toast = useToast();
  const [action, setAction] = useState<EnforceAction>(preset);
  const [guideline, setGuideline] = useState<GuidelineId | ''>(guidelineFor(caseRef?.kind, caseRef?.category));
  const [days, setDays] = useState<number>(3);
  const [custom, setCustom] = useState('');
  const [note, setNote] = useState('');
  const [edited, setEdited] = useState(false);
  const [internal, setInternal] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const timed = action === 'suspend' || action === 'restrict_messaging';
  const d = custom ? Number(custom) : days;
  const msg = edited ? note : noteTemplate(action, guideline, timed ? d : null);
  const who = target.username ? '@' + target.username : target.name;
  const blocked = canActOn(me, target);
  const g = guideline ? guidelineById(guideline) : null;
  const ends = timed && Number.isInteger(d) && d > 0 ? Date.now() + d * 86_400_000 : null;
  const input = useMemo(() => ({ userId: target.id, action, guideline, note: msg, internal, days: timed ? d : null, store: caseRef?.store || null, caseId: caseRef?.id || null }), [target.id, action, guideline, msg, internal, timed, d, caseRef]);

  const review = async () => {
    setErr('');
    if (!blocked.ok) { setErr(blocked.why); return; }
    const bad = validateEnforce(input, me.role); if (bad) { setErr(bad); return; }
    const e = ENFORCE[action];
    const heading = action === 'warn' ? 'Send ' + who + ' a warning?' : action === 'restrict_messaging' ? 'Restrict ' + who + '’s messaging for ' + fmtDays(d) + '?' : action === 'suspend' ? 'Suspend ' + who + ' for ' + fmtDays(d) + '?' : 'Terminate ' + who + '?';
    const body = action === 'terminate'
      ? 'Their account is banned from Friends & Stories, Messages and calls, hidden from everyone, and they see a banned screen when they open HYBRD. They can appeal once within 30 days. Only an owner can reinstate it.'
      : action === 'suspend' ? 'They’re hidden from everyone and can’t post, comment, message or call until it ends. They see the reason and end date when they open HYBRD.'
      : action === 'restrict_messaging' ? 'They can’t message or call anyone until it ends. They see why in the app.'
      : 'They’ll see this warning, with the guideline, the next time they open HYBRD. Nothing is limited.';
    const ok = await askConfirm({
      title: heading, body, tone: e.tone, icon: e.icon, confirmLabel: e.verb, permanent: false, testid: 'adm-enforce-confirm',
      facts: [g ? 'Guideline: ' + g.title : '', ends ? 'Ends ' + fmtD(ends) : '', caseRef ? 'Resolves the case' : ''].filter(Boolean),
    });
    if (!ok) return;
    setBusy(true);
    try { await backend.enforce(input); toast(e.label === 'Warn' ? 'Warning sent to ' + who : ENFORCE[action].label + ': ' + who); onDone(); onClose(); }
    catch (x) { setErr(friendlyAdminError(x)); } finally { setBusy(false); }
  };

  return (
    <Sheet open onClose={onClose} title={'Take action on ' + who}>
      <div className="adm-enf" data-testid="adm-enforce">
        {!blocked.ok && <div className="adm-alert bad">{blocked.why}</div>}
        <div className="adm-enf-acts" role="radiogroup" aria-label="Action">
          {(Object.keys(ENFORCE) as EnforceAction[]).map((k) => {
            const allowed = can(me.role, ENFORCE[k].perm);
            return (
              <button key={k} role="radio" aria-checked={action === k} className={'adm-enf-act ' + ENFORCE[k].tone + (action === k ? ' on' : '')} disabled={!allowed} onClick={() => { setAction(k); setErr(''); }} data-testid={'adm-act-' + k}>
                <Icon name={ENFORCE[k].icon} size={18} /><b>{ENFORCE[k].label}</b><span className="small">{allowed ? ENFORCE[k].sub : 'Owners only. Assign the case to an owner with a note.'}</span>
              </button>
            );
          })}
        </div>
        <label className="field"><span>Guideline broken</span>
          <select value={guideline} onChange={(e) => setGuideline(e.target.value as GuidelineId)} data-testid="adm-guideline">
            <option value="">Choose a guideline…</option>
            {GUIDELINES.map((x) => <option key={x.id} value={x.id}>{x.title} — {x.short}</option>)}
          </select>
        </label>
        {timed && (
          <div className="field"><span>Duration</span>
            <div className="adm-days" role="radiogroup" aria-label="Duration">
              {DURATIONS.map((n) => <button key={n} role="radio" aria-checked={!custom && days === n} className={!custom && days === n ? 'on' : ''} onClick={() => { setDays(n); setCustom(''); }} data-testid={'adm-days-' + n}>{fmtDays(n)}</button>)}
              <label className={'adm-days-custom' + (custom ? ' on' : '')}><input inputMode="numeric" value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder="Custom" aria-label={'Custom days, 1 to ' + MAX_DAYS} /><span>days</span></label>
            </div>
            {ends && <span className="muted small">Ends {fmtD(ends)}</span>}
          </div>
        )}
        <label className="field"><span>Message they’ll see</span><textarea rows={4} maxLength={NOTE_LIMITS.max} value={msg} onChange={(e) => { setEdited(true); setNote(e.target.value); }} placeholder="Explain what broke the rules, without naming who reported it." data-testid="adm-note" /></label>
        <div className="muted small adm-count-r">{msg.trim().length}/{NOTE_LIMITS.max} · Never name the reporter.</div>
        <label className="field"><span>Internal note <span className="muted small">(staff only)</span></span><textarea rows={2} maxLength={NOTE_LIMITS.internal} value={internal} onChange={(e) => setInternal(e.target.value)} placeholder="Evidence, links, context for other staff" /></label>
        {g && (
          <div className={'adm-preview ' + ENFORCE[action].tone} aria-label="Preview of what they see">
            <span className="adm-kicker">{action === 'warn' ? 'Official warning' : action === 'terminate' ? 'Account terminated' : action === 'suspend' ? 'Account suspended' : 'Messaging restricted'}</span>
            <p>{msg || '…'}</p><span className="muted small">Guideline: {g.title}{ends ? ' · until ' + fmtD(ends) : ''}</span>
          </div>
        )}
        {err && <div className="adm-alert bad" role="alert" data-testid="adm-enforce-err">{err}</div>}
        <button className={'btn block ' + (ENFORCE[action].tone === 'danger' ? 'adm-btn-danger' : 'adm-btn-caution')} disabled={busy || !blocked.ok} onClick={review} data-testid="adm-enforce-review">{busy ? 'Working…' : 'Review: ' + ENFORCE[action].verb.toLowerCase()}</button>
      </div>
    </Sheet>
  );
}

/** Lift a suspension / restriction, withdraw a warning, or reinstate a terminated account (owners), with a reason. */
export function LiftSheet({ decision, who, onClose, onDone }: { decision: { id: string; action: string }; who: string; onClose: () => void; onDone: () => void }) {
  const { backend } = useAdmin();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const verb = decision.action === 'terminate' ? 'Reinstate account' : decision.action === 'warn' ? 'Withdraw warning' : decision.action === 'suspend' ? 'Lift suspension' : 'Lift restriction';
  const go = async () => {
    setErr('');
    if (reason.trim().length < 5) { setErr('Give a reason (at least 5 characters). It’s saved in the moderation log.'); return; }
    if (!(await askConfirm({ title: verb + ' for ' + who + '?', body: decision.action === 'terminate' ? 'Their account becomes active again: visible, and able to post, message and call.' : 'This takes effect right away.', confirmLabel: verb, tone: 'caution', icon: 'undo', testid: 'adm-lift-confirm' }))) return;
    setBusy(true);
    try { await backend.lift(decision.id, reason); toast(verb + ': ' + who); onDone(); onClose(); } catch (x) { setErr(friendlyAdminError(x)); } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title={verb}>
      <div className="adm-enf" data-testid="adm-lift">
        <label className="field"><span>Reason (staff only, saved in the log)</span><textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Appeal accepted after reviewing the messages" data-testid="adm-lift-reason" /></label>
        {err && <div className="adm-alert bad">{err}</div>}
        <button className="btn y block" disabled={busy} onClick={go} data-testid="adm-lift-go">{busy ? 'Working…' : verb}</button>
      </div>
    </Sheet>
  );
}
