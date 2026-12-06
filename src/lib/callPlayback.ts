// Remote call media playback that also works on iPhone/iPad (Safari and the Home Screen app).
// - <video>: playsinline + webkit-playsinline + autoplay, muted (the sound plays through the separate <audio>), and only
//   the remote VIDEO track in its srcObject. <audio>: never muted, only the remote AUDIO track.
// - srcObject is (re)assigned only when the set of remote tracks changes, never per render, so playback isn't reset.
// - Autoplay is not trusted: play() is called after every change, when a track unmutes, when the page comes back to
//   the foreground, and on a 2 s watchdog while the element is paused. If the browser refuses (NotAllowedError), or it
//   stays paused, the element is marked "blocked" and the call screen shows "Tap to turn on sound and video", whose tap
//   calls play() inside the user gesture (resumeAllRemote).
import { callLog } from './callDiag';

export type PlayState = 'idle' | 'waiting' | 'playing' | 'blocked' | 'error';
export interface RemoteHandle {
  readonly kind: 'audio' | 'video';
  readonly el: HTMLMediaElement;
  state: PlayState;
  update(stream: MediaStream | null | undefined): void;
  resume(): void;
  dispose(): void;
}
const handles = new Set<RemoteHandle>();
const subs = new Set<() => void>();
let version = 0;
const notify = () => { version++; for (const f of subs) f(); };
export const playbackVersion = () => version;
export function onPlayback(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }
export const remoteHandles = () => [...handles];
export const anyBlocked = () => [...handles].some((h) => h.state === 'blocked');
/** Remote audio elements that are producing sound right now. For N people on the call this must be exactly N: two elements
 *  playing the same person double the sound (an echo-like "phasing"). Shown in ?calldebug=1 and checked by the tests. */
export const playingAudioCount = () => [...handles].filter((h) => h.kind === 'audio' && h.el.srcObject && !h.el.paused && !h.el.muted).length;
export const audioHandleCount = () => [...handles].filter((h) => h.kind === 'audio' && h.el.srcObject).length;
/** Must run inside a tap/click handler: play() is called synchronously, which is what iOS needs. */
export function resumeAllRemote() { for (const h of handles) h.resume(); }

let globalHooks = false;
function hookGlobal() {
  if (globalHooks || typeof document === 'undefined') return;
  globalHooks = true;
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') for (const h of handles) (h as Impl).kick('visible'); });
  // any tap anywhere is a user gesture: use it to un-block playback (cheap no-op when everything plays)
  const gesture = () => { if (anyBlocked()) resumeAllRemote(); };
  document.addEventListener('touchend', gesture, { passive: true, capture: true });
  document.addEventListener('click', gesture, { capture: true });
}

interface Impl extends RemoteHandle { kick(why: string): void; release(): void }

export function attachRemote(el: HTMLMediaElement, kind: 'audio' | 'video', label: string = kind): RemoteHandle {
  hookGlobal();
  el.autoplay = true; el.setAttribute('autoplay', '');
  if (kind === 'video') {
    const v = el as HTMLVideoElement;
    v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
    v.muted = true; v.defaultMuted = true; v.setAttribute('muted', '');
  } else {
    el.muted = false; el.defaultMuted = false; el.removeAttribute('muted');
  }
  let key = '';
  let tracks: MediaStreamTrack[] = [];
  let pausedTicks = 0;
  let disposed = false;
  const set = (s: PlayState, why?: string) => { if (h.state !== s) { h.state = s; callLog(`${label} ${kind}: ${s}${why ? ` (${why})` : ''}`); notify(); } };
  const live = () => tracks.some((t) => t.readyState === 'live');
  const tryPlay = (why: string) => {
    if (disposed || !el.srcObject || !live()) return;
    if (!el.paused && el.readyState >= 2) { set('playing'); return; }
    let p: Promise<void> | undefined;
    try { p = el.play(); } catch (e) { set('error', String(e)); return; }
    if (h.state !== 'playing' && h.state !== 'blocked') set('waiting', why);
    p?.then(() => { if (!el.paused) { pausedTicks = 0; set('playing'); } }).catch((e: DOMException) => {
      if (e?.name === 'NotAllowedError') set('blocked', 'browser needs a tap');
      else if (e?.name === 'AbortError') { /* a newer srcObject/play replaced this one */ }
      else set('error', `${e?.name || 'Error'}: ${e?.message || ''}`);
    });
  };
  const onUnmute = () => tryPlay('track unmuted');
  const evs: [string, () => void][] = [
    ['playing', () => { pausedTicks = 0; set('playing'); }],
    ['loadedmetadata', () => tryPlay('metadata')],
    ['canplay', () => tryPlay('canplay')],
    ['pause', () => { if (!disposed && live()) window.setTimeout(() => tryPlay('paused by the system'), 250); }],
    ['stalled', () => tryPlay('stalled')],
  ];
  for (const [n, f] of evs) el.addEventListener(n, f);
  const watchdog = window.setInterval(() => {
    if (disposed || !el.srcObject || !live()) return;
    if (el.paused) {
      pausedTicks++;
      // still paused after a few tries: iOS wants a tap (e.g. after an interruption or a Low Power Mode refusal)
      if (pausedTicks >= 3 && h.state !== 'blocked') set('blocked', 'still paused');
      else tryPlay('watchdog');
    } else if (el.readyState >= 2) { pausedTicks = 0; if (h.state !== 'playing') set('playing'); }
  }, 2000);
  const h: Impl = {
    kind, el, state: 'idle',
    update(stream) {
      const next = stream ? (kind === 'audio' ? stream.getAudioTracks() : stream.getVideoTracks()) : [];
      const k = next.map((t) => t.id).join(',');
      if (k !== key) {
        for (const t of tracks) t.removeEventListener('unmute', onUnmute);
        tracks = next; key = k;
        for (const t of tracks) t.addEventListener('unmute', onUnmute);
        // exactly one element may output a person's voice: if another audio element already has one of these tracks, it lets go
        if (kind === 'audio') for (const o of handles) {
          if (o === h || o.kind !== 'audio' || !o.el.srcObject) continue;
          const mine = new Set(tracks.map((x) => x.id));
          if ((o.el.srcObject as MediaStream).getAudioTracks().some((x) => mine.has(x.id))) { callLog(`${label} audio: another element had this voice — released it`); (o as Impl).release(); }
        }
        el.srcObject = tracks.length ? new MediaStream(tracks) : null;
        callLog(`${label} ${kind}: attached ${tracks.map((t) => `${t.kind}:${t.readyState}${t.muted ? ':muted' : ''}`).join(' ') || 'nothing'}`);
        if (!tracks.length) set('idle');
        tryPlay('tracks changed');
      } else if (el.paused) tryPlay('update');
    },
    resume() {
      if (disposed || !el.srcObject) return;
      if (kind === 'audio') el.muted = false;
      try { void el.play().then(() => { pausedTicks = 0; set('playing'); }).catch((e: DOMException) => set(e?.name === 'NotAllowedError' ? 'blocked' : 'error', e?.name)); } catch { /* ignore */ }
    },
    kick: tryPlay,
    release() { for (const x of tracks) x.removeEventListener('unmute', onUnmute); tracks = []; key = ''; try { el.pause(); } catch { /* ignore */ } el.srcObject = null; set('idle'); },
    dispose() {
      disposed = true; window.clearInterval(watchdog);
      for (const [n, f] of evs) el.removeEventListener(n, f);
      for (const t of tracks) t.removeEventListener('unmute', onUnmute);
      handles.delete(h); notify();
    },
  };
  handles.add(h); notify();
  return h;
}
