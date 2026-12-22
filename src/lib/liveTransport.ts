// Provider-agnostic transport interface for HYBRD Social Go Live.
// Today's implementation is $0 P2P WebRTC over Supabase Realtime (liveP2pTransport.ts).
// Later, swapping in a scalable SFU/streaming provider (LiveKit, Cloudflare Stream, Mux)
// only requires implementing LiveTransport — zero UI rewrites.
import type { PublicProfile } from './social';
import type {
  LiveComment,
  LiveConnectionState,
  LiveReaction,
  LiveReactionEmoji,
  LiveViewerInfo,
} from './live';

export type LiveTransportKind = 'p2p-webrtc' | 'demo' | 'sfu';

export interface LiveTransportCallbacks {
  onConnectionState(state: LiveConnectionState, detail?: string): void;
  onRemoteStream(stream: MediaStream | null): void;
  onViewerCount(count: number, viewers: LiveViewerInfo[]): void;
  onComment(comment: LiveComment): void;
  onReaction(reaction: LiveReaction): void;
  onKicked(reason?: string): void;
  onStreamEnded(reason?: string): void;
}

export interface StartBroadcastOptions {
  streamId: string;
  localStream: MediaStream;
  maxViewers: number;
  me: PublicProfile;
}

export interface JoinStreamOptions {
  streamId: string;
  hostId: string;
  me: PublicProfile;
}

export interface LiveTransport {
  readonly kind: LiveTransportKind;
  startBroadcast(opts: StartBroadcastOptions): Promise<void>;
  joinStream(opts: JoinStreamOptions): Promise<void>;
  leaveStream(): Promise<void>;
  flipCamera(nextStream: MediaStream): Promise<void>;
  toggleMute(muted: boolean): void;
  kickViewer(viewerId: string): Promise<void>;
  muteViewerChat(viewerId: string, muted: boolean): Promise<void>;
  sendComment(text: string): Promise<void>;
  sendReaction(emoji: LiveReactionEmoji): Promise<void>;
}
