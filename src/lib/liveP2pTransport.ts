// $0 Friends-scale P2P WebRTC 1-to-N broadcaster fanout over Supabase Realtime Broadcast.
// Uses private channel "live:<streamId>" (authorized by public.live_topic_ok in SQL).
// Broadcaster holds 1 RTCPeerConnection per viewer (capped at maxViewers, default 8).
// Swapping in LiveKit/Cloudflare/Mux later only replaces this file — UI stays unchanged.
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { getIceServers } from './callIce';
import {
  canAcceptViewer,
  checkCommentRate,
  checkReactionRate,
  isValidReactionEmoji,
  MAX_LIVE_VIEWERS,
  sanitizeLiveComment,
  type LiveComment,
  type LiveReaction,
  type LiveReactionEmoji,
  type LiveViewerInfo,
} from './live';
import type {
  JoinStreamOptions,
  LiveTransport,
  LiveTransportCallbacks,
  StartBroadcastOptions,
} from './liveTransport';
import type { PublicProfile } from './social';

type LiveSignal =
  | { t: 'join'; from: string; user: { username: string; displayName: string; avatarUrl?: string } }
  | { t: 'leave'; from: string }
  | { t: 'offer'; from: string; to: string; sdp: RTCSessionDescriptionInit }
  | { t: 'answer'; from: string; to: string; sdp: RTCSessionDescriptionInit }
  | { t: 'ice'; from: string; to: string; candidate: RTCIceCandidateInit }
  | { t: 'full'; to: string; maxViewers: number }
  | { t: 'kicked'; to: string }
  | { t: 'chat_muted'; to: string; muted: boolean }
  | { t: 'viewers'; count: number; viewers: LiveViewerInfo[] }
  | { t: 'comment'; comment: LiveComment }
  | { t: 'reaction'; reaction: LiveReaction }
  | { t: 'ended'; from: string };

interface PeerEntry {
  viewer: LiveViewerInfo;
  pc: RTCPeerConnection;
  pendingIce: RTCIceCandidateInit[];
}

const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;

export class LiveP2pTransport implements LiveTransport {
  readonly kind = 'p2p-webrtc' as const;
  private sb: SupabaseClient;
  private cbs: LiveTransportCallbacks;
  private ch: RealtimeChannel | null = null;
  private role: 'host' | 'viewer' | null = null;
  private streamId: string | null = null;
  private hostId: string | null = null;
  private me: PublicProfile | null = null;
  private localStream: MediaStream | null = null;
  private maxViewers = MAX_LIVE_VIEWERS;
  private iceServers: RTCIceServer[] = [];

  // Host state
  private peers = new Map<string, PeerEntry>();
  private kickedIds = new Set<string>();
  private chatMutedIds = new Set<string>();

  // Viewer state
  private viewerPc: RTCPeerConnection | null = null;
  private viewerPendingIce: RTCIceCandidateInit[] = [];
  private connectTimer: number | null = null;
  private joinRetryTimer: number | null = null;
  private gotOffer = false;
  private myChatMuted = false;

  // Rate limits
  private commentTimes: number[] = [];
  private reactionTimes: number[] = [];
  private closed = false;

  constructor(sb: SupabaseClient, cbs: LiveTransportCallbacks) {
    this.sb = sb;
    this.cbs = cbs;
  }

  private async ensureRealtimeAuth(): Promise<void> {
    try {
      const { data } = await this.sb.auth.getSession();
      const token = data?.session?.access_token;
      await this.sb.realtime.setAuth(token || undefined);
    } catch {
      await this.sb.realtime.setAuth().catch(() => undefined);
    }
  }

