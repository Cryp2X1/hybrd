import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

/**
 * Looping, muted background clips (Build 2026.12.09-pagebg).
 * - LoopBackdrop: the shared core, used by the signed-out screens (AuthBackdrop) and the section pages (PageBackdrop).
 * - Decorative only (aria-hidden); never takes focus or clicks.
 * - Poster only when the person asks for reduced motion or has Data Saver on; the clip is never fetched then.
 * - If the clip fails to load, or the browser refuses to autoplay it (iOS Low Power Mode), the poster stays and the video is hidden.
 * - muted + playsinline are real DOM attributes (React does not always write `muted`), which iOS Safari needs to autoplay.
 * - Paused while the tab is hidden. On unmount the src is dropped and load() called, so the browser frees the decoder
 *   and stops any download (one clip at a time on phones).
 * - Clips live in public/media and are NOT in the service-worker precache (vite.config.ts globIgnores media/**).
 */
const BASE = import.meta.env.BASE_URL;

export type Section = 'home' | 'social' | 'record' | 'train' | 'fuel';
export const SECTIONS: Section[] = ['home', 'social', 'record', 'train', 'fuel'];
export const sectionVideo = (s: Section) => `${BASE}media/bg-${s}.mp4`;
export const sectionPoster = (s: Section) => `${BASE}media/bg-${s}.jpg`;

/** Which section owns a pathname (top-level section pages only; sub-pages stay plain). */
export function sectionFor(pathname: string): Section | null {
  const p = pathname.replace(/\/+$/, '') || '/';
  if (p === '/') return 'home';
  if (p === '/social') return 'social';
  if (p === '/record') return 'record';
  if (p === '/train') return 'train';
  if (p === '/fuel') return 'fuel';
  return null;
}

function saveData(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return !!c?.saveData;
}

export function useReducedMotion(): boolean {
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

// A page can switch its backdrop off while it shows something that must not have video behind it (Record's map).
const offReasons = new Set<string>();
const subs = new Set<() => void>();
export function setBackdropOff(reason: string, off: boolean) {
  const had = offReasons.has(reason);
  if (off === had) return;
  if (off) offReasons.add(reason); else offReasons.delete(reason);
  subs.forEach((f) => f());
}
export function useBackdropOff(): boolean {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => offReasons.size > 0, () => false);
}

export function LoopBackdrop({ src, poster, className, testid }: { src: string; poster: string; className: string; testid: string }) {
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
    const go = () => { if (document.visibilityState === 'hidden') return; v.play().catch(() => { /* autoplay refused (e.g. Low Power Mode): the poster stays */ }); };
    go();
    // Retry on the first real touch (unlocks autoplay on some strict browsers); pause while the tab is hidden.
    const unlock = () => { if (v.paused) go(); };
    const vis = () => { if (document.visibilityState === 'hidden') v.pause(); else go(); };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    document.addEventListener('visibilitychange', vis);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      document.removeEventListener('visibilitychange', vis);
      // Leaving the page: stop and release the clip so only one video is ever decoding.
      v.pause(); v.removeAttribute('src'); try { v.load(); } catch { /* ignore */ }
    };
  }, [still, src]);

  return (
    <div className={className + (playing ? ' is-playing' : '')} aria-hidden="true" data-testid={testid} style={{ backgroundImage: `url(${poster})` }}>
      {!still && (
        <video
          ref={ref}
          className={className + '-video'}
          src={src}
          poster={poster}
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
      <div className={className + '-shade'} />
    </div>
  );
}

/** Section background, mounted once in the app shell. Keyed by section so each route loads only its own clip. */
export default function PageBackdrop({ section }: { section: Section }) {
  return <LoopBackdrop key={section} src={sectionVideo(section)} poster={sectionPoster(section)} className="page-bg" testid={`page-bg-${section}`} />;
}
