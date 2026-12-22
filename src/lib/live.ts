// Social Go Live — pure rules, types, validation, visibility & rate-limit helpers.
// Zero browser or Supabase dependencies so Node tests (tools/test-live.ts) run directly.
import type { Audience, Privacy, PublicProfile } from './social';

export const MAX_LIVE_VIEWERS = 8;
export const LIVE_TITLE_MAX = 80;
export const LIVE_COMMENT_MAX = 200;
export const LIVE_HEARTBEAT_MS = 25_000;
export const LIVE_STALE_MS = 90_000;
export const LIVE_COMMENT_RATE = { max: 8, windowMs: 10_000 } as const;
export const LIVE_REACTION_RATE = { max: 12, windowMs: 10_000 } as const;
export const LIVE_REACTIONS = ['🔥', '💪', '❤️', '👏', '⚡'] as const;

export type LiveReactionEmoji = (typeof LIVE_REACTIONS)[number];
export type LiveVisibility = Audience; // 'friends' | 'public'
export type LiveStatus = 'live' | 'ended';
export type LiveConnectionState =
  | 'idle'
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'full'
  | 'network_blocked'
  | 'ended'
  | 'error';

export interface LiveStream {
  id: string;
  hostId: string;
  host: PublicProfile;
  title: string;
  visibility: LiveVisibility;
  status: LiveStatus;
  maxViewers: number;
  viewerCount: number;
  startedAt: number;
  endedAt?: number | null;
  lastHeartbeatAt: number;
  demo?: boolean;
}

export interface LiveComment {
  id: string;
  streamId: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  verified?: boolean;
  text: string;
  createdAt: number;
  system?: boolean;
}

export interface LiveReaction {
  id: string;
  emoji: LiveReactionEmoji;
  userId: string;
  username: string;
  createdAt: number;
}

export interface LiveViewerInfo {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  joinedAt: number;
  muted?: boolean;
}

/** Strip control characters, collapse whitespace, clamp length. */
export function sanitizeLiveTitle(raw: string): string {
  return (raw || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LIVE_TITLE_MAX);
}

/** Strip control characters and clamp live chat comment length. */
export function sanitizeLiveComment(raw: string): string {
  return (raw || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LIVE_COMMENT_MAX);
}

/** Is a stream still live and fresh (heartbeat within LIVE_STALE_MS)? */
export function isStreamActive(
  s: Pick<LiveStream, 'status' | 'lastHeartbeatAt'>,
  now = Date.now(),
): boolean {
  if (s.status !== 'live') return false;
  if (!Number.isFinite(s.lastHeartbeatAt)) return false;
  return now - s.lastHeartbeatAt <= LIVE_STALE_MS;
}

/** Can a broadcaster accept another viewer under the configured cap? */
export function canAcceptViewer(
  currentViewers: number,
  maxViewers = MAX_LIVE_VIEWERS,
): boolean {
  const cap = Math.max(1, Math.min(20, Math.floor(maxViewers || MAX_LIVE_VIEWERS)));
  return Math.max(0, currentViewers) < cap;
}

/** Sliding-window rate limit check for live comments or reactions. */
export function checkLiveRate(
  timestamps: number[],
  limit: { max: number; windowMs: number },
  now = Date.now(),
): { ok: boolean; retryInMs: number; recent: number[] } {
  const recent = timestamps.filter((t) => now - t < limit.windowMs);
  if (recent.length >= limit.max) {
    const oldest = Math.min(...recent);
    return { ok: false, retryInMs: Math.max(250, limit.windowMs - (now - oldest)), recent };
  }
  return { ok: true, retryInMs: 0, recent };
}

export function checkCommentRate(timestamps: number[], now = Date.now()) {
  return checkLiveRate(timestamps, LIVE_COMMENT_RATE, now);
}

export function checkReactionRate(timestamps: number[], now = Date.now()) {
  return checkLiveRate(timestamps, LIVE_REACTION_RATE, now);
}

/** Effective visibility enforced for under-18 hosts (mirrors SQL trigger). */
export function effectiveLiveVisibility(
  requested: LiveVisibility,
  isMinor?: boolean,
): LiveVisibility {
  return isMinor ? 'friends' : requested === 'public' ? 'public' : 'friends';
}

export interface LiveViewContext {
  me: string;
  friends: Set<string>;
  blocked: Set<string>;
  hostPrivacy?: Privacy;
  hostIsMinor?: boolean;
  hostHidden?: boolean;
  isStaff?: boolean;
}

/** Can `ctx.me` see and join this live stream? Mirrors SQL RLS on public.live_streams. */
export function canViewStream(
  stream: Pick<LiveStream, 'hostId' | 'visibility' | 'status' | 'lastHeartbeatAt'>,
  ctx: LiveViewContext,
  now = Date.now(),
): boolean {
  if (!ctx.me) return false;
  if (stream.hostId === ctx.me) return true;
  if (!isStreamActive(stream, now)) return false;
  if (ctx.isStaff) return true;
  if (ctx.blocked.has(stream.hostId)) return false;
  if (ctx.hostHidden) return false;
  if (ctx.friends.has(stream.hostId)) return true;
  if (stream.visibility === 'public') {
    if (ctx.hostIsMinor) return false;
    if (ctx.hostPrivacy === 'friends') return false;
    return true;
  }
  return false;
}

/** Format live elapsed time as MM:SS or H:MM:SS (paired with tabular-nums in UI). */
export function formatLiveDuration(startedAt: number, now = Date.now()): string {
  const sec = Math.max(0, Math.floor((now - startedAt) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** Friendly, honest status messages for viewer/broadcaster connection states. */
export function liveConnectionMessage(
  state: LiveConnectionState,
  maxViewers = MAX_LIVE_VIEWERS,
): string | null {
  switch (state) {
    case 'connecting':
      return 'Connecting to live video…';
    case 'reconnecting':
      return 'Connection dipped — reconnecting…';
    case 'full':
      return `This live room is full (up to ${maxViewers} viewers at a time). Try again in a moment.`;
    case 'network_blocked':
      return 'Could not connect on this network. Strict cellular or office firewalls can sometimes block direct peer-to-peer video.';
    case 'ended':
      return 'This live workout has ended.';
    case 'error':
      return 'Something went wrong with the live video connection.';
    default:
      return null;
  }
}

export function isValidReactionEmoji(v: string): v is LiveReactionEmoji {
  return (LIVE_REACTIONS as readonly string[]).includes(v);
}
