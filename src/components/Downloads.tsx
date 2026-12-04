// Messages › owner-approved downloads: the request card (Allow / Deny for the owner, status for the person asking),
// download + screenshot notice lines, and the save sheet (iPhone: share sheet → Save to Photos; elsewhere a download).
import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { Sheet } from './ui';
import { WorkoutCardView } from './Social';
import { useStore } from '../lib/store';
import { dlItemLabel, systemText, type DownloadReq } from '../lib/messages';
import type { DmBackend, MessageView } from '../lib/messagesApi';
import { canShareFile, fetchBlob, isIOS, renderWorkoutPng, saveFile } from '../lib/dmDownload';

const first = (n: string) => n.split(' ')[0] || n;

function Thumb({ m }: { m?: MessageView }) {
  if (!m || m.deletedAt) return <span className="dm-dl-thumb none" aria-hidden="true"><Icon name="file" size={18} /></span>;
  if (m.kind === 'image' && m.media?.url) return <img className="dm-dl-thumb" src={m.media.url} alt="" />;
  if (m.kind === 'video') return <span className="dm-dl-thumb vid" aria-hidden="true">{m.media?.poster ? <img src={m.media.poster} alt="" /> : null}<Icon name="play" size={14} fill /></span>;
  return <span className="dm-dl-thumb wk" aria-hidden="true"><Icon name="bolt" size={18} /></span>;
}

/** The chat card for a {type:'dl_request'} line. Owner: Allow / Deny. Requester: Pending / Allowed + Download / Denied. Others: a plain line. */
export function DlRequestCard({ m, req, item, meId, nameOf, busy, onDecide, onDownload, onForward }: {
  m: MessageView; req?: DownloadReq; item?: MessageView; meId: string; nameOf: (id: string) => string; busy?: boolean;
  onDecide: (r: DownloadReq, allow: boolean) => void; onDownload: (r: DownloadReq, item: MessageView) => void; onForward?: (item: MessageView) => void;
}) {
  const e = m.system!;
  const owner = e.targets?.[0] || '';
  const iOwn = owner === meId, iAsked = e.actor === meId;
  if (!iOwn && !iAsked) return <div className="dm-sys" data-testid="dm-system">{systemText(e, nameOf, meId)}</div>;
  const what = dlItemLabel(e.item);
  const fwd = (req?.purpose || e.purpose) === 'forward';
  const verb = fwd ? 'forward' : 'download';
  const status = req?.status;
  const gone = !item || !!item.deletedAt;
  const title = iOwn ? <><b>{first(nameOf(e.actor))}</b> wants to {verb} your {what}</> : <>You asked to {verb} <b>{first(nameOf(owner))}</b>’s {what}</>;
  const sub = item?.kind === 'workout' ? item.workout?.title : item?.body?.trim() || (item?.kind === 'video' ? 'Video' : item?.kind === 'image' ? 'Photo' : '');
  const used = fwd ? !!req?.forwardedAt : !!req?.downloadedAt;
  return (
    <div className={`dm-dl ${iOwn ? 'owner' : 'asker'}${fwd ? ' fwd' : ''}`} data-testid={iOwn ? (fwd ? 'dm-fw-owner' : 'dm-dl-owner') : (fwd ? 'dm-fw-asker' : 'dm-dl-asker')} role="group" aria-label={iOwn ? `${nameOf(e.actor)} wants to ${verb} your ${what}` : `${fwd ? 'Forward' : 'Download'} request for ${nameOf(owner)}’s ${what}`}>
      <div className="dm-dl-top">
        <Thumb m={item} />
        <div className="dm-dl-txt">
          <p className="dm-dl-t">{title}</p>
          {sub ? <p className="dm-dl-s">{sub}</p> : null}
        </div>
        {status && <span className={`dm-dl-pill ${status}`} data-testid="dm-dl-status">{status === 'pending' ? <><Icon name="timer" size={12} />Pending</> : status === 'allowed' ? <><Icon name="check" size={12} />Allowed</> : <><Icon name="x" size={12} />Denied</>}</span>}
      </div>
      {iOwn && !gone && status === 'pending' && (
        <div className="dm-dl-acts">
          <button className="dm-dl-btn" onClick={() => req && onDecide(req, false)} disabled={busy || !req} data-testid="dm-dl-deny">Deny</button>
          <button className="dm-dl-btn y" onClick={() => req && onDecide(req, true)} disabled={busy || !req} data-testid="dm-dl-allow"><Icon name="check" size={16} />Allow</button>
        </div>
      )}
      {iOwn && !gone && status && status !== 'pending' && (
        <div className="dm-dl-foot">
          <span>{status === 'allowed' ? (used ? `${first(nameOf(e.actor))} ${fwd ? 'forwarded' : 'downloaded'} it` : `${first(nameOf(e.actor))} can ${verb} it`) : `${first(nameOf(e.actor))} can’t ${verb} it`}</span>
          <button className="dm-dl-link" onClick={() => req && onDecide(req, status !== 'allowed')} disabled={busy} data-testid="dm-dl-change">{status === 'allowed' ? 'Revoke' : 'Allow instead'}</button>
        </div>
      )}
      {iAsked && !gone && status === 'pending' && <p className="dm-dl-foot muted">{first(nameOf(owner))} chooses Allow or Deny. You’ll see it here.</p>}
      {iAsked && !gone && status === 'allowed' && item && !fwd && (
        <div className="dm-dl-acts one"><button className="dm-dl-btn y" onClick={() => req && onDownload(req, item)} disabled={busy} data-testid="dm-dl-download"><Icon name="download" size={16} />Download</button></div>
      )}
      {iAsked && !gone && status === 'allowed' && item && fwd && (
        <div className="dm-dl-acts one"><button className="dm-dl-btn y" onClick={() => onForward?.(item)} disabled={busy} data-testid="dm-fw-forward"><Icon name="forward" size={16} />Forward</button></div>
      )}
      {iAsked && !gone && status === 'denied' && <p className="dm-dl-foot muted">{first(nameOf(owner))} didn’t allow this {verb}. You can still view it in the chat.</p>}
      {gone && <p className="dm-dl-foot muted">This {what} was unsent.</p>}
    </div>
  );
}

