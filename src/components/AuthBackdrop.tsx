import { useEffect, useRef, useState } from 'react';

/**
 * Looping, muted background clip behind the signed-out sign-in / sign-up / forgot / reset screens.
 * - Decorative only (aria-hidden); never takes focus or clicks.
 * - Poster-only when the person asks for reduced motion or has Data Saver on; the clip is never fetched then.
 * - If the clip fails to load, or the browser refuses to autoplay it (iOS Low Power Mode), the poster stays and the video is hidden.
 * - muted + playsinline are set as real DOM attributes (React does not always write `muted`), which iOS Safari needs to autoplay.
 * - The mp4 lives in public/media and is NOT in the service-worker precache (see vite.config.ts); it streams from the network.
 */
const BASE = import.meta.env.BASE_URL;
export const AUTH_BG_VIDEO = `${BASE}media/auth-bg.mp4`;
export const AUTH_BG_POSTER = `${BASE}media/auth-bg-poster.jpg`;

function saveData(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return !!c?.saveData;
}

function useReducedMotion(): boolean {
  const [r, setR] = useState(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const m = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setR(m.matches);
    m.addEventListener?.('change', on);
    return () => m.removeEventListener?.('change', on);
  }, []);
  return r;
}

export default function AuthBackdrop() {
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  const still = reduced || failed || saveData();

  useEffect(() => {
    const v = ref.current;
    if (!v || still) return;
    v.muted = true; v.defaultMuted = true; v.playsInline = true;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
    const go = () => { v.play().catch(() => { /* autoplay refused (e.g. Low Power Mode): the poster stays */ }); };
    go();
    // Retry once the first real touch happens, which unlocks autoplay on some strict browsers.
    const unlock = () => { if (v.paused) go(); };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    document.addEventListener('visibilitychange', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); document.removeEventListener('visibilitychange', unlock); };
  }, [still]);

  return (
    <div className={'auth-bg' + (playing ? ' is-playing' : '')} aria-hidden="true" data-testid="auth-bg" style={{ backgroundImage: `url(${AUTH_BG_POSTER})` }}>
      {!still && (
        <video
          ref={ref}
          className="auth-bg-video"
          src={AUTH_BG_VIDEO}
          poster={AUTH_BG_POSTER}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          tabIndex={-1}
          disablePictureInPicture
          disableRemotePlayback
          onPlaying={() => setPlaying(true)}
          onError={() => setFailed(true)}
        />
      )}
      <div className="auth-bg-shade" />
    </div>
  );
}
