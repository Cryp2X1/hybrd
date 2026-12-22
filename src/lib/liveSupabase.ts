// Live (Supabase) backend for HYBRD Social Go Live.
// Stores active session metadata in public.live_streams (with strict RLS) and uses
// LiveP2pTransport over private Supabase Realtime Broadcast channel "live:<streamId>".
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  isStreamActive,
  LIVE_STALE_MS,
  MAX_LIVE_VIEWERS,
  sanitizeLiveTitle,
  type LiveStream,
  type LiveVisibility,
} from './live';
import type { LiveBackend, StartLiveInput } from './liveApi';
import { LiveP2pTransport } from './liveP2pTransport';
import type { LiveTransport, LiveTransportCallbacks } from './liveTransport';
import type { PublicProfile } from './social';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ts = (s?: string | null) => (s ? Date.parse(s) : 0);
const SOCIAL_BUCKET = 'social';
const LIVE_PROFILE_COLS = 'id, username, display_name, avatar_path, privacy, show_stats, friend_count, post_count, is_verified';

function mapProfile(r: Row | null | undefined, fallbackId: string, avatarUrls: Map<string, string>): PublicProfile {
  return {
    id: r?.id || fallbackId,
    username: r?.username || 'member',
    displayName: r?.display_name || r?.username || 'HYBRD Member',
    avatarUrl: r?.avatar_path ? avatarUrls.get(r.avatar_path) : undefined,
    privacy: r?.privacy === 'friends' ? 'friends' : 'public',
    showStats: !!r?.show_stats,
    friendCount: Number(r?.friend_count || 0),
    postCount: Number(r?.post_count || 0),
    verified: !!r?.is_verified,
  };
}

export class SupabaseLiveBackend implements LiveBackend {
  readonly kind = 'live' as const;
  private sb: SupabaseClient;
  private myId: string;
  private signed = new Map<string, { url: string; exp: number }>();

  constructor(sb: SupabaseClient, myId: string) {
    this.sb = sb;
    this.myId = myId;
  }

  private async signAvatars(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const need: string[] = [];
    const now = Date.now();
    for (const p of new Set(paths.filter(Boolean) as string[])) {
      const c = this.signed.get(p);
      if (c && c.exp > now) out.set(p, c.url);
      else need.push(p);
    }
    if (need.length) {
      const { data } = await this.sb.storage.from(SOCIAL_BUCKET).createSignedUrls(need, 3600);
      for (const d of data || []) {
        if (d.signedUrl && d.path) {
          out.set(d.path, d.signedUrl);
          this.signed.set(d.path, { url: d.signedUrl, exp: now + 50 * 60_000 });
        }
      }
    }
    return out;
  }

  async listActiveStreams(): Promise<LiveStream[]> {
    const cutoff = new Date(Date.now() - LIVE_STALE_MS).toISOString();
    const { data, error } = await this.sb
      .from('live_streams')
      .select('id, host_id, title, visibility, status, max_viewers, viewer_count, started_at, ended_at, last_heartbeat_at')
      .eq('status', 'live')
      .gte('last_heartbeat_at', cutoff)
      .order('started_at', { ascending: false })
      .limit(24);
    if (error || !data?.length) return [];

    const hostIds = Array.from(new Set(data.map((r: Row) => r.host_id as string)));
    const { data: profs } = await this.sb
      .from('social_profiles')
      .select(LIVE_PROFILE_COLS)
      .in('id', hostIds);
    const profList = (profs || []) as Row[];
    const avatarUrls = await this.signAvatars(profList.map((p) => p.avatar_path));
    const pMap = new Map<string, Row>(profList.map((p) => [p.id, p]));

    const now = Date.now();
    return data
      .map((r: Row): LiveStream => ({
        id: r.id,
        hostId: r.host_id,
        host: mapProfile(pMap.get(r.host_id), r.host_id, avatarUrls),
        title: r.title || '',
        visibility: (r.visibility === 'public' ? 'public' : 'friends') as LiveVisibility,
        status: r.status === 'ended' ? 'ended' : 'live',
        maxViewers: Number(r.max_viewers || MAX_LIVE_VIEWERS),
        viewerCount: Number(r.viewer_count || 0),
        startedAt: ts(r.started_at),
        endedAt: r.ended_at ? ts(r.ended_at) : null,
        lastHeartbeatAt: ts(r.last_heartbeat_at),
      }))
      .filter((s) => isStreamActive(s, now));
  }

  async startStream(input: StartLiveInput): Promise<LiveStream> {
    const title = sanitizeLiveTitle(input.title);
    const maxViewers = Math.max(1, Math.min(20, input.maxViewers || MAX_LIVE_VIEWERS));
    const { data, error } = await this.sb
      .from('live_streams')
      .insert({
        host_id: this.myId,
        title,
        visibility: input.visibility,
        max_viewers: maxViewers,
      })
      .select('id, host_id, title, visibility, status, max_viewers, viewer_count, started_at, ended_at, last_heartbeat_at')
      .single();
    if (error || !data) throw new Error(error?.message || 'Could not start live stream.');

    const { data: prof } = await this.sb
      .from('social_profiles')
      .select(LIVE_PROFILE_COLS)
      .eq('id', this.myId)
      .maybeSingle();
    const avatarUrls = await this.signAvatars([prof?.avatar_path]);

    return {
      id: data.id,
      hostId: data.host_id,
      host: mapProfile(prof, this.myId, avatarUrls),
      title: data.title || '',
      visibility: data.visibility === 'public' ? 'public' : 'friends',
      status: 'live',
      maxViewers: Number(data.max_viewers || MAX_LIVE_VIEWERS),
      viewerCount: 0,
      startedAt: ts(data.started_at),
      endedAt: null,
      lastHeartbeatAt: ts(data.last_heartbeat_at),
    };
  }

  async heartbeatStream(streamId: string, viewerCount: number): Promise<void> {
    await this.sb.rpc('live_heartbeat', { p_stream: streamId, p_viewers: Math.max(0, Math.floor(viewerCount)) });
  }

  async endStream(streamId: string): Promise<void> {
    await this.sb.rpc('live_end', { p_stream: streamId });
  }

  createTransport(cbs: LiveTransportCallbacks): LiveTransport {
    return new LiveP2pTransport(this.sb, cbs);
  }

  subscribeStreams(cb: () => void): () => void {
    const ch = this.sb
      .channel('live-streams-feed')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'live_streams' }, () => cb())
      .subscribe();
    const poll = window.setInterval(() => cb(), 30_000);
    return () => {
      window.clearInterval(poll);
      this.sb.removeChannel(ch).catch(() => undefined);
    };
  }
}