  private async subscribeOnce(streamId: string): Promise<void> {
    await this.ensureRealtimeAuth();
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const ch = this.sb
        .channel(`live:${streamId}`, {
          config: { private: true, broadcast: { self: false, ack: false } },
        })
        .on('broadcast', { event: 'live' }, ({ payload }) => {
          void this.handleSignal(payload as LiveSignal);
        })
        .subscribe((status) => {
          if (settled) return;
          if (status === 'SUBSCRIBED') {
            settled = true;
            resolve();
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            settled = true;
            this.sb.removeChannel(ch).catch(() => undefined);
            if (this.ch === ch) this.ch = null;
            reject(new Error(`Live channel ${status}`));
          }
        });
      this.ch = ch;
    });
  }

  private async openChannel(streamId: string): Promise<void> {
    this.iceServers = (await getIceServers(this.sb)) as RTCIceServer[];
    try {
      await this.subscribeOnce(streamId);
    } catch {
      if (this.closed) throw new Error('Live channel closed');
      await new Promise((r) => window.setTimeout(r, 700));
      if (this.closed) throw new Error('Live channel closed');
      await this.subscribeOnce(streamId);
    }
  }

  private async send(payload: LiveSignal): Promise<void> {
    if (!this.ch || this.closed) return;
    await this.ch.send({ type: 'broadcast', event: 'live', payload }).catch(() => undefined);
  }

  async startBroadcast(opts: StartBroadcastOptions): Promise<void> {
    this.closed = false;
    this.role = 'host';
    this.streamId = opts.streamId;
    this.hostId = opts.me.id;
    this.me = opts.me;
    this.localStream = opts.localStream;
    this.maxViewers = Math.max(1, Math.min(20, opts.maxViewers || MAX_LIVE_VIEWERS));
    this.cbs.onConnectionState('connecting');
    try {
      await this.openChannel(opts.streamId);
      this.cbs.onConnectionState('live');
      this.cbs.onViewerCount(0, []);
    } catch {
      this.cbs.onConnectionState('error', 'Could not open live broadcast channel.');
      throw new Error('Could not open live broadcast channel.');
    }
  }

  async joinStream(opts: JoinStreamOptions): Promise<void> {
    this.closed = false;
    this.role = 'viewer';
    this.streamId = opts.streamId;
    this.hostId = opts.hostId;
    this.me = opts.me;
    this.myChatMuted = false;
    this.cbs.onConnectionState('connecting');
    try {
      await this.openChannel(opts.streamId);
    } catch {
      this.cbs.onConnectionState('error', 'Could not join live stream.');
      return;
    }
    this.gotOffer = false;
    this.clearConnectTimer();
    this.connectTimer = window.setTimeout(() => {
      if (this.closed) return;
      const connected = this.viewerPc && (this.viewerPc.iceConnectionState === 'connected' || this.viewerPc.iceConnectionState === 'completed');
      if (!connected) {
        this.cbs.onConnectionState('network_blocked');
      }
    }, 16_000);

    const sendJoin = () =>
      this.send({
        t: 'join',
        from: opts.me.id,
        user: {
          username: opts.me.username,
          displayName: opts.me.displayName,
          avatarUrl: opts.me.avatarUrl,
        },
      });
    await sendJoin();
    let tries = 0;
    this.joinRetryTimer = window.setInterval(() => {
      if (this.closed || this.gotOffer || tries >= 4) {
        if (this.joinRetryTimer !== null) { window.clearInterval(this.joinRetryTimer); this.joinRetryTimer = null; }
        return;
      }
      tries++;
      void sendJoin();
    }, 2500);
  }

  async leaveStream(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.clearConnectTimer();
    try {
      if (this.role === 'host' && this.me) {
        await this.send({ t: 'ended', from: this.me.id });
      } else if (this.role === 'viewer' && this.me) {
        await this.send({ t: 'leave', from: this.me.id });
      }
    } catch { /* ignore */ }
    for (const [, entry] of this.peers) {
      try { entry.pc.close(); } catch { /* ignore */ }
    }
    this.peers.clear();
    if (this.viewerPc) {
      try { this.viewerPc.close(); } catch { /* ignore */ }
      this.viewerPc = null;
    }
    if (this.ch) {
      const ch = this.ch;
      this.ch = null;
      await this.sb.removeChannel(ch).catch(() => undefined);
    }
    this.cbs.onRemoteStream(null);
  }

  async flipCamera(nextStream: MediaStream): Promise<void> {
    this.localStream = nextStream;
    const newVideo = nextStream.getVideoTracks()[0] || null;
    const newAudio = nextStream.getAudioTracks()[0] || null;
    for (const [, entry] of this.peers) {
      for (const sender of entry.pc.getSenders()) {
        if (sender.track?.kind === 'video' && newVideo) {
          await sender.replaceTrack(newVideo).catch(() => undefined);
        } else if (sender.track?.kind === 'audio' && newAudio) {
          await sender.replaceTrack(newAudio).catch(() => undefined);
        }
      }
    }
  }

  toggleMute(muted: boolean): void {
    if (!this.localStream) return;
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = !muted;
    }
  }

  async kickViewer(viewerId: string): Promise<void> {
    if (this.role !== 'host') return;
    this.kickedIds.add(viewerId);
    const entry = this.peers.get(viewerId);
    if (entry) {
      try { entry.pc.close(); } catch { /* ignore */ }
      this.peers.delete(viewerId);
    }
    await this.send({ t: 'kicked', to: viewerId });
    this.broadcastViewers();
  }

  async muteViewerChat(viewerId: string, muted: boolean): Promise<void> {
    if (this.role !== 'host') return;
    if (muted) this.chatMutedIds.add(viewerId);
    else this.chatMutedIds.delete(viewerId);
    const entry = this.peers.get(viewerId);
    if (entry) entry.viewer = { ...entry.viewer, muted };
    await this.send({ t: 'chat_muted', to: viewerId, muted });
    this.broadcastViewers();
  }

  async sendComment(rawText: string): Promise<void> {
    if (!this.me || !this.streamId || this.closed) return;
    if (this.role === 'viewer' && this.myChatMuted) {
      throw new Error('The host muted your comments for this live.');
    }
    const text = sanitizeLiveComment(rawText);
    if (!text) return;
    const now = Date.now();
    const rate = checkCommentRate(this.commentTimes, now);
    if (!rate.ok) throw new Error('Slow down — wait a second before sending another comment.');
    this.commentTimes = [...rate.recent, now];
    const comment: LiveComment = {
      id: uid(),
      streamId: this.streamId,
      userId: this.me.id,
      username: this.me.username,
      displayName: this.me.displayName,
      avatarUrl: this.me.avatarUrl,
      verified: this.me.verified,
      text,
      createdAt: now,
    };
    this.cbs.onComment(comment);
    await this.send({ t: 'comment', comment });
  }

  async sendReaction(emoji: LiveReactionEmoji): Promise<void> {
    if (!this.me || this.closed || !isValidReactionEmoji(emoji)) return;
    const now = Date.now();
    const rate = checkReactionRate(this.reactionTimes, now);
    if (!rate.ok) return;
    this.reactionTimes = [...rate.recent, now];
    const reaction: LiveReaction = {
      id: uid(),
      emoji,
      userId: this.me.id,
      username: this.me.username,
      createdAt: now,
    };
    this.cbs.onReaction(reaction);
    await this.send({ t: 'reaction', reaction });
  }

  private clearConnectTimer() {
    if (this.connectTimer !== null) {
      window.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    if (this.joinRetryTimer !== null) {
      window.clearInterval(this.joinRetryTimer);
      this.joinRetryTimer = null;
    }
  }

  private broadcastViewers() {
    const viewers = Array.from(this.peers.values()).map((e) => e.viewer);
    this.cbs.onViewerCount(viewers.length, viewers);
    void this.send({ t: 'viewers', count: viewers.length, viewers });
  }

  private async handleSignal(msg: LiveSignal): Promise<void> {
    if (this.closed || !this.me) return;

    if (msg.t === 'comment') {
      if (this.role === 'host' && this.chatMutedIds.has(msg.comment.userId)) return;
      const clean = sanitizeLiveComment(msg.comment.text);
      if (!clean) return;
      this.cbs.onComment({ ...msg.comment, text: clean });
      return;
    }
    if (msg.t === 'reaction') {
      if (isValidReactionEmoji(msg.reaction.emoji)) this.cbs.onReaction(msg.reaction);
      return;
    }

    if (this.role === 'host') {
      await this.handleHostSignal(msg);
    } else if (this.role === 'viewer') {
      await this.handleViewerSignal(msg);
    }
  }

  private async handleHostSignal(msg: LiveSignal): Promise<void> {
    if (!this.me || !this.localStream) return;

    if (msg.t === 'join') {
      if (msg.from === this.me.id) return;
      if (this.kickedIds.has(msg.from)) {
        await this.send({ t: 'kicked', to: msg.from });
        return;
      }
      // Replace existing stale peer if reconnecting
      const existing = this.peers.get(msg.from);
      if (existing) {
        try { existing.pc.close(); } catch { /* ignore */ }
        this.peers.delete(msg.from);
      }
      if (!canAcceptViewer(this.peers.size, this.maxViewers)) {
        await this.send({ t: 'full', to: msg.from, maxViewers: this.maxViewers });
        return;
      }
      const pc = new RTCPeerConnection({ iceServers: this.iceServers, bundlePolicy: 'max-bundle' });
      const viewer: LiveViewerInfo = {
        userId: msg.from,
        username: msg.user.username,
        displayName: msg.user.displayName,
        avatarUrl: msg.user.avatarUrl,
        joinedAt: Date.now(),
        muted: this.chatMutedIds.has(msg.from),
      };
      const entry: PeerEntry = { viewer, pc, pendingIce: [] };
      this.peers.set(msg.from, entry);

      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
      pc.onicecandidate = (e) => {
        if (e.candidate && this.me) {
          void this.send({ t: 'ice', from: this.me.id, to: msg.from, candidate: e.candidate.toJSON() });
        }
      };
      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed' || pc.iceConnectionState === 'disconnected') {
          if (pc.iceConnectionState !== 'disconnected') {
            this.removePeer(msg.from);
          }
        }
      };
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await this.send({ t: 'offer', from: this.me.id, to: msg.from, sdp: offer });
        this.broadcastViewers();
      } catch {
        this.removePeer(msg.from);
      }
      return;
    }

    if (msg.t === 'leave') {
      this.removePeer(msg.from);
      return;
    }

    if (msg.t === 'answer' && msg.to === this.me.id) {
      const entry = this.peers.get(msg.from);
      if (!entry) return;
      try {
        await entry.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        for (const c of entry.pendingIce.splice(0)) {
          await entry.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => undefined);
        }
      } catch {
        this.removePeer(msg.from);
      }
      return;
    }

    if (msg.t === 'ice' && msg.to === this.me.id) {
      const entry = this.peers.get(msg.from);
      if (!entry) return;
      if (entry.pc.remoteDescription) {
        await entry.pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => undefined);
      } else {
        entry.pendingIce.push(msg.candidate);
      }
    }
  }

  private removePeer(viewerId: string) {
    const entry = this.peers.get(viewerId);
    if (!entry) return;
    try { entry.pc.close(); } catch { /* ignore */ }
    this.peers.delete(viewerId);
    this.broadcastViewers();
  }

  private async handleViewerSignal(msg: LiveSignal): Promise<void> {
    if (!this.me) return;

    if (msg.t === 'ended') {
      this.clearConnectTimer();
      this.cbs.onConnectionState('ended');
      this.cbs.onStreamEnded('Host ended the live workout.');
      return;
    }
    if (msg.t === 'full' && msg.to === this.me.id) {
      this.clearConnectTimer();
      this.cbs.onConnectionState('full');
      return;
    }
    if (msg.t === 'kicked' && msg.to === this.me.id) {
      this.clearConnectTimer();
      this.cbs.onConnectionState('ended');
      this.cbs.onKicked('You were removed from this live.');
      return;
    }
    if (msg.t === 'chat_muted' && msg.to === this.me.id) {
      this.myChatMuted = msg.muted;
      return;
    }
    if (msg.t === 'viewers') {
      this.cbs.onViewerCount(msg.count, msg.viewers);
      return;
    }

    if (msg.t === 'offer' && msg.to === this.me.id) {
      this.gotOffer = true;
      if (this.joinRetryTimer !== null) { window.clearInterval(this.joinRetryTimer); this.joinRetryTimer = null; }
      if (this.viewerPc) {
        try { this.viewerPc.close(); } catch { /* ignore */ }
      }
      const pc = new RTCPeerConnection({ iceServers: this.iceServers, bundlePolicy: 'max-bundle' });
      this.viewerPc = pc;
      const remoteStream = new MediaStream();

      pc.ontrack = (e) => {
        if (e.streams[0]) {
          for (const t of e.streams[0].getTracks()) {
            if (!remoteStream.getTracks().some((x) => x.id === t.id)) remoteStream.addTrack(t);
          }
        } else if (!remoteStream.getTracks().some((x) => x.id === e.track.id)) {
          remoteStream.addTrack(e.track);
        }
        // Pass a fresh MediaStream wrapper so React always re-attaches when audio/video tracks arrive separately
        this.cbs.onRemoteStream(new MediaStream(remoteStream.getTracks()));
      };
      pc.onicecandidate = (e) => {
        if (e.candidate && this.me && this.hostId) {
          void this.send({ t: 'ice', from: this.me.id, to: this.hostId, candidate: e.candidate.toJSON() });
        }
      };
      pc.oniceconnectionstatechange = () => {
        const s = pc.iceConnectionState;
        if (s === 'connected' || s === 'completed') {
          this.clearConnectTimer();
          this.cbs.onConnectionState('live');
        } else if (s === 'disconnected') {
          this.cbs.onConnectionState('reconnecting');
        } else if (s === 'failed') {
          this.clearConnectTimer();
          this.cbs.onConnectionState('network_blocked');
        }
      };

      try {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        for (const c of this.viewerPendingIce.splice(0)) {
          await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => undefined);
        }
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await this.send({ t: 'answer', from: this.me.id, to: msg.from, sdp: answer });
      } catch {
        this.cbs.onConnectionState('network_blocked');
      }
      return;
    }

    if (msg.t === 'ice' && msg.to === this.me.id) {
      if (this.viewerPc && this.viewerPc.remoteDescription) {
        await this.viewerPc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => undefined);
      } else {
        this.viewerPendingIce.push(msg.candidate);
      }
    }
  }
}
