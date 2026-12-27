// WebRTC mesh engine for HYBRD calls (1:1 and small groups, up to MAX_CALL_PEOPLE).
// - One RTCPeerConnection per other person ("mesh"). Media goes peer-to-peer, encrypted by WebRTC (DTLS-SRTP).
// - Signaling (offers / answers / ICE) travels over a SignalTransport: Supabase Realtime Broadcast when live,
//   an in-memory bus in the demo and in tools/test-calls-webrtc.mjs.
// - "Perfect negotiation" (isPolite) resolves offer collisions, so both sides can just add tracks and go.
// - Every connection always carries an audio and a video sender. A voice call sends a blank (no-frames) video
//   track, so turning the camera on later (voice → video), flipping cameras or turning it off is a replaceTrack()
//   with no renegotiation. Mic / camera on-off is also announced in a small "state" signal for the UI.
// - ICE restarts on failure; "Reconnecting…" while a link is down; quality from getStats() every 2 s.
// - The FIRST offer always comes from the impolite side; the polite side waits for it and answers (it only offers
//   first after FIRST_OFFER_WAIT_MS as a fallback). Reason (Dec 2026, iPhone ⇄ Android bug): when both sides offered at
//   once, the polite side rolled back its own offer (implicit rollback). In WebKit (iPhone/iPad Safari and the Home
//   Screen app) the remote tracks then stayed `muted` forever although packets arrived, so the iPhone user neither
//   heard nor saw the other person while the Android side worked. tools/test-calls-xbrowser.mjs reproduces it.
// - Later collisions (ICE restarts) still use perfect negotiation, with an explicit rollback.
import { tuneOpus } from './callSdp';
import { isPolite, lossBetween, parseSignal, qualityOf, RECONNECT_GRACE_MS, videoBitrateFor, type MediaFlags, type Quality, type QualitySample, type RTCIceServerLike, type Signal } from './calls';