/** "Maya downloaded your photo" / "Leo took a screenshot of the chat" */
export function DlNotice({ m, meId, nameOf }: { m: MessageView; meId: string; nameOf: (id: string) => string }) {
  const e = m.system!;
  return (
    <div className={`dm-notice ${e.type}`} data-testid={`dm-notice-${e.type}`} role="note">
      <Icon name={e.type === 'screenshot' ? 'camera' : e.type === 'forwarded' ? 'forward' : 'download'} size={13} />
      <span>{systemText(e, nameOf, meId)}</span>
    </div>
  );
}

type Prep = { state: 'loading' } | { state: 'ready'; file: File; preview: string } | { state: 'error'; msg: string };
/** Prepares the file, then a tap on Save opens the iPhone share sheet (Save to Photos) or downloads it. */
export function DownloadSheet({ m, reqId, backend, ownerName, onClose, onSaved, friendlyError }: {
  m: MessageView; reqId?: string; backend: DmBackend; ownerName?: string; onClose: () => void;
  onSaved: (how: 'shared' | 'downloaded') => void; friendlyError: (e: unknown) => string;
}) {
  const { profile } = useStore();
  const [prep, setPrep] = useState<Prep>({ state: 'loading' });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true; let url = '';
    (async () => {
      try {
        const src = await backend.downloadSource(m, reqId);
        const blob = src.kind === 'workout' ? await renderWorkoutPng(src.workout, profile.units === 'imperial') : await fetchBlob(src.url, src.mime);
        const file = new File([blob], src.name, { type: blob.type || (src.kind === 'file' ? src.mime : 'image/png') });
        url = URL.createObjectURL(blob);
        if (live) setPrep({ state: 'ready', file, preview: url });
      } catch (e) { if (live) setPrep({ state: 'error', msg: friendlyError(e) }); }
    })();
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [m.id, reqId]); // eslint-disable-line react-hooks/exhaustive-deps
  const what = dlItemLabel(m.kind);
  const share = prep.state === 'ready' && canShareFile(prep.file);
  const save = async () => {
    if (prep.state !== 'ready' || saving) return;
    setSaving(true);
    try { const r = await saveFile(prep.file); if (r !== 'cancelled') onSaved(r); }
    finally { setSaving(false); }
  };
  return (
    <Sheet open onClose={onClose} title={`Download ${what}`}>
      <div className="dm-dls" data-testid="dm-dl-sheet">
        <div className="dm-dls-prev">
          {prep.state === 'loading' && <div className="dm-dls-load" role="status"><Icon name="refresh" size={20} /> Preparing…</div>}
          {prep.state === 'error' && <div className="dm-dls-load err" role="alert"><Icon name="info" size={18} /> {prep.msg}</div>}
          {prep.state === 'ready' && (m.kind === 'video' ? <video src={prep.preview} controls playsInline muted /> : m.kind === 'workout' && m.workout ? <WorkoutCardView w={m.workout} /> : <img src={prep.preview} alt="" />)}
        </div>
        {prep.state === 'ready' && <p className="muted small dm-dls-name"><Icon name="file" size={13} /> {prep.file.name} · {prep.file.size < 1024 * 1024 ? `${Math.max(1, Math.round(prep.file.size / 1024))} KB` : `${(prep.file.size / 1024 / 1024).toFixed(1)} MB`}</p>}
        <button className="btn y dm-dls-save" onClick={save} disabled={prep.state !== 'ready' || saving} data-testid="dm-dl-save">
          <Icon name={share ? 'share' : 'download'} size={18} />{share ? (m.kind === 'workout' ? 'Save to Photos or Files' : 'Save to Photos') : 'Save to this device'}
        </button>
        {share && <p className="muted small">Your share sheet opens. Choose <b>Save {m.kind === 'video' ? 'Video' : 'Image'}</b> to put it in Photos.</p>}
        {!share && isIOS() && prep.state === 'ready' && <p className="muted small">If it opens in a new tab, tap Share › Save to Files.</p>}
        {ownerName && <p className="dm-dls-note small"><Icon name="bell" size={13} /> {first(ownerName)} will see that you downloaded it.</p>}
      </div>
    </Sheet>
  );
}
