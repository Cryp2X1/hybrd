// Cross-browser harness for tools/test-calls-xbrowser.mjs: the real call engine in two different browsers
// (WebKit = "iPhone", Chrome = "Android"), signaling over a tiny HTTP relay served by the test script.
import { CallEngine } from '../../src/lib/callEngine';
import type { SignalTransport } from '../../src/lib/callEngine';
import { attachRemote, audioHandleCount, playingAudioCount } from '../../src/lib/callPlayback';
import { AUDIO, describeMic, tuneMic } from '../../src/lib/callMedia';
import { opusFmtp } from '../../src/lib/callSdp';
import { MAX_CALL_PEOPLE, type Signal } from '../../src/lib/calls';

function httpTransport(me: string): SignalTransport {
  const cbs = new Set<(m: unknown) => void>();
  let closed = false; let since = 0;
  const loop = async () => {
    while (!closed) {
      try {
        const r = await fetch(`/poll?me=${me}&since=${since}`);
        const { msgs, next } = await r.json();
        since = next;
        for (const m of msgs) for (const f of cbs) f(m);
      } catch { await new Promise((r) => setTimeout(r, 200)); }
    }
  };
  void loop();
  return {
    send: (m: Signal) => { void fetch(`/sig?me=${me}`, { method: 'POST', body: JSON.stringify(m) }); },
    on: (cb) => { cbs.add(cb); return () => cbs.delete(cb); },
    close: () => { closed = true; cbs.clear(); },
  };
}
(window as unknown as Record<string, unknown>).H = { CallEngine, httpTransport, MAX_CALL_PEOPLE, attachRemote, AUDIO, describeMic, tuneMic, opusFmtp, audioHandleCount, playingAudioCount };