export interface SignalTransport {
  send(m: Signal): void | Promise<void>;
  on(cb: (m: unknown) => void): () => void;
  close(): void;
}
export type PeerConn = 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'closed';
/** Low-level connection facts for the ?calldebug=1 panel and the console log. */
export interface PeerDiag {
  pc: string; ice: string; signaling: string; polite: boolean; negotiated: boolean; offers: number; rollbacks: number;
  /** selected candidate pair, local/remote: host · srflx · prflx · relay */
  pair: string | null; protocol: string | null;
  tracks: string[]; inAudio: number; inVideo: number; framesDecoded: number; outAudio: number; outVideo: number;
}
export interface PeerView { id: string; stream: MediaStream; conn: PeerConn; mic: boolean; cam: boolean; quality: Quality; sample: QualitySample | null; relayed: boolean; diag?: PeerDiag }
interface Peer {
  id: string; sid: string; pc: RTCPeerConnection; stream: MediaStream; polite: boolean;
  makingOffer: boolean; ignoreOffer: boolean; pendingIce: RTCIceCandidateInit[];
  conn: PeerConn; mic: boolean; cam: boolean; quality: Quality; sample: QualitySample | null; relayed: boolean;
  lastLoss: { lost: number; received: number } | null; downSince: number; restarts: number;
  audio?: RTCRtpSender; video?: RTCRtpSender;
  negotiated: boolean; offers: number; rollbacks: number; firstOfferTimer: number;
  diag: PeerDiag;
}
export interface EngineOpts {
  callId: string;
  me: string;
  transport: SignalTransport;
  iceServers: RTCIceServerLike[];
  /** 'relay' hides your IP address from the other side (needs a TURN server). */
  relayOnly?: boolean;
  local: MediaStream;
  maxPeople: number;
  /** only these user ids may connect (the call's participants) */
  allowed?: () => Set<string> | undefined;
  onUpdate(peers: PeerView[]): void;
  onPeerLeft?(id: string): void;
  log?: (...a: unknown[]) => void;
  statsMs?: number;
  RTC?: typeof RTCPeerConnection;
}
/** How long the polite side waits for the other side's first offer before offering itself. */
export const FIRST_OFFER_WAIT_MS = 4000;
const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** A video track that never paints a frame: lets a voice call keep a video sender without using the camera. */
export function blankVideoTrack(): MediaStreamTrack | null {
  try {
    const c = document.createElement('canvas'); c.width = 16; c.height = 16;
    const s = (c as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream?.(0);
    const t = s?.getVideoTracks()[0] || null;
    if (t) (t as MediaStreamTrack & { __blank?: boolean }).__blank = true;
    return t;
  } catch { return null; }
}
export const isBlank = (t: MediaStreamTrack | null | undefined) => !t || !!(t as MediaStreamTrack & { __blank?: boolean }).__blank;

export class CallEngine {
  readonly sid = rid();
  private o: EngineOpts;
  private peers = new Map<string, Peer>();
  private off: (() => void) | null = null;
  private mic = true;
  private videoTrack: MediaStreamTrack | null;
  private blank: MediaStreamTrack | null = null;
  private timers: number[] = [];
  private closed = false;
  private helloCount = 0;
  /** signaling messages are handled one at a time, in arrival order (see handle) */
  private chain: Promise<void> = Promise.resolve();
  /** ICE candidates that arrived before we knew the sender (before their hello / offer created the peer) */
  private earlyIce = new Map<string, { sid: string; c: RTCIceCandidateInit }[]>();
  constructor(o: EngineOpts) {
    this.o = o;
    const v = o.local.getVideoTracks()[0] || null;
    this.videoTrack = v && !isBlank(v) ? v : null;
  }
  get flags(): MediaFlags { return { mic: this.mic, cam: !!this.videoTrack }; }
  get size() { return this.peers.size; }
  peerViews(): PeerView[] { return [...this.peers.values()].map((p) => ({ id: p.id, stream: p.stream, conn: p.conn, mic: p.mic, cam: p.cam, quality: p.quality, sample: p.sample, relayed: p.relayed, diag: this.diagOf(p) })); }
  private diagOf(p: Peer): PeerDiag {
    const pc = p.pc;
    return { ...p.diag, pc: pc.connectionState, ice: pc.iceConnectionState, signaling: pc.signalingState, polite: p.polite, negotiated: p.negotiated, offers: p.offers, rollbacks: p.rollbacks,
      tracks: p.stream.getTracks().map((t) => `${t.kind}:${t.readyState}${t.muted ? ':muted' : ''}${t.enabled ? '' : ':disabled'}`) };
  }
  private emit() { if (!this.closed) this.o.onUpdate(this.peerViews()); }
  private send(m: Omit<Signal, 'v' | 'call' | 'from' | 'sid'>) {
    if (this.closed && m.t !== 'bye') return;
    try { void this.o.transport.send({ v: 1, call: this.o.callId, from: this.o.me, sid: this.sid, ...m }); } catch (e) { this.o.log?.('send failed', e); }
  }

  start() {
    this.off = this.o.transport.on((raw) => { this.chain = this.chain.then(() => this.handle(raw)).catch((e) => this.o.log?.('signal handling failed', e)); });
    this.hello();
    // say hello a few times: the other side may join the channel a moment later
    const t = window.setInterval(() => { if (this.closed) return; if ([...this.peers.values()].some((p) => p.conn === 'connected') || this.helloCount > 20) return; this.hello(); }, 1500);
    const s = window.setInterval(() => { void this.stats(); }, this.o.statsMs ?? 2000);
    const w = window.setInterval(() => this.watchdog(), 1000);
    this.timers.push(t, s, w);
  }
  private hello(to?: string) { this.helloCount++; this.send({ t: 'hello', to, state: this.flags }); }

  private async handle(raw: unknown) {
    if (this.closed) return;
    const m = parseSignal(raw, { call: this.o.callId, me: this.o.me, allowed: this.o.allowed?.() });
    if (!m) return;
    let p = this.peers.get(m.from);
    if (p && p.sid !== m.sid && (m.t === 'hello' || m.t === 'offer')) { this.drop(p.id, false); p = undefined; } // they rejoined (new session)
    // ICE that overtakes the sender's hello / offer (reordering, or a hello lost while the channel was still joining):
    // keep it instead of dropping it; it is applied once the peer exists and the remote description is set.
    if (!p && m.t === 'ice') {
      if (m.cand) { const list = (this.earlyIce.get(m.from) || []).filter((x) => x.sid === m.sid); if (list.length < 64) list.push({ sid: m.sid, c: m.cand as RTCIceCandidateInit }); this.earlyIce.set(m.from, list); }
      return;
    }
    if (m.t === 'bye') { if (p && p.sid === m.sid) { this.drop(p.id, true); } return; }
    if (m.t === 'decline' || m.t === 'cancel') return; // handled by the call store
    if (!p) {
      if (m.t !== 'hello' && m.t !== 'offer') return;
      if (this.peers.size >= this.o.maxPeople - 1) { this.o.log?.('call full, ignoring', m.from); return; }
      p = this.create(m.from, m.sid);
      const early = this.earlyIce.get(m.from) || []; this.earlyIce.delete(m.from);
      for (const x of early) if (x.sid === m.sid) p.pendingIce.push(x.c);
      if (m.t === 'hello') this.hello(m.from);
    } else if (m.t === 'hello') {
      // Repeated hello from someone we already know: if we are not connected yet, repeat our part of the negotiation.
      // (Before, a lost offer / answer was only recovered by the polite side's 4 s fallback, and a lost answer never.)
      this.resendNegotiation(p);
    }
    if (m.state) { p.mic = m.state.mic; p.cam = m.state.cam; this.emit(); }
    try {
      if (m.t === 'offer' || m.t === 'answer') {
        const desc = { type: m.t, sdp: m.sdp! } as RTCSessionDescriptionInit;
        const collision = desc.type === 'offer' && (p.makingOffer || p.pc.signalingState !== 'stable');
        p.ignoreOffer = !p.polite && collision;
        if (p.ignoreOffer) { this.o.log?.('offer collision: ignoring theirs (impolite)'); return; }
        if (desc.type === 'answer' && p.pc.signalingState !== 'have-local-offer') { this.o.log?.('stray answer ignored', p.pc.signalingState); return; }
        if (collision) {
          // explicit rollback (not implicit inside setRemoteDescription), then take their offer
          p.rollbacks++; this.o.log?.('offer collision: rolling back ours (polite)');
          await p.pc.setLocalDescription({ type: 'rollback' });
        }
        await p.pc.setRemoteDescription(desc);
        for (const c of p.pendingIce.splice(0)) await p.pc.addIceCandidate(c).catch(() => undefined);
        if (desc.type === 'offer') {
          await this.setLocalTuned(p.pc, 'answer');
          this.send({ t: 'answer', to: p.id, sdp: p.pc.localDescription!.sdp });
        }
      } else if (m.t === 'ice') {
        const c = (m.cand ?? null) as RTCIceCandidateInit | null;
        if (!c) return;
        if (!p.pc.remoteDescription) { p.pendingIce.push(c); return; }
        try { await p.pc.addIceCandidate(c); } catch (e) { if (!p.ignoreOffer) this.o.log?.('ice failed', e); }
      }
    } catch (e) { this.o.log?.('negotiation error', e); }
  }

  private create(id: string, sid: string): Peer {
    const RTC = this.o.RTC || RTCPeerConnection;
    const pc = new RTC({ iceServers: this.o.iceServers as RTCIceServer[], iceTransportPolicy: this.o.relayOnly ? 'relay' : 'all', bundlePolicy: 'max-bundle' });
    const diag: PeerDiag = { pc: 'new', ice: 'new', signaling: 'stable', polite: false, negotiated: false, offers: 0, rollbacks: 0, pair: null, protocol: null, tracks: [], inAudio: 0, inVideo: 0, framesDecoded: 0, outAudio: 0, outVideo: 0 };
    const p: Peer = { id, sid, pc, stream: new MediaStream(), polite: isPolite(this.o.me, id), makingOffer: false, ignoreOffer: false, pendingIce: [], conn: 'connecting', mic: true, cam: false, quality: 'unknown', sample: null, relayed: false, lastLoss: null, downSince: 0, restarts: 0, negotiated: false, offers: 0, rollbacks: 0, firstOfferTimer: 0, diag };
    this.peers.set(id, p);
    const a = this.o.local.getAudioTracks()[0];
    if (a) {
      p.audio = pc.addTrack(a, this.o.local);
      // Opus first (it already is in Chrome and Safari; this makes sure of it) — it's the codec with voice echo/loss handling
      try {
        const tr = pc.getTransceivers().find((x) => x.sender === p.audio);
        const caps = (typeof RTCRtpSender !== 'undefined' && RTCRtpSender.getCapabilities?.('audio')?.codecs) || [];
        if (tr?.setCodecPreferences && caps.length) tr.setCodecPreferences([...caps.filter((c) => /opus/i.test(c.mimeType)), ...caps.filter((c) => !/opus/i.test(c.mimeType))]);
      } catch { /* not supported everywhere */ }
    }
    const v = this.videoTrack || (this.blank ||= blankVideoTrack());
    if (v) p.video = pc.addTrack(v, this.o.local);
    else p.video = pc.addTransceiver('video', { direction: 'sendrecv' }).sender;
    pc.ontrack = (e) => {
      this.o.log?.('remote track', e.track.kind, e.track.muted ? 'muted' : 'live', 'streams', e.streams.length);
      this.watchTrack(e.track);
      this.syncStream(p);
    };
    pc.onsignalingstatechange = () => {
      if (pc.signalingState === 'stable') {
        if (pc.remoteDescription && pc.localDescription && !p.negotiated) { p.negotiated = true; window.clearTimeout(p.firstOfferTimer); }
        this.syncStream(p);
      }
      this.emit();
    };
    pc.onicecandidate = (e) => { if (e.candidate) this.send({ t: 'ice', to: id, cand: e.candidate.toJSON() as Signal['cand'] }); };
    pc.oniceconnectionstatechange = () => { this.o.log?.('ice', pc.iceConnectionState); this.emit(); };
    pc.onnegotiationneeded = () => { void this.offer(p); };
    if (p.polite) {
      // fallback: if the other side hasn't offered by now (an older app version that waits too, a lost message), offer
      p.firstOfferTimer = window.setTimeout(() => {
        if (!this.closed && this.peers.get(id) === p && !p.negotiated && !pc.remoteDescription && pc.signalingState === 'stable') void this.offer(p, true);
      }, FIRST_OFFER_WAIT_MS);
    }
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      this.o.log?.('connection', s);
      if (s === 'connected') { p.conn = 'connected'; p.downSince = 0; void this.tuneBitrate(); void this.tuneAudio(p); }
      else if (s === 'disconnected') { if (p.conn === 'connected') { p.conn = 'reconnecting'; p.downSince = Date.now(); } }
      else if (s === 'failed') { p.conn = 'reconnecting'; p.downSince ||= Date.now(); this.restart(p); }
      else if (s === 'closed') p.conn = 'closed';
      this.emit();
    };
    this.emit();
    return p;
  }
  /** Hello from a known peer while the link is not up: re-send our latest offer or answer (same session description,
   *  so the other side can simply apply it again). The impolite side that has not offered yet offers now. */
  private resendNegotiation(p: Peer) {
    const pc = p.pc;
    if (this.closed || p.conn === 'connected' || pc.connectionState === 'connected') return;
    const ld = pc.localDescription;
    if (pc.signalingState === 'have-local-offer' && ld?.type === 'offer') {
      this.o.log?.('hello again: re-sending our offer');
      this.send({ t: 'offer', to: p.id, sdp: ld.sdp, state: this.flags });
    } else if (pc.signalingState === 'stable' && ld?.type === 'answer' && pc.remoteDescription?.type === 'offer') {
      this.o.log?.('hello again: re-sending our answer');
      this.send({ t: 'answer', to: p.id, sdp: ld.sdp, state: this.flags });
    } else if (pc.signalingState === 'stable' && !pc.remoteDescription && !p.polite && !p.makingOffer) {
      void this.offer(p);
    }
  }
  /** setLocalDescription() with the Opus speech settings applied (see callSdp.ts). Only when the connection is in the
   *  plain state for it; anything unusual (a collision in flight, a browser that refuses the edited text) falls back to
   *  the browser's own description, which is exactly what the app did before. */
  private async setLocalTuned(pc: RTCPeerConnection, kind: 'offer' | 'answer') {
    const ok = kind === 'offer' ? pc.signalingState === 'stable' : pc.signalingState === 'have-remote-offer';
    if (ok) {
      try {
        const d = kind === 'offer' ? await pc.createOffer() : await pc.createAnswer();
        if (d.sdp) {
          const sdp = tuneOpus(d.sdp);
          if ((kind === 'offer' ? pc.signalingState === 'stable' : pc.signalingState === 'have-remote-offer')) { await pc.setLocalDescription({ type: d.type, sdp }); return; }
        }
      } catch (e) { this.o.log?.('tuned description failed, using the default', e); }
    }
    await pc.setLocalDescription();
  }
  private async offer(p: Peer, force = false) {
    const pc = p.pc;
    if (this.closed || this.peers.get(p.id) !== p) return;
    // the polite side never opens the first negotiation (see the header): it answers the impolite side's offer
    if (p.polite && !p.negotiated && !force) { this.o.log?.('negotiation needed: waiting for their first offer (polite)'); return; }
    if (pc.signalingState !== 'stable' && !force) { this.o.log?.('negotiation needed while', pc.signalingState, '— later'); return; }
    try {
      p.makingOffer = true;
      await this.setLocalTuned(pc, 'offer');
      if (pc.localDescription?.type !== 'offer') return;
      p.offers++;
      this.send({ t: 'offer', to: p.id, sdp: pc.localDescription.sdp, state: this.flags });
    } catch (e) { this.o.log?.('offer failed', e); } finally { p.makingOffer = false; }
  }
  /** Remote track mute/unmute/ended changes what the UI should show (and is when a paused element should retry play()). */
  private watchTrack(t: MediaStreamTrack) {
    t.onunmute = () => { this.o.log?.('remote', t.kind, 'unmuted'); this.emit(); };
    t.onmute = () => { this.o.log?.('remote', t.kind, 'muted'); this.emit(); };
    t.onended = () => this.emit();
  }
  /** The remote stream = the tracks of the receivers that are actually receiving (glare rollbacks leave stale ones). */
  private syncStream(p: Peer) {
    const live = p.pc.getTransceivers().filter((t) => t.currentDirection !== 'stopped' && t.receiver.track && (t.currentDirection === 'sendrecv' || t.currentDirection === 'recvonly' || t.currentDirection == null))
      // prefer negotiated transceivers; one per kind
      .sort((a, b) => Number(b.currentDirection != null) - Number(a.currentDirection != null));
    const want = new Map<string, MediaStreamTrack>();
    for (const t of live) if (!want.has(t.receiver.track.kind)) want.set(t.receiver.track.kind, t.receiver.track);
    let changed = false;
    for (const t of p.stream.getTracks()) if (want.get(t.kind) !== t) { p.stream.removeTrack(t); changed = true; }
    for (const t of want.values()) if (!p.stream.getTracks().includes(t)) { p.stream.addTrack(t); this.watchTrack(t); changed = true; }
    if (changed) this.emit();
  }
  private restart(p: Peer) {
    if (p.restarts > 4) return;
    p.restarts++;
    try { p.pc.restartIce(); } catch (e) { this.o.log?.('restartIce failed', e); }
  }
  private watchdog() {
    const now = Date.now();
    for (const p of this.peers.values()) {
      if (p.conn !== 'reconnecting' || !p.downSince) continue;
      if (now - p.downSince > 5000 && p.restarts === 0) this.restart(p);
      if (now - p.downSince > RECONNECT_GRACE_MS) { p.conn = 'failed'; this.emit(); }
    }
  }
  private drop(id: string, notify: boolean) {
    const p = this.peers.get(id); if (!p) return;
    this.peers.delete(id);
    window.clearTimeout(p.firstOfferTimer);
    try { p.pc.close(); } catch { /* ignore */ }
    for (const t of p.stream.getTracks()) p.stream.removeTrack(t);
    if (notify) this.o.onPeerLeft?.(id);
    void this.tuneBitrate();
    this.emit();
  }

  // ---------- local controls ----------
  setMic(on: boolean) {
    this.mic = on;
    for (const t of this.o.local.getAudioTracks()) t.enabled = on;
    this.send({ t: 'state', state: this.flags });
  }
  /** Camera on (track), off (null), flip (a new track). No renegotiation: replaceTrack on every connection. */
  async setVideo(track: MediaStreamTrack | null) {
    const prev = this.videoTrack;
    this.videoTrack = track;
    const send = track || (this.blank ||= blankVideoTrack());
    await Promise.all([...this.peers.values()].map((p) => p.video?.replaceTrack(send).catch((e) => this.o.log?.('replaceTrack', e))));
    for (const t of this.o.local.getVideoTracks()) if (t !== track) this.o.local.removeTrack(t);
    if (track && !this.o.local.getVideoTracks().includes(track)) this.o.local.addTrack(track);
    if (prev && prev !== track) prev.stop();
    this.send({ t: 'state', state: this.flags });
    void this.tuneBitrate();
    this.emit();
  }
  /** Voice is the last thing to sacrifice: ask the browser to treat the audio sender as high priority, mono-speech sized. */
  private async tuneAudio(p: Peer) {
    const s = p.audio; if (!s) return;
    try {
      const prm = s.getParameters();
      if (!prm.encodings || !prm.encodings.length) return;
      const e = prm.encodings[0] as RTCRtpEncodingParameters & { networkPriority?: string };
      e.priority = 'high'; e.networkPriority = 'high';
      await s.setParameters(prm);
    } catch { /* not supported everywhere */ }
  }
  private async tuneBitrate() {
    const n = this.peers.size; const max = videoBitrateFor(n);
    for (const p of this.peers.values()) {
      const s = p.video; if (!s) continue;
      try {
        const prm = s.getParameters();
        if (!prm.encodings || !prm.encodings.length) continue;
        prm.encodings[0].maxBitrate = max;
        await s.setParameters(prm);
      } catch { /* not supported everywhere */ }
    }
  }

  // ---------- quality ----------
  private async stats() {
    for (const p of this.peers.values()) {
      if (p.conn === 'closed') continue;
      try {
        const r = await p.pc.getStats();
        let rtt: number | null = null, jitter: number | null = null, lost = 0, received = 0, fps: number | null = null, relayed = false;
        let pair: string | null = null, protocol: string | null = null, inAudio = 0, inVideo = 0, framesDecoded = 0, outAudio = 0, outVideo = 0;
        const byId = new Map<string, Record<string, unknown>>();
        r.forEach((s) => byId.set(s.id, s as Record<string, unknown>));
        r.forEach((s: Record<string, unknown>) => {
          if (s.type === 'candidate-pair' && (s.nominated || s.selected) && s.state === 'succeeded') {
            if (typeof s.currentRoundTripTime === 'number') rtt = s.currentRoundTripTime * 1000;
            const lc = byId.get(s.localCandidateId as string); const rc = byId.get(s.remoteCandidateId as string);
            relayed = lc?.candidateType === 'relay' || rc?.candidateType === 'relay';
            pair = `${lc?.candidateType ?? '?'}/${rc?.candidateType ?? '?'}`; protocol = (lc?.relayProtocol as string) || (lc?.protocol as string) || null;
          }
          if (s.type === 'outbound-rtp') { if (s.kind === 'audio') outAudio += Number(s.packetsSent || 0); else if (s.kind === 'video') outVideo += Number(s.packetsSent || 0); }
          if (s.type === 'inbound-rtp') {
            lost += Number(s.packetsLost || 0); received += Number(s.packetsReceived || 0);
            if (s.kind === 'audio') inAudio += Number(s.packetsReceived || 0);
            if (s.kind === 'video') { inVideo += Number(s.packetsReceived || 0); framesDecoded += Number(s.framesDecoded || 0); }
            if (s.kind === 'audio' && typeof s.jitter === 'number') jitter = s.jitter * 1000;
            if (s.kind === 'video' && typeof s.framesPerSecond === 'number') fps = s.framesPerSecond;
          }
          if (s.type === 'remote-inbound-rtp' && rtt == null && typeof s.roundTripTime === 'number') rtt = s.roundTripTime * 1000;
        });
        const cur = { lost, received };
        const loss = lossBetween(p.lastLoss, cur); p.lastLoss = cur;
        p.sample = { rttMs: rtt, lossPct: loss, jitterMs: jitter, fps, relayed };
        p.relayed = relayed;
        Object.assign(p.diag, { pair, protocol, inAudio, inVideo, framesDecoded, outAudio, outVideo });
        p.quality = p.conn === 'connected' ? qualityOf(p.sample) : p.conn === 'reconnecting' ? 'poor' : 'unknown';
      } catch { /* closed */ }
    }
    this.emit();
  }

  /** Leave: tell everyone, close every connection. Local tracks are stopped by the caller (they own the stream). */
  hangup() {
    if (this.closed) return;
    this.send({ t: 'bye' });
    this.closed = true;
    for (const t of this.timers) window.clearInterval(t);
    for (const id of [...this.peers.keys()]) this.drop(id, false);
    this.off?.(); this.off = null;
    this.blank?.stop();
    window.setTimeout(() => { try { this.o.transport.close(); } catch { /* ignore */ } }, 300);
  }
}

/** In-memory signaling bus (demo + browser tests): every transport on the same bus sees every message. */
export class MemoryBus {
  private subs = new Set<(m: unknown) => void>();
  latencyMs = 30;
  transport(): SignalTransport {
    const mine = new Set<(m: unknown) => void>();
    return {
      send: (m) => { const copy = JSON.parse(JSON.stringify(m)); window.setTimeout(() => { for (const f of this.subs) if (!mine.has(f)) f(copy); }, this.latencyMs); },
      on: (cb) => { mine.add(cb); this.subs.add(cb); return () => { mine.delete(cb); this.subs.delete(cb); }; },
      close: () => { for (const f of mine) this.subs.delete(f); mine.clear(); },
    };
  }
}
