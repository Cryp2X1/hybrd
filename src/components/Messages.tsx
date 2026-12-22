// Messages UI pieces: chat avatars, message bubbles (reactions, replies, media, workout cards, safe links), the report,
// forward and workout sheets, and the in-app notification banner. Pages live in src/pages/Messages.tsx.
import { memo, useEffect, useRef, useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from './Icon';
import { Empty, Sheet } from './ui';
import { SafetyReportSheet, type ReportMsg } from './Safety';
import { SAvatar, SampleTag, WorkoutCardView } from './Social';
import { ReactionBar, ReactionSummaryBtn, usePressToReact } from './Reactions';
import { useMessages } from '../lib/messagesStore';
import { useStore } from '../lib/store';
import { useToast } from '../lib/toast';
import { activityLabel, fmtTime, hybridScore } from '../lib/calc';
import { workoutCard, type PublicProfile, type ReactionType, type WorkoutCard } from '../lib/social';
import { clockTime, friendlyDmError, linkify, linkRisk, listTime, STATUS_LABEL, systemText, type Seg } from '../lib/messages';
import type { ConvView, MessageView } from '../lib/messagesApi';
import { isCallEvent } from '../lib/calls';
import { CallLogCard } from './Call';
import { Verified } from './VerifiedBadge';
import { VoiceMessageBubble } from './VoiceMessage';
import { clampBubbleAspect, fmtVideoDuration, videoPosterUrlWithFragment } from '../lib/videoThumb';

// ---------- avatars ----------
export function ConvAvatar({ c, size = 52 }: { c: ConvView; size?: number }) {
  if (c.kind === 'group') {
    const two = c.others.slice(0, 2);
    return (
      <span className="dm-gav" style={{ width: size, height: size }} aria-hidden="true">
        {two.length === 0 ? <SAvatar p={{ displayName: c.title }} size={size} /> : two.map((m, i) => <span key={m.userId} className={`dm-gav-${i}`}><SAvatar p={m.profile} size={Math.round(size * 0.68)} /></span>)}
      </span>
    );
  }
  const o = c.others[0];
  return <span className="dm-av-wrap"><SAvatar p={o?.profile} size={size} />{c.presence === 'Active now' && <i className="dm-online" aria-label="Active now" />}</span>;
}
export const isSampleConv = (c: ConvView) => c.kind === 'direct' && !!c.others[0]?.profile.sample;

// ---------- safe links (no auto-fetched previews; risky links + stranger links ask first) ----------
export function LinkText({ text, careful }: { text: string; careful: boolean }) {
  const [ask, setAsk] = useState<Seg | null>(null);
  const segs = linkify(text);
  return (
    <>
      {segs.map((s, i) => s.t === 'text' ? <span key={i}>{s.v}</span> : (
        <a key={i} href={s.href} target="_blank" rel="noopener noreferrer nofollow ugc" className={`dm-link ${s.risky ? 'risky' : ''}`}
          onClick={(e) => { if (careful || s.risky) { e.preventDefault(); setAsk(s); } }} data-testid="dm-link">
          {s.risky && <span aria-label="Warning">⚠️ </span>}{s.v}
        </a>
      ))}
      {ask && <Sheet open onClose={() => setAsk(null)} title="Leaving HYBRD">
        <div data-testid="link-warning">
          <p>This link opens <b className="mono">{ask.domain}</b> outside HYBRD.</p>
          {(() => { const r = linkRisk(ask.href!); return r.risky ? <ul className="dm-risks">{r.reasons.map((x) => <li key={x}>⚠️ {x}</li>)}</ul> : null; })()}
          <p className="muted small">Only open links from people you trust. HYBRD will never ask for your password, a login code or money in a message.</p>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn ghost" onClick={() => setAsk(null)}>Cancel</button>
            <a className="btn y" href={ask.href} target="_blank" rel="noopener noreferrer nofollow ugc" onClick={() => setAsk(null)}>Open link</a>
          </div>
        </div>
      </Sheet>}
    </>
  );
}

// ---------- message bubble ----------
export interface BubbleProps {
  m: MessageView;
  group: boolean;
  first: boolean;
  last: boolean;
  showStatus: boolean;
  blurMedia: boolean;
  careful: boolean;
  nameOf: (id: string) => string;
  meId: string;
  onMenu: (m: MessageView, rect: DOMRect, pointerId: number | null) => void;
  onReactors: (m: MessageView) => void;
  onReplyJump: (id: string) => void;
  onRetry?: (m: MessageView) => void;
  onDiscard?: (m: MessageView) => void;
  onOpenMedia: (m: MessageView) => void;
  onLove?: (m: MessageView) => void;
}
function VideoMessageBubble({ url, poster, duration, blurred, onReveal }: { url: string; poster?: string; duration?: number; blurred: boolean; onReveal: () => void }) {
  const [playing, setPlaying] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  const [liveReady, setLiveReady] = useState(false);
  const durLabel = fmtVideoDuration(duration);
  const showPosterImg = !!poster && !posterFailed;

  if (blurred) {
    return (
      <>
        {showPosterImg ? <img className="dm-vid-thumb" src={poster} alt="" draggable={false} onError={() => setPosterFailed(true)} /> : <div className="dm-vid-fallback" aria-hidden="true" />}
        <button className="dm-reveal" onClick={(e) => { e.stopPropagation(); onReveal(); }} data-testid="dm-reveal">
          <Icon name="eyeoff" size={18} />
          <span>Tap to view video</span>
        </button>
      </>
    );
  }

  if (playing) {
    return (
      <video
        className="dm-vid-player"
        src={url}
        poster={showPosterImg ? poster : undefined}
        controls
        playsInline
        autoPlay
        data-testid="dm-video-player"
      />
    );
  }

  return (
    <button
      type="button"
      className="dm-vid-card"
      onClick={(e) => { e.stopPropagation(); setPlaying(true); }}
      aria-label={durLabel ? `Play video (${durLabel})` : 'Play video'}
      data-testid="dm-video-thumb"
    >
      {showPosterImg ? (
        <img
          className="dm-vid-thumb"
          src={poster}
          alt="Video thumbnail"
          draggable={false}
          loading="lazy"
          onError={() => setPosterFailed(true)}
        />
      ) : (
        <>
          {!liveReady && <div className="dm-vid-fallback" aria-hidden="true" />}
          {url && (
            <video
              className={`dm-vid-live${liveReady ? ' ready' : ''}`}
              src={videoPosterUrlWithFragment(url)}
              preload="metadata"
              muted
              playsInline
              tabIndex={-1}
              aria-hidden="true"
              onLoadedData={() => setLiveReady(true)}
            />
          )}
        </>
      )}
      <span className="dm-vid-scrim" aria-hidden="true" />
      <span className="dm-vid-play" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true">
          <path d="M8.5 5.6c0-.8.88-1.3 1.56-.88l9.8 6.08a1 1 0 0 1 0 1.7l-9.8 6.08a1 1 0 0 1-1.56-.88V5.6z" />
        </svg>
      </span>
      {durLabel && <span className="dm-vid-dur" data-testid="dm-video-dur">{durLabel}</span>}
    </button>
  );
}

function BubbleImpl(p: BubbleProps) {
  const { m } = p;
  const [reveal, setReveal] = useState(false);
  const bind = usePressToReact({ onOpen: (r, id) => p.onMenu(m, r, id), disabled: m.kind === 'system' || !!m.pending });
  if (m.kind === 'system' && isCallEvent(m.system)) return <CallLogCard call={m.system.call} actor={m.system.actor} me={p.meId} group={p.group} conversationId={m.conversationId} at={m.createdAt} />;
  if (m.kind === 'system') return <div className="dm-sys" data-testid="dm-system">{m.system ? systemText(m.system, p.nameOf, p.meId) : ''}</div>;
  const unsent = !!m.deletedAt;
  const blurred = p.blurMedia && !reveal && (m.kind === 'image' || m.kind === 'video');
  const media = !unsent && m.media && (m.kind === 'image' || m.kind === 'video');
  const audio = !unsent && m.kind === 'audio' && !!m.media;
  const onlyMedia = media && !m.body;
  return (
    <div className={`dm-row ${m.mine ? 'mine' : 'theirs'} ${p.first ? 'first' : ''} ${p.last ? 'last' : ''}`} id={`m-${m.id}`} data-testid="dm-msg">
      {/* Messenger style: the other person's picture beside their messages, in 1:1 chats and groups, once per run (last bubble). */}
      {!m.mine && <span className="dm-row-av">{p.last ? <SAvatar p={m.sender} size={28} /> : null}</span>}
      <div className="dm-col">
        {!m.mine && p.group && p.first && <div className="dm-sender">{m.sender.displayName}<Verified p={m.sender} />{m.sender.sample && <SampleTag />}</div>}
        {m.forwarded && !unsent && <div className="dm-fwd"><Icon name="forward" size={12} /> Forwarded</div>}
        {m.reply && !unsent && (
          <button className={`dm-quote ${m.mine ? 'mine' : ''}`} onClick={() => p.onReplyJump(m.reply!.id)} aria-label={`Reply to ${m.reply.senderName || 'message'}: ${m.reply.preview}`}>
            <span className="dm-quote-who">{m.mine ? (m.reply.mine ? 'You replied to yourself' : `You replied to ${m.reply.senderName}`) : `Replied to ${m.reply.mine ? 'you' : m.reply.senderName}`}</span>
            <span className="dm-quote-t">{m.reply.thumb && !p.blurMedia && <img src={m.reply.thumb} alt="" />}{m.reply.kind === 'audio' && !m.reply.deleted && <Icon name="mic" size={12} className="dm-quote-mic" />}{m.reply.preview}</span>
          </button>
        )}
        <div
          className={`dm-bubble ${unsent ? 'unsent' : ''} ${onlyMedia ? 'media-only' : ''} ${audio ? 'voice' : ''} ${m.kind === 'workout' ? 'workout' : ''} ${m.pending ? `pending ${m.pending}` : ''}`}
          tabIndex={0}
          role="group"
          aria-label={`${m.mine ? 'You' : m.sender.displayName}, ${clockTime(m.createdAt)}${m.editedAt ? ', edited' : ''}. Press and hold for reactions and options.`}
          onDoubleClick={() => !unsent && !m.pending && p.onLove?.(m)}
          {...bind}
        >
          {unsent ? <span className="dm-unsent"><Icon name="ban" size={14} /> {m.mine ? 'You unsent a message' : 'Message unsent'}</span> : (
            <>
              {media && (
                <div className={`dm-media ${m.kind === 'video' ? 'video ' : ''}${blurred ? 'blur' : ''}`} style={{ aspectRatio: m.kind === 'video' ? clampBubbleAspect(m.media!.w, m.media!.h) : `${m.media!.w || 4} / ${m.media!.h || 5}` }}>
                  {m.kind === 'image' ? (
                    <>
                      <img src={m.media!.url} alt="Photo" draggable={false} loading="lazy" onClick={() => !blurred && p.onOpenMedia(m)} />
                      {blurred && <button className="dm-reveal" onClick={(e) => { e.stopPropagation(); setReveal(true); }} data-testid="dm-reveal"><Icon name="eyeoff" size={18} /><span>Tap to view photo</span></button>}
                    </>
                  ) : (
                    <VideoMessageBubble url={m.media!.url} poster={m.media!.poster} duration={m.media!.duration} blurred={blurred} onReveal={() => setReveal(true)} />
                  )}
                </div>
              )}
              {audio && <VoiceMessageBubble id={m.id} url={m.media!.url} duration={m.media!.duration} peaks={m.media!.peaks} mine={m.mine} pending={m.pending} />}
              {m.kind === 'workout' && m.workout && <WorkoutCardView w={m.workout} compactView />}
              {m.body && <div className="dm-text"><LinkText text={m.body} careful={p.careful} /></div>}
            </>
          )}
        </div>
        {m.reactions.total > 0 && <ReactionSummaryBtn summary={m.reactions} onClick={() => p.onReactors(m)} className={`dm-rsum ${m.mine ? 'mine' : ''}`} />}
        {(p.last || m.editedAt || m.pending) && (
          <div className="dm-meta">
            {m.pending === 'failed' ? <span className="dm-failed" role="alert"><Icon name="info" size={12} /> {m.error || 'Not sent'} · <button onClick={() => p.onRetry?.(m)} data-testid="dm-retry">Retry</button> · <button onClick={() => p.onDiscard?.(m)}>Delete</button></span>
              : m.pending === 'sending' ? <span>Sending…</span>
              : <>{p.last && <span>{clockTime(m.createdAt)}</span>}{m.editedAt && !unsent && <span>Edited</span>}</>}
            {p.showStatus && m.status && !m.pending && <span className={`dm-status ${m.status}`} data-testid="dm-status">{m.status === 'seen' && p.group && m.seenBy?.length ? `Seen by ${m.seenBy.map(p.nameOf).map((n) => n.split(' ')[0]).join(', ')}` : STATUS_LABEL[m.status]}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
export const Bubble = memo(BubbleImpl);

// ---------- long-press menu (shown with the reaction bar) ----------
export interface MenuAction { k: string; label: string; icon: string; danger?: boolean; run: () => void }

function clamp(n: number, min: number, max: number) { return Math.max(min, Math.min(n, max)); }

function chatBand() {
  const head = document.querySelector('.dm-chat-h') as HTMLElement | null;
  const compose = document.querySelector('.dm-compose-wrap') as HTMLElement | null;
  const top = head ? head.getBoundingClientRect().bottom + 8 : 10;
  const bottom = compose ? compose.getBoundingClientRect().top - 8 : (typeof window !== 'undefined' ? window.innerHeight - 10 : 844);
  return { top, bottom, left: 10, right: typeof window !== 'undefined' ? window.innerWidth - 10 : 380 };
}

function scrollBubbleForMenu(bubble: HTMLElement, barH: number, menuH: number) {
  const scroller = bubble.closest('.dm-scroll') as HTMLElement | null;
  if (!scroller) return;
  const band = chatBand();
  const needTop = barH + 16;
  const needBot = menuH + 16;
  const br = bubble.getBoundingClientRect();
  let delta = 0;
  if (br.height > band.bottom - band.top - needTop - needBot) {
    delta = br.top - band.top - 12;
  } else {
    if (br.top < band.top + needTop) delta = br.top - (band.top + needTop);
    else if (br.bottom > band.bottom - needBot) delta = br.bottom - (band.bottom - needBot);
  }
  if (Math.abs(delta) > 1) scroller.scrollTop += delta;
}

/** Place the reaction bar just above the bubble and the action menu just below it, aligned
 *  to the bubble’s side, never overlapping each other, the bubble (when it fits), or the
 *  composer/header. Tall media gets a compact layout near the visible top and bottom. */
function placeMsgOverlay(opts: { bubble: DOMRect; mine: boolean; barW: number; barH: number; menuW: number; menuH: number; band: { top: number; bottom: number; left: number; right: number } }) {
  const gap = 8;
  const { bubble, mine, band } = opts;
  const barW = opts.barW || 336, barH = opts.barH || 56;
  const menuW = opts.menuW || 240, menuH = opts.menuH || 180;
  const align = (w: number) => mine
    ? clamp(bubble.right - w, band.left, Math.max(band.left, band.right - w))
    : clamp(bubble.left, band.left, Math.max(band.left, band.right - w));
  const room = band.bottom - band.top;
  const tall = bubble.height > room * 0.42 || bubble.height + barH + menuH + gap * 2 > room;
  let barTop: number, menuTop: number;
  const unstack = () => {
    if (menuTop >= barTop + barH + gap) return;
    menuTop = barTop + barH + gap;
    if (menuTop + menuH > band.bottom) {
      menuTop = band.bottom - menuH;
      barTop = Math.max(band.top, menuTop - gap - barH);
    }
  };
  if (!tall) {
    barTop = bubble.top - gap - barH;
    menuTop = bubble.bottom + gap;
    barTop = clamp(barTop, band.top, Math.max(band.top, band.bottom - barH));
    menuTop = clamp(menuTop, band.top, Math.max(band.top, band.bottom - menuH));
    unstack();
  } else {
    barTop = bubble.top - gap - barH >= band.top ? bubble.top - gap - barH : band.top + 6;
    menuTop = bubble.bottom + gap + menuH <= band.bottom ? bubble.bottom + gap : band.bottom - menuH - 6;
    unstack();
  }
  return {
    bar: { left: align(barW), top: clamp(barTop, band.top, Math.max(band.top, band.bottom - barH)) },
    menu: { left: align(menuW), top: clamp(menuTop, band.top, Math.max(band.top, band.bottom - menuH)) },
    hole: { left: bubble.left - 4, top: bubble.top - 4, width: bubble.width + 8, height: bubble.height + 8 },
  };
}

export function MsgMenu({
  messageId, mine, anchor, actions, current, pointerId, onClose, onPick,
}: {
  messageId: string;
  mine: boolean;
  anchor: DOMRect;
  actions: MenuAction[];
  current: ReactionType | null;
  pointerId: number | null;
  onClose: () => void;
  onPick: (t: ReactionType) => void;
}) {
  const estimateH = () => {
    const safeN = actions.filter((a) => !a.danger).length;
    const dangerN = actions.filter((a) => a.danger).length;
    return safeN * 44 + (safeN && dangerN ? 8 : 0) + dangerN * 44;
  };
  const [pos, setPos] = useState(() => placeMsgOverlay({
    bubble: anchor, mine, barW: 336, barH: 56, menuW: 244, menuH: estimateH(),
    band: { top: 10, bottom: typeof window !== 'undefined' ? window.innerHeight - 10 : 844, left: 10, right: typeof window !== 'undefined' ? window.innerWidth - 10 : 380 },
  }));

  useLayoutEffect(() => {
    const bubbleEl = () => document.getElementById(`m-${messageId}`)?.querySelector('.dm-bubble') as HTMLElement | null;
    const place = () => {
      const el = bubbleEl();
      const b = el?.getBoundingClientRect();
      const bar = document.querySelector('[data-testid="reaction-bar"]') as HTMLElement | null;
      const menu = document.querySelector('[data-testid="dm-menu"]') as HTMLElement | null;
      if (!b || !bar || !menu) return;
      setPos(placeMsgOverlay({
        bubble: b, mine, barW: bar.offsetWidth, barH: bar.offsetHeight, menuW: menu.offsetWidth, menuH: menu.offsetHeight,
        band: chatBand(),
      }));
    };
    const el = bubbleEl();
    const scroller = el?.closest('.dm-scroll') as HTMLElement | null;
    const prevPad = scroller?.style.paddingBottom ?? '';
    if (scroller) scroller.style.paddingBottom = `${Math.max(estimateH() + 80, 200)}px`;
    if (el) {
      const menu = document.querySelector('[data-testid="dm-menu"]') as HTMLElement | null;
      scrollBubbleForMenu(el, 56, menu?.offsetHeight || estimateH());
    }
    const id = requestAnimationFrame(() => requestAnimationFrame(place));
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      if (scroller) scroller.style.paddingBottom = prevPad;
    };
  }, [messageId, mine, actions.length]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const safe = actions.filter((a) => !a.danger);
  const danger = actions.filter((a) => a.danger);
  const item = (a: MenuAction) => (
    <button key={a.k} type="button" role="menuitem" className={a.danger ? 'danger' : ''} onClick={() => { a.run(); onClose(); }} data-testid={`dm-act-${a.k}`}>
      <span>{a.label}</span><Icon name={a.icon} size={18} />
    </button>
  );
  const hole = pos.hole;
  // The finger/mouse is still down when a press-and-hold opens this overlay, and lifting it sends a click to
  // whatever is under the point now (this backdrop). Ignore backdrop clicks until a NEW press starts.
  const freshPress = useRef(pointerId == null);
  useEffect(() => {
    if (pointerId == null) return;
    const onDown = () => { freshPress.current = true; };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [pointerId]);

  return createPortal(
    <div className="dm-menu-layer" data-testid="dm-menu-layer">
      <div className="dm-menu-backdrop" role="button" tabIndex={-1} aria-label="Close message options" onClick={() => { if (!freshPress.current) return; onClose(); }}>
        <span style={{ top: 0, left: 0, right: 0, height: Math.max(0, hole.top) }} />
        <span style={{ top: hole.top, left: 0, width: Math.max(0, hole.left), height: Math.max(0, hole.height) }} />
        <span style={{ top: hole.top, left: hole.left + hole.width, right: 0, height: Math.max(0, hole.height) }} />
        <span style={{ top: hole.top + hole.height, left: 0, right: 0, bottom: 0 }} />
      </div>
      <div className="dm-menu-hole" style={{ top: hole.top, left: hole.left, width: hole.width, height: hole.height }} />
      <ReactionBar open inline managed position={pos.bar} anchor={anchor} current={current} pointerId={pointerId} onClose={onClose} onPick={onPick} />
      <div className={`dm-menu ${mine ? 'mine' : 'theirs'}`} style={{ top: pos.menu.top, left: pos.menu.left }} role="menu" aria-label="Message options" data-testid="dm-menu" onPointerDown={(e) => e.stopPropagation()}>
        {safe.length > 0 && <div className="dm-menu-group">{safe.map(item)}</div>}
        {safe.length > 0 && danger.length > 0 && <div className="dm-menu-sep" role="separator" />}
        {danger.length > 0 && <div className="dm-menu-group danger">{danger.map(item)}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---------- report ----------
export function DmReportSheet({ target, onClose, onBlocked }: { target: { type: 'message' | 'conversation' | 'call'; id: string; conversationId: string; who?: PublicProfile; groupTitle?: string; preview?: string; messages?: ReportMsg[] }; onClose: () => void; onBlocked?: () => void }) {
  const { backend, refresh } = useMessages();
  const what = target.type === 'message' ? 'message' : target.type === 'call' ? 'call' : target.groupTitle ? 'group chat' : 'conversation';
  return (
    <SafetyReportSheet
      targetType={target.type} targetId={target.id} what={what} handle={target.who?.username} whoId={target.who?.id} preview={target.preview} messages={target.messages}
      submit={async (r) => {
        if (!backend) throw new Error('Not connected');
        await backend.report({ targetType: target.type, targetId: target.id, conversationId: target.conversationId, reason: r.reason, details: r.details, messageIds: r.messageIds });
        await refresh();
      }}
      block={target.who ? async () => { await backend!.block(target.who!.id); await refresh(); } : undefined}
      onClose={onClose} onBlocked={onBlocked}
      testids={{ sheet: 'dm-report-sheet', send: 'dm-send-report', reason: (v) => `dm-reason-${v}` }}
    />
  );
}

// ---------- forward ----------
export function ForwardSheet({ m, onClose }: { m: MessageView; onClose: () => void }) {
  const { backend, inbox, refresh } = useMessages();
  const toast = useToast();
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const list = inbox.filter((c) => c.folder === 'chats' && !c.request && !c.blocked).slice(0, 30);
  const go = async () => {
    if (!backend || !sel.length) return;
    setBusy(true);
    try { await backend.forward(m.id, sel); await refresh(); toast(sel.length === 1 ? 'Forwarded' : `Forwarded to ${sel.length} chats`); onClose(); }
    catch (e) { toast(friendlyDmError(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title="Forward to">
      <div className="dm-pick" data-testid="dm-forward-sheet">
        {!list.length && <Empty icon="chat" title="No chats yet">Start a conversation first.</Empty>}
        {list.map((c) => {
          const on = sel.includes(c.id);
          return <button key={c.id} className={`dm-pick-row ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setSel((s) => (on ? s.filter((x) => x !== c.id) : [...s, c.id]))}>
            <ConvAvatar c={c} size={40} /><span className="dm-pick-n"><b>{c.title}</b>{isSampleConv(c) && <SampleTag />}</span><span className={`dm-check ${on ? 'on' : ''}`}>{on && <Icon name="check" size={14} />}</span>
          </button>;
        })}
        <button className="btn y block" disabled={!sel.length || busy} onClick={go} style={{ marginTop: 12 }} data-testid="dm-forward-send">{busy ? 'Sending…' : sel.length ? `Send to ${sel.length}` : 'Choose chats'}</button>
      </div>
    </Sheet>
  );
}

// ---------- share a workout ----------
export function WorkoutSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (w: WorkoutCard) => void }) {
  const { data, profile } = useStore();
  const score = open ? hybridScore(data, profile).score : null;
  const list = data.workouts.filter((w) => !w.deleted && w.type !== 'rest').sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 25);
  return (
    <Sheet open={open} onClose={onClose} title="Share a workout">
      {!list.length ? <Empty icon="bolt" title="No workouts yet">Log or record a workout first. <Link className="link" to="/train/log">Log a workout →</Link></Empty> : (
        <div className="s-wpick">{list.map((w) => (
          <button key={w.id} onClick={() => onPick(workoutCard(w, activityLabel(w), score))} data-testid="dm-pick-workout">
            <span className="pill">{activityLabel(w)}</span><span className="s-wpick-t"><b>{w.title}</b><span className="muted small">{new Date(w.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · {fmtTime(w.durationSec)}{w.distanceM ? ` · ${(w.distanceM / 1000).toFixed(1)} km` : ''}</span></span><Icon name="plus" size={18} />
          </button>
        ))}</div>
      )}
    </Sheet>
  );
}

// ---------- in-app notification banner (push can be added later as another sink) ----------
export function DmBanner() {
  const { notice, dismissNotice } = useMessages();
  const nav = useNavigate();
  if (!notice) return null;
  return (
    <div className="dm-banner" role="status" aria-live="polite" data-testid="dm-banner">
      <button className="dm-banner-b" onClick={() => { dismissNotice(); nav(notice.url); }}>
        <span className="dm-banner-ic"><Icon name="chat" size={18} /></span>
        <span className="dm-banner-t"><b>{notice.title}</b><span>{notice.body}</span></span>
      </button>
      <button className="icon-btn sm" aria-label="Dismiss" onClick={dismissNotice}><Icon name="x" size={16} /></button>
    </div>
  );
}

/** Header link to the inbox with the unread badge. */
export function MessagesLink({ className = 'top-social top-dm', size = 20, children, testid = 'top-messages' }: { className?: string; size?: number; children?: ReactNode; testid?: string }) {
  const { badge } = useMessages();
  return (
    <Link to="/messages" className={className} aria-label={`Messages${badge ? `, ${badge} unread` : ''}`} data-testid={testid}>
      <Icon name="chat" size={size} />{children}{badge > 0 && <span className="s-badge" data-testid={testid === 'top-messages' ? 'dm-badge' : `${testid}-badge`}>{badge > 9 ? '9+' : badge}</span>}
    </Link>
  );
}
export const timeLabel = (t: number) => (t ? listTime(t) : '');
