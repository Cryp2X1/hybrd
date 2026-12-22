// On-device Demo backend & transport for HYBRD Social Go Live.
// Lets anyone preview active live rings, Live Viewer (with realistic workout video, live comments,
// and floating reactions), and Broadcaster Studio without a Supabase backend.
import {
  checkCommentRate,
  checkReactionRate,
  isStreamActive,
  isValidReactionEmoji,
  LIVE_REACTIONS,
  MAX_LIVE_VIEWERS,
  sanitizeLiveComment,
  sanitizeLiveTitle,
  type LiveReactionEmoji,
  type LiveStream,
  type LiveViewerInfo,
} from './live';
import type { LiveBackend, StartLiveInput } from './liveApi';
import type {
  JoinStreamOptions,
  LiveTransport,
  LiveTransportCallbacks,
  StartBroadcastOptions,
} from './liveTransport';
import type { PublicProfile } from './social';
import { artUrl } from './socialArt';

const DEMO_VIEWERS: LiveViewerInfo[] = [
  { userId: 's1', username: 'sample.maya', displayName: 'Maya R.', avatarUrl: artUrl('art:av:MR:12'), joinedAt: Date.now() - 180_000 },
  { userId: 's3', username: 'sample.ana', displayName: 'Ana P.', avatarUrl: artUrl('art:av:AP:300'), joinedAt: Date.now() - 120_000 },
  { userId: 's7', username: 'sample.rivera', displayName: 'Coach Rivera', avatarUrl: artUrl('art:av:CR:90'), joinedAt: Date.now() - 90_000 },
  { userId: 's4', username: 'sample.priya', displayName: 'Priya N.', avatarUrl: artUrl('art:av:PN:150'), joinedAt: Date.now() - 45_000 },
  { userId: 's6', username: 'sample.jordan', displayName: 'Jordan B.', avatarUrl: artUrl('art:av:JB:260'), joinedAt: Date.now() - 20_000 },
];

const DEMO_SCRIPT: { user: LiveViewerInfo; verified?: boolean; text: string }[] = [
  { user: DEMO_VIEWERS[0], text: 'Clean sled drive!! Keep that chest low 🔥' },
  { user: DEMO_VIEWERS[2], verified: true, text: 'Great cadence on the transitions, stay smooth on the wall balls.' },
  { user: DEMO_VIEWERS[1], text: 'Joining for the last 2 rounds from the bike!' },
  { user: DEMO_VIEWERS[3], text: 'This is motivating me to lace up right now 💪' },
  { user: DEMO_VIEWERS[4], text: 'Sub-65 pace incoming!' },
];

