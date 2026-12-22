// HYBRD Social Go Live UI: Pre-Live setup sheet, Broadcaster Studio & Live Viewer full-screen overlays.
// Talks only to LiveBackend + LiveTransport so swapping P2P WebRTC for an SFU later needs zero UI changes.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sheet } from './ui';
import { Icon } from './Icon';
import { SAvatar, ReportSheet } from './Social';
import { Verified } from './VerifiedBadge';
import { useSocial } from '../lib/socialStore';
import { useToast } from '../lib/toast';
import { askConfirm } from '../lib/confirm';
import {
  formatLiveDuration,
  LIVE_COMMENT_MAX,
  LIVE_HEARTBEAT_MS,
  LIVE_REACTIONS,
  LIVE_TITLE_MAX,
  liveConnectionMessage,
  MAX_LIVE_VIEWERS,
  type LiveComment,
  type LiveConnectionState,
  type LiveReaction,
  type LiveReactionEmoji,
  type LiveStream,
  type LiveViewerInfo,
  type LiveVisibility,
} from '../lib/live';
import type { LiveTransport } from '../lib/liveTransport';

interface FloatItem { id: string; emoji: LiveReactionEmoji; left: number }

const DEMO_VIDEO_URL = `${import.meta.env.BASE_URL}media/bg-train.mp4`;

function stopTracks(stream: MediaStream | null) {
  if (!stream) return;
  for (const t of stream.getTracks()) {
    try { t.stop(); } catch { /* ignore */ }
  }
}

function hasLiveVideoTrack(stream: MediaStream | null): boolean {
  return !!stream && stream.getVideoTracks().some((t) => t.readyState === 'live');
}

function attachVideo(v: HTMLVideoElement | null, stream: MediaStream | null, muted: boolean): Promise<void> {
  if (!v || !stream) return Promise.resolve();
  v.setAttribute('playsinline', '');
  v.setAttribute('webkit-playsinline', '');
  v.playsInline = true;
  if (muted) {
    v.muted = true;
    v.setAttribute('muted', '');
  } else {
    v.muted = false;
    v.removeAttribute('muted');
  }
  if (v.srcObject !== stream) v.srcObject = stream;
  return v.play();
}

async function openCamera(facing: 'user' | 'environment'): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser does not support camera access for Go Live.');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch {
    // Fallback without strict facingMode
    return await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
  }
}

