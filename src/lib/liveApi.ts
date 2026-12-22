// Backend contract for HYBRD Social Go Live (shared by liveDemo.ts and liveSupabase.ts).
import type { LiveStream, LiveVisibility } from './live';
import type { LiveTransport, LiveTransportCallbacks } from './liveTransport';

export interface StartLiveInput {
  title: string;
  visibility: LiveVisibility;
  maxViewers?: number;
}

export interface LiveBackend {
  readonly kind: 'demo' | 'live';
  listActiveStreams(): Promise<LiveStream[]>;
  startStream(input: StartLiveInput): Promise<LiveStream>;
  heartbeatStream(streamId: string, viewerCount: number): Promise<void>;
  endStream(streamId: string): Promise<void>;
  createTransport(cbs: LiveTransportCallbacks): LiveTransport;
  subscribeStreams(cb: () => void): () => void;
}