const uid = () => `demo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export class DemoLiveTransport implements LiveTransport {
  readonly kind = 'demo' as const;
  private cbs: LiveTransportCallbacks;
  private me: PublicProfile | null = null;
  private streamId: string | null = null;
  private viewers: LiveViewerInfo[] = [];
  private timers: number[] = [];
  private commentTimes: number[] = [];
  private reactionTimes: number[] = [];
  private closed = false;

  constructor(cbs: LiveTransportCallbacks) {
    this.cbs = cbs;
  }

  async startBroadcast(opts: StartBroadcastOptions): Promise<void> {
    this.closed = false;
    this.streamId = opts.streamId;
    this.me = opts.me;
    this.viewers = DEMO_VIEWERS.slice(0, 3).map((v) => ({ ...v, joinedAt: Date.now() }));
    this.cbs.onConnectionState('live');
    this.cbs.onViewerCount(this.viewers.length, [...this.viewers]);
    this.startDemoActivity(opts.streamId);
  }

  async joinStream(opts: JoinStreamOptions): Promise<void> {
    this.closed = false;
    this.streamId = opts.streamId;
    this.me = opts.me;
    this.viewers = DEMO_VIEWERS.map((v) => ({ ...v }));
    this.cbs.onConnectionState('live');
    this.cbs.onViewerCount(this.viewers.length, [...this.viewers]);

    // Seed initial 3 comments immediately so viewer sees lively chat right away
    const now = Date.now();
    for (let i = 0; i < 3; i++) {
      const item = DEMO_SCRIPT[i];
      this.cbs.onComment({
        id: `seed-${i}`,
        streamId: opts.streamId,
        userId: item.user.userId,
        username: item.user.username,
        displayName: item.user.displayName,
        avatarUrl: item.user.avatarUrl,
        verified: item.verified,
        text: item.text,
        createdAt: now - (3 - i) * 18_000,
      });
    }
    this.startDemoActivity(opts.streamId, 3);
  }

  private startDemoActivity(streamId: string, startIdx = 0) {
    let idx = startIdx;
    const t1 = window.setInterval(() => {
      if (this.closed) return;
      const item = DEMO_SCRIPT[idx % DEMO_SCRIPT.length];
      idx++;
      if (!this.viewers.some((v) => v.userId === item.user.userId && !v.muted)) return;
      this.cbs.onComment({
        id: uid(),
        streamId,
        userId: item.user.userId,
        username: item.user.username,
        displayName: item.user.displayName,
        avatarUrl: item.user.avatarUrl,
        verified: item.verified,
        text: item.text,
        createdAt: Date.now(),
      });
    }, 5500);

    const t2 = window.setInterval(() => {
      if (this.closed) return;
      const emoji = LIVE_REACTIONS[Math.floor(Math.random() * LIVE_REACTIONS.length)];
      const v = this.viewers[Math.floor(Math.random() * Math.max(1, this.viewers.length))] || DEMO_VIEWERS[0];
      this.cbs.onReaction({ id: uid(), emoji, userId: v.userId, username: v.username, createdAt: Date.now() });
    }, 2400);

    this.timers.push(t1, t2);
  }

  async leaveStream(): Promise<void> {
    this.closed = true;
    for (const t of this.timers.splice(0)) window.clearInterval(t);
    this.cbs.onRemoteStream(null);
  }

  async flipCamera(_nextStream: MediaStream): Promise<void> { /* local preview updates directly */ }
  toggleMute(_muted: boolean): void { /* local preview updates directly */ }

  async kickViewer(viewerId: string): Promise<void> {
    this.viewers = this.viewers.filter((v) => v.userId !== viewerId);
    this.cbs.onViewerCount(this.viewers.length, [...this.viewers]);
  }

  async muteViewerChat(viewerId: string, muted: boolean): Promise<void> {
    this.viewers = this.viewers.map((v) => (v.userId === viewerId ? { ...v, muted } : v));
    this.cbs.onViewerCount(this.viewers.length, [...this.viewers]);
  }

  async sendComment(rawText: string): Promise<void> {
    if (!this.me || !this.streamId || this.closed) return;
    const text = sanitizeLiveComment(rawText);
    if (!text) return;
    const now = Date.now();
    const rate = checkCommentRate(this.commentTimes, now);
    if (!rate.ok) throw new Error('Slow down — wait a second before sending another comment.');
    this.commentTimes = [...rate.recent, now];
    this.cbs.onComment({
      id: uid(),
      streamId: this.streamId,
      userId: this.me.id,
      username: this.me.username,
      displayName: this.me.displayName,
      avatarUrl: this.me.avatarUrl,
      verified: this.me.verified,
      text,
      createdAt: now,
    });
  }

  async sendReaction(emoji: LiveReactionEmoji): Promise<void> {
    if (!this.me || this.closed || !isValidReactionEmoji(emoji)) return;
    const now = Date.now();
    const rate = checkReactionRate(this.reactionTimes, now);
    if (!rate.ok) return;
    this.reactionTimes = [...rate.recent, now];
    this.cbs.onReaction({ id: uid(), emoji, userId: this.me.id, username: this.me.username, createdAt: now });
  }
}

export class DemoLiveBackend implements LiveBackend {
  readonly kind = 'demo' as const;
  private getMe: () => PublicProfile | null;
  private streams: LiveStream[] = [];
  private listeners = new Set<() => void>();

  constructor(getMe: () => PublicProfile | null) {
    this.getMe = getMe;
    const now = Date.now();
    this.streams = [
      {
        id: 'demo-live-leo',
        hostId: 's2',
        host: {
          id: 's2',
          username: 'sample.leo',
          displayName: 'Leo K.',
          avatarUrl: artUrl('art:av:LK:200'),
          privacy: 'public',
          showStats: true,
          friendCount: 14,
          postCount: 22,
          verified: true,
          sample: true,
        },
        title: 'HYROX Sled Push & Wall Balls · Live',
        visibility: 'friends',
        status: 'live',
        maxViewers: MAX_LIVE_VIEWERS,
        viewerCount: 5,
        startedAt: now - 11 * 60_000,
        lastHeartbeatAt: now,
        demo: true,
      },
    ];
  }

  private notify() {
    for (const cb of this.listeners) {
      try { cb(); } catch { /* ignore */ }
    }
  }

  async listActiveStreams(): Promise<LiveStream[]> {
    const now = Date.now();
    // Keep seeded demo stream fresh
    for (const s of this.streams) {
      if (s.id === 'demo-live-leo' && s.status === 'live') s.lastHeartbeatAt = now;
    }
    return this.streams.filter((s) => isStreamActive(s, now));
  }

  async startStream(input: StartLiveInput): Promise<LiveStream> {
    const me = this.getMe();
    if (!me) throw new Error('Create your Social profile first.');
    const now = Date.now();
    // End any previous stream by me
    for (const s of this.streams) {
      if (s.hostId === me.id && s.status === 'live') {
        s.status = 'ended';
        s.endedAt = now;
        s.viewerCount = 0;
      }
    }
    const stream: LiveStream = {
      id: uid(),
      hostId: me.id,
      host: me,
      title: sanitizeLiveTitle(input.title),
      visibility: input.visibility,
      status: 'live',
      maxViewers: Math.max(1, Math.min(20, input.maxViewers || MAX_LIVE_VIEWERS)),
      viewerCount: 0,
      startedAt: now,
      lastHeartbeatAt: now,
      demo: true,
    };
    this.streams = [stream, ...this.streams];
    this.notify();
    return stream;
  }

  async heartbeatStream(streamId: string, viewerCount: number): Promise<void> {
    const s = this.streams.find((x) => x.id === streamId);
    if (s && s.status === 'live') {
      s.lastHeartbeatAt = Date.now();
      s.viewerCount = Math.max(0, viewerCount);
    }
  }

  async endStream(streamId: string): Promise<void> {
    const s = this.streams.find((x) => x.id === streamId);
    if (s) {
      s.status = 'ended';
      s.endedAt = Date.now();
      s.viewerCount = 0;
      this.notify();
    }
  }

  createTransport(cbs: LiveTransportCallbacks): LiveTransport {
    return new DemoLiveTransport(cbs);
  }

  subscribeStreams(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  }
}