// ========================================================================= Pre-Live Setup Sheet
export function PreLiveSheet({
  open,
  onClose,
  onGoLive,
}: {
  open: boolean;
  onClose: () => void;
  onGoLive: (opts: { title: string; visibility: LiveVisibility; localStream: MediaStream | null; facing: 'user' | 'environment'; muted: boolean }) => void;
}) {
  const { mode, me } = useSocial();
  const [title, setTitle] = useState('');
  const [visibility, setVisibility] = useState<LiveVisibility>('friends');
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [muted, setMuted] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const handedOffRef = useRef(false);

  const startPreview = useCallback(async (dir: 'user' | 'environment') => {
    setCamError(null);
    setStream((prev) => { stopTracks(prev); return null; });
    try {
      const s = await openCamera(dir);
      setStream(s);
    } catch (e) {
      const msg = (e as Error)?.message || '';
      if (/NotAllowedError|Permission|denied/i.test(msg)) {
        setCamError('Camera or microphone permission was blocked. Allow camera & mic in your browser settings, then tap Retry.');
      } else {
        setCamError('No camera detected on this device. Connect a camera or try on your phone.');
      }
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    handedOffRef.current = false;
    void startPreview(facing);
    return () => {
      if (!handedOffRef.current) {
        setStream((prev) => { stopTracks(prev); return null; });
      }
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (videoRef.current && stream) {
      void attachVideo(videoRef.current, stream, true).catch(() => undefined);
    }
  }, [stream]);

  useEffect(() => {
    if (!stream) return;
    for (const t of stream.getAudioTracks()) t.enabled = !muted;
  }, [stream, muted]);

  const flip = async () => {
    const next = facing === 'user' ? 'environment' : 'user';
    setFacing(next);
    await startPreview(next);
  };

  const handleStart = async () => {
    if (busy) return;
    if (!stream && mode !== 'demo') {
      setCamError('Camera & mic access is required to Go Live.');
      return;
    }
    setBusy(true);
    handedOffRef.current = true;
    // Detach preview <video> before handoff so iOS Safari does not freeze the stream on unmount
    if (videoRef.current) videoRef.current.srcObject = null;
    onGoLive({ title: title.trim(), visibility, localStream: stream, facing, muted });
    setBusy(false);
  };

  if (!open) return null;
  const canDemoStart = mode === 'demo';

  return createPortal(
    <Sheet open={open} onClose={onClose} title="Go Live">
      <div className="lv-setup" data-testid="prelive-sheet">
        <div className="lv-preview-box">
          {stream ? (
            <video
              ref={videoRef}
              className={`lv-preview-video ${facing === 'user' ? 'mirrored' : ''}`}
              playsInline
              muted
              autoPlay
            />
          ) : canDemoStart ? (
            <>
              <video className="lv-preview-video" src={DEMO_VIDEO_URL} playsInline muted autoPlay loop />
              <span className="lv-preview-tag">DEMO STUDIO PREVIEW</span>
            </>
          ) : (
            <div className="lv-preview-fallback">
              <div>
                <Icon name="videooff" size={30} />
                <p>{camError || 'Starting camera preview…'}</p>
                {camError && (
                  <button className="btn sm y" style={{ marginTop: 10 }} onClick={() => void startPreview(facing)}>
                    Retry camera
                  </button>
                )}
              </div>
            </div>
          )}
          <div className="lv-preview-tools">
            <button type="button" className="lv-cam-btn" aria-label="Flip camera" onClick={flip}>
              <Icon name="flipcam" size={18} />
            </button>
            <button
              type="button"
              className={`lv-cam-btn ${muted ? 'off' : ''}`}
              aria-label={muted ? 'Unmute mic' : 'Mute mic'}
              onClick={() => setMuted((m) => !m)}
            >
              <Icon name={muted ? 'micoff' : 'mic'} size={18} />
            </button>
          </div>
        </div>

        <div>
          <label className="lbl" htmlFor="lv-title-input">Workout title (optional)</label>
          <input
            id="lv-title-input"
            className="input"
            placeholder="e.g. Morning HYROX sleds"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={LIVE_TITLE_MAX}
            data-testid="live-title-input"
          />
        </div>

        <div>
          <span className="lbl">Who can watch</span>
          <div className="lv-aud-row">
            <button
              type="button"
              className={`lv-aud-btn ${visibility === 'friends' ? 'on' : ''}`}
              onClick={() => setVisibility('friends')}
              data-testid="live-aud-friends"
            >
              <Icon name="users" size={16} />
              Friends
            </button>
            <button
              type="button"
              className={`lv-aud-btn ${visibility === 'public' ? 'on' : ''}`}
              onClick={() => setVisibility('public')}
              disabled={me?.privacy === 'friends'}
              data-testid="live-aud-public"
            >
              <Icon name="globe" size={16} />
              Everyone
            </button>
          </div>
        </div>

        <div className="lv-note">
          <Icon name="info" size={16} />
          <span>Up to {MAX_LIVE_VIEWERS} viewers at a time · Free peer-to-peer live video</span>
        </div>

        <button
          type="button"
          className="btn y lg full"
          disabled={busy || (!stream && !canDemoStart)}
          onClick={handleStart}
          data-testid="go-live-submit"
        >
          <Icon name="video" size={18} />
          {busy ? 'Starting…' : 'Go Live'}
        </button>
      </div>
    </Sheet>,
    document.body,
  );
}

// ========================================================================= Live Broadcaster Studio
export function LiveBroadcasterModal({
  stream,
  initialMedia,
  initialFacing,
  initialMuted,
  onEnded,
}: {
  stream: LiveStream;
  initialMedia: MediaStream | null;
  initialFacing: 'user' | 'environment';
  initialMuted: boolean;
  onEnded: () => void;
}) {
  const { liveBackend, me } = useSocial();
  const toast = useToast();
  const [localMedia, setLocalMedia] = useState<MediaStream | null>(initialMedia);
  const [facing, setFacing] = useState<'user' | 'environment'>(initialFacing);
  const [muted, setMuted] = useState(initialMuted);
  const [connState, setConnState] = useState<LiveConnectionState>('connecting');
  const [viewers, setViewers] = useState<LiveViewerInfo[]>([]);
  const [viewerCount, setViewerCount] = useState(0);
  const [comments, setComments] = useState<LiveComment[]>([]);
  const [floats, setFloats] = useState<FloatItem[]>([]);
  const [draft, setDraft] = useState('');
  const [elapsed, setElapsed] = useState(() => formatLiveDuration(stream.startedAt));
  const [viewersOpen, setViewersOpen] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const chatRef = useRef<HTMLDivElement | null>(null);
  const transportRef = useRef<LiveTransport | null>(null);
  const viewerCountRef = useRef(0);
  const mediaRef = useRef<MediaStream | null>(initialMedia);
  mediaRef.current = localMedia;
  const meRef = useRef(me);
  meRef.current = me;
  const meId = me?.id || '';

  const pushFloat = useCallback((r: LiveReaction) => {
    const item: FloatItem = { id: r.id, emoji: r.emoji, left: 10 + Math.floor(Math.random() * 54) };
    setFloats((f) => [...f.slice(-14), item]);
    window.setTimeout(() => setFloats((f) => f.filter((x) => x.id !== item.id)), 2300);
  }, []);

  // Attach local camera video (with iOS Safari playsinline/muted guard & auto-reopen if track ended)
  useEffect(() => {
    if (stream.demo) return;
    if (hasLiveVideoTrack(localMedia)) {
      void attachVideo(videoRef.current, localMedia, true).catch(() => undefined);
      return;
    }
    let alive = true;
    void openCamera(facing)
      .then((fresh) => {
        if (!alive) { stopTracks(fresh); return; }
        for (const t of fresh.getAudioTracks()) t.enabled = !muted;
        setLocalMedia(fresh);
        void transportRef.current?.flipCamera(fresh);
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [localMedia, stream.demo]); // eslint-disable-line react-hooks/exhaustive-deps

  // Elapsed timer
  useEffect(() => {
    const t = window.setInterval(() => setElapsed(formatLiveDuration(stream.startedAt)), 1000);
    return () => window.clearInterval(t);
  }, [stream.startedAt]);

  // Auto-scroll chat
  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [comments.length]);

  // Start transport + heartbeat + guaranteed cleanup on unmount / pagehide
  useEffect(() => {
    const currentMe = meRef.current;
    if (!liveBackend || !currentMe) return;
    let active = true;
    const transport = liveBackend.createTransport({
      onConnectionState: (st) => { if (active) setConnState(st); },
      onRemoteStream: () => undefined,
      onViewerCount: (count, list) => {
        if (!active) return;
        viewerCountRef.current = count;
        setViewerCount(count);
        setViewers(list);
      },
      onComment: (c) => { if (active) setComments((prev) => [...prev.slice(-80), c]); },
      onReaction: (r) => { if (active) pushFloat(r); },
      onKicked: () => undefined,
      onStreamEnded: () => undefined,
    });
    transportRef.current = transport;

    const mediaForTransport = mediaRef.current || (typeof MediaStream !== 'undefined' ? new MediaStream() : (null as unknown as MediaStream));
    void transport
      .startBroadcast({ streamId: stream.id, localStream: mediaForTransport, maxViewers: stream.maxViewers, me: currentMe })
      .catch(() => {
        if (active) toast('Could not connect to the live channel. Tap Retry to try again.');
      });

    const hb = window.setInterval(() => {
      void liveBackend.heartbeatStream(stream.id, viewerCountRef.current).catch(() => undefined);
    }, LIVE_HEARTBEAT_MS);

    const onUnload = () => {
      void liveBackend.endStream(stream.id);
      void transport.leaveStream();
      stopTracks(mediaRef.current);
    };
    window.addEventListener('pagehide', onUnload);
    window.addEventListener('beforeunload', onUnload);

    return () => {
      active = false;
      window.clearInterval(hb);
      window.removeEventListener('pagehide', onUnload);
      window.removeEventListener('beforeunload', onUnload);
      void transport.leaveStream();
    };
  }, [liveBackend, meId, stream.id, stream.maxViewers, retryNonce, pushFloat, toast]);

  // Guaranteed DB end + camera track cleanup only when broadcaster modal actually unmounts
  useEffect(() => {
    return () => {
      void liveBackend?.endStream(stream.id).catch(() => undefined);
      stopTracks(mediaRef.current);
    };
  }, [liveBackend, stream.id]);

  const handleFlip = async () => {
    const next = facing === 'user' ? 'environment' : 'user';
    setFacing(next);
    if (!localMedia) return;
    try {
      const nextStream = await openCamera(next);
      for (const t of nextStream.getAudioTracks()) t.enabled = !muted;
      stopTracks(localMedia);
      setLocalMedia(nextStream);
      await transportRef.current?.flipCamera(nextStream);
    } catch {
      toast('Could not switch camera.');
    }
  };

  const handleMute = () => {
    const next = !muted;
    setMuted(next);
    transportRef.current?.toggleMute(next);
    if (localMedia) {
      for (const t of localMedia.getAudioTracks()) t.enabled = !next;
    }
  };

  const handleEnd = async () => {
    const ok = await askConfirm({
      title: 'End live video?',
      body: 'Your live workout will stop for all current viewers.',
      confirmLabel: 'End Live',
      tone: 'danger',
    });
    if (!ok) return;
    await transportRef.current?.leaveStream();
    await liveBackend?.endStream(stream.id).catch(() => undefined);
    stopTracks(mediaRef.current);
    onEnded();
  };

  const sendMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    try {
      await transportRef.current?.sendComment(draft);
      setDraft('');
    } catch (err) {
      toast((err as Error)?.message || 'Could not send comment.');
    }
  };

  return createPortal(
    <div className="lv-overlay" role="dialog" aria-label="Live broadcaster studio" data-testid="live-broadcaster">
      <div className="lv-stage">
        {localMedia ? (
          <video ref={videoRef} className={`lv-video ${facing === 'user' ? 'mirrored' : ''}`} playsInline muted autoPlay />
        ) : (
          <video className="lv-video" src={DEMO_VIDEO_URL} playsInline muted autoPlay loop />
        )}
        <div className="lv-scrim-top" />
        <div className="lv-scrim-bottom" />
      </div>

      <div className="lv-top">
        <div className="lv-host-bar">
          <span className="lv-pill-live"><i />LIVE</span>
          <span className="lv-timer" data-testid="live-timer">{elapsed}</span>
          <button type="button" className="lv-viewer-pill" onClick={() => setViewersOpen(true)} data-testid="live-viewer-count">
            <Icon name="eye" size={14} />
            {viewerCount}/{stream.maxViewers}
          </button>
        </div>
        <div className="lv-top-right">
          <button type="button" className="lv-icon-btn" aria-label="Flip camera" onClick={handleFlip}>
            <Icon name="flipcam" size={18} />
          </button>
          <button type="button" className={`lv-icon-btn ${muted ? 'off' : ''}`} aria-label={muted ? 'Unmute mic' : 'Mute mic'} onClick={handleMute}>
            <Icon name={muted ? 'micoff' : 'mic'} size={18} />
          </button>
          <button type="button" className="lv-end-btn" onClick={handleEnd} data-testid="live-end-btn">End</button>
        </div>
      </div>

      <div className="lv-center-stack">
        {connState !== 'live' && liveConnectionMessage(connState, stream.maxViewers) && (
          <div className="lv-status-banner">
            {liveConnectionMessage(connState, stream.maxViewers)}
            {(connState === 'error' || connState === 'network_blocked') && (
              <div style={{ marginTop: 10 }}>
                <button type="button" className="btn sm y" onClick={() => setRetryNonce((n) => n + 1)}>
                  Retry connection
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="lv-float-layer" aria-hidden="true">
        {floats.map((f) => (
          <span key={f.id} className="lv-float-emoji" style={{ left: `${f.left}px` }}>{f.emoji}</span>
        ))}
      </div>

      <div className="lv-bottom">
        <div className="lv-chat" ref={chatRef} data-testid="live-chat">
          {stream.title && <div className="lv-msg sys">Live: {stream.title}</div>}
          {comments.map((c) => (
            <div key={c.id} className="lv-msg">
              <div>
                <span className="lv-msg-u">{c.displayName}</span>
                <span>{c.text}</span>
              </div>
            </div>
          ))}
        </div>
        <form className="lv-input-row" onSubmit={sendMsg}>
          <input
            className="lv-input"
            placeholder="Say something to viewers…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={LIVE_COMMENT_MAX}
          />
          <button type="submit" className="lv-send-btn" aria-label="Send comment">
            <Icon name="send" size={16} />
          </button>
        </form>
      </div>

      <Sheet open={viewersOpen} onClose={() => setViewersOpen(false)} title={`Viewers (${viewerCount}/${stream.maxViewers})`}>
        {viewers.length === 0 ? (
          <p className="muted">No viewers yet. Friends who open Social will see your LIVE ring at the top.</p>
        ) : (
          <div className="lv-viewers-list">
            {viewers.map((v) => (
              <div key={v.userId} className="lv-viewer-row">
                <div>
                  <b>{v.displayName}</b>
                  <div className="muted small">@{v.username}{v.muted ? ' · chat muted' : ''}</div>
                </div>
                <div className="lv-viewer-acts">
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => void transportRef.current?.muteViewerChat(v.userId, !v.muted)}
                  >
                    {v.muted ? 'Unmute chat' : 'Mute chat'}
                  </button>
                  <button
                    type="button"
                    className="btn sm danger"
                    onClick={() => void transportRef.current?.kickViewer(v.userId)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Sheet>
    </div>,
    document.body,
  );
}

// ========================================================================= Live Viewer Overlay
export function LiveViewerModal({
  stream,
  onClose,
}: {
  stream: LiveStream;
  onClose: () => void;
}) {
  const { liveBackend, me } = useSocial();
  const toast = useToast();
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [connState, setConnState] = useState<LiveConnectionState>('connecting');
  const [viewerCount, setViewerCount] = useState(stream.viewerCount);
  const [comments, setComments] = useState<LiveComment[]>([]);
  const [floats, setFloats] = useState<FloatItem[]>([]);
  const [draft, setDraft] = useState('');
  const [needsUnmute, setNeedsUnmute] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const chatRef = useRef<HTMLDivElement | null>(null);
  const transportRef = useRef<LiveTransport | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const meRef = useRef(me);
  meRef.current = me;
  const meId = me?.id || '';

  const pushFloat = useCallback((r: LiveReaction) => {
    const item: FloatItem = { id: r.id, emoji: r.emoji, left: 10 + Math.floor(Math.random() * 54) };
    setFloats((f) => [...f.slice(-14), item]);
    window.setTimeout(() => setFloats((f) => f.filter((x) => x.id !== item.id)), 2300);
  }, []);

  // Attach remote MediaStream with iOS Safari / Android Chrome autoplay-unmute fallback
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !remoteStream) return;
    void attachVideo(v, remoteStream, false).catch(() => {
      // Mobile browsers often block autoplay with audio — fall back to muted + Tap to unmute pill
      setNeedsUnmute(true);
      void attachVideo(v, remoteStream, true).catch(() => undefined);
    });
  }, [remoteStream]);

  // Auto-scroll chat
  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [comments.length]);

  useEffect(() => {
    const currentMe = meRef.current;
    if (!liveBackend || !currentMe) return;
    let active = true;
    const transport = liveBackend.createTransport({
      onConnectionState: (st) => { if (active) setConnState(st); },
      onRemoteStream: (rs) => { if (active) setRemoteStream(rs); },
      onViewerCount: (count) => { if (active) setViewerCount(count); },
      onComment: (c) => { if (active) setComments((prev) => [...prev.slice(-80), c]); },
      onReaction: (r) => { if (active) pushFloat(r); },
      onKicked: (reason) => {
        if (!active) return;
        toast(reason || 'You were removed from this live.');
        onCloseRef.current();
      },
      onStreamEnded: () => { if (active) setConnState('ended'); },
    });
    transportRef.current = transport;
    void transport.joinStream({ streamId: stream.id, hostId: stream.hostId, me: currentMe });

    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current(); };
    window.addEventListener('keydown', onKey);

    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
      void transport.leaveStream();
    };
  }, [liveBackend, meId, stream.id, stream.hostId, retryNonce, pushFloat, toast]);

  const handleUnmute = () => {
    const v = videoRef.current;
    if (v) {
      v.muted = false;
      void v.play().catch(() => undefined);
    }
    setNeedsUnmute(false);
  };

  const sendMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    try {
      await transportRef.current?.sendComment(draft);
      setDraft('');
    } catch (err) {
      toast((err as Error)?.message || 'Could not send comment.');
    }
  };

  const statusMsg = liveConnectionMessage(connState, stream.maxViewers);

  return createPortal(
    <div className="lv-overlay" role="dialog" aria-label={`${stream.host.displayName} live video`} data-testid="live-viewer">
      <div className="lv-stage">
        {stream.demo ? (
          <video ref={videoRef} className="lv-video" src={DEMO_VIDEO_URL} playsInline autoPlay loop muted />
        ) : (
          <video ref={videoRef} className="lv-video" playsInline autoPlay />
        )}
        <div className="lv-scrim-top" />
        <div className="lv-scrim-bottom" />
      </div>

      <div className="lv-top">
        <div className="lv-host-chip">
          <SAvatar p={stream.host} size={34} />
          <div className="lv-host-meta">
            <div className="lv-host-name">
              <span>{stream.host.displayName}</span>
              {stream.host.verified && <Verified size={13} />}
            </div>
            {stream.title && <div className="lv-host-title">{stream.title}</div>}
          </div>
        </div>
        <div className="lv-top-right">
          <span className="lv-pill-live"><i />LIVE</span>
          <span className="lv-viewer-pill" data-testid="live-viewer-count">
            <Icon name="eye" size={14} />
            {viewerCount}
          </span>
          <button
            type="button"
            className="lv-icon-btn"
            aria-label="Report live stream"
            onClick={() => setReportOpen(true)}
            data-testid="live-report-btn"
          >
            <Icon name="flag" size={16} />
          </button>
          <button
            type="button"
            className="lv-icon-btn"
            aria-label="Leave live stream"
            onClick={onClose}
            data-testid="live-leave-btn"
          >
            <Icon name="x" size={18} />
          </button>
        </div>
      </div>

      <div className="lv-center-stack">
        {needsUnmute && (
          <button type="button" className="lv-unmute-pill" onClick={handleUnmute} data-testid="live-unmute-btn">
            <Icon name="volume" size={16} />
            Tap to unmute
          </button>
        )}
        {statusMsg && connState !== 'live' && (
          <div className="lv-status-banner" data-testid="live-status-banner">
            {statusMsg}
            {(connState === 'error' || connState === 'network_blocked') && (
              <div style={{ marginTop: 10 }}>
                <button type="button" className="btn sm y" onClick={() => setRetryNonce((n) => n + 1)}>
                  Retry connection
                </button>
              </div>
            )}
            {connState === 'ended' && (
              <div style={{ marginTop: 10 }}>
                <button type="button" className="btn sm y" onClick={onClose}>Back to Social</button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="lv-float-layer" aria-hidden="true">
        {floats.map((f) => (
          <span key={f.id} className="lv-float-emoji" style={{ left: `${f.left}px` }}>{f.emoji}</span>
        ))}
      </div>

      <div className="lv-bottom">
        <div className="lv-chat" ref={chatRef} data-testid="live-chat">
          {comments.map((c) => (
            <div key={c.id} className="lv-msg">
              <div>
                <span className="lv-msg-u">{c.displayName}</span>
                <span>{c.text}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="lv-react-bar">
          <div className="lv-react-btns">
            {LIVE_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="lv-react-btn"
                aria-label={`Send ${emoji} reaction`}
                onClick={() => void transportRef.current?.sendReaction(emoji)}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>

        <form className="lv-input-row" onSubmit={sendMsg}>
          <input
            className="lv-input"
            placeholder="Comment on this live…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={LIVE_COMMENT_MAX}
            data-testid="live-comment-input"
          />
          <button type="submit" className="lv-send-btn" aria-label="Send comment" data-testid="live-comment-send">
            <Icon name="send" size={16} />
          </button>
        </form>
      </div>

      {reportOpen && (
        <ReportSheet
          target={{ type: 'live_stream', id: stream.id, who: stream.host, preview: stream.title || 'Live video' }}
          onClose={() => setReportOpen(false)}
          onBlocked={onClose}
        />
      )}
    </div>,
    document.body,
  );
}
