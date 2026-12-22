// Video thumbnail helpers for Messages (and shared video probing).
// Pure math/formatting helpers at the top have zero DOM dependencies so tools/test-video-thumbs.ts can test them in Node.

export const VIDEO_THUMB_MAX_EDGE = 640;
export const VIDEO_THUMB_QUALITY = 0.82;
export const VIDEO_THUMB_MIME = 'image/jpeg';

/** Fit a video's natural dimensions inside maxEdge while preserving aspect ratio (never upscaling). */
export function fitThumbSize(w: number, h: number, maxEdge = VIDEO_THUMB_MAX_EDGE): { w: number; h: number } {
  const edge = Math.max(1, Math.round(maxEdge));
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return { w: edge, h: Math.max(1, Math.round((edge * 9) / 16)) };
  }
  const longest = Math.max(w, h);
  if (longest <= edge) return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
  const s = edge / longest;
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** Pick an early timestamp (in seconds) that avoids black 0.0s fade-in frames without buffering deep into the file. */
export function pickSeekTime(duration?: number): number {
  if (!duration || !Number.isFinite(duration) || duration <= 0) return 0.1;
  if (duration < 0.4) return Math.max(0, Math.round(duration * 25) / 100);
  return Math.min(0.5, Math.max(0.1, Math.round(duration * 10) / 100));
}

/** Secondary seek time if the first captured frame turned out mostly black. */
export function pickFallbackSeekTime(duration?: number): number {
  if (!duration || !Number.isFinite(duration) || duration <= 0.6) return 0.35;
  return Math.min(1.5, Math.max(0.5, Math.round((duration / 3) * 100) / 100));
}

/** Format seconds into a compact badge string like "0:07" or "1:24". Empty string if invalid/zero. */
export function fmtVideoDuration(seconds?: number): string {
  if (seconds === undefined || seconds === null || !Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.max(1, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Append #t=0.1 so browsers decode an early poster frame for legacy videos that lack a stored thumbnail. */
export function videoPosterUrlWithFragment(url: string): string {
  if (!url) return '';
  if (url.includes('#')) return url;
  return `${url}#t=0.1`;
}

/** Infer image MIME type from a storage path or filename (defaults to image/jpeg). */
export function posterMimeFromPath(path?: string): string {
  if (!path) return VIDEO_THUMB_MIME;
  const clean = path.split('?')[0].split('#')[0].toLowerCase();
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.png')) return 'image/png';
  return VIDEO_THUMB_MIME;
}

/** Return a balanced CSS aspect-ratio string for chat video bubbles (clamped between 9:16 and 16:9). */
export function clampBubbleAspect(w?: number, h?: number): string {
  if (!w || !h || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return '4 / 5';
  const ratio = w / h;
  const minR = 9 / 16;
  const maxR = 16 / 9;
  if (ratio < minR) return '9 / 16';
  if (ratio > maxR) return '16 / 9';
  return `${Math.round(w)} / ${Math.round(h)}`;
}

/** Detect an all-black or undecoded transparent frame from RGBA pixel bytes. */
export function isMostlyBlackFrame(rgba: Uint8ClampedArray): boolean {
  if (!rgba.length) return true;
  let sum = 0;
  let maxCh = 0;
  let count = 0;
  const step = Math.max(4, Math.floor(rgba.length / (4 * 256)) * 4);
  for (let i = 0; i + 3 < rgba.length; i += step) {
    const a = rgba[i + 3];
    if (a === 0) continue;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    sum += lum;
    if (r > maxCh) maxCh = r;
    if (g > maxCh) maxCh = g;
    if (b > maxCh) maxCh = b;
    count++;
  }
  if (count === 0) return true;
  return sum / count < 8 && maxCh < 18;
}

// ---------- Browser-side thumbnail extraction (iOS Safari .MOV + Android + Desktop) ----------

export interface ExtractedVideoFrame {
  blob: Blob;
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
  thumbW: number;
  thumbH: number;
  duration?: number;
}

function waitEvent(el: HTMLMediaElement, ev: string, ms: number): Promise<void> {
  return new Promise<void>((res, rej) => {
    const t = window.setTimeout(() => { cleanup(); rej(new Error(`timeout:${ev}`)); }, ms);
    const ok = () => { cleanup(); res(); };
    const bad = () => { cleanup(); rej(new Error('decode')); };
    const cleanup = () => { window.clearTimeout(t); el.removeEventListener(ev, ok); el.removeEventListener('error', bad); };
    el.addEventListener(ev, ok);
    el.addEventListener('error', bad);
  });
}

async function waitDecodedFrame(v: HTMLVideoElement, ms: number): Promise<void> {
  if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) return;
  const rvfc = (v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback;
  if (typeof rvfc === 'function') {
    await new Promise<void>((res) => {
      let done = false;
      const finish = () => { if (!done) { done = true; window.clearTimeout(t); res(); } };
      const t = window.setTimeout(finish, ms);
      try { rvfc.call(v, finish); } catch { finish(); }
    });
    return;
  }
  await Promise.race([
    waitEvent(v, 'loadeddata', ms).catch(() => {}),
    waitEvent(v, 'timeupdate', ms).catch(() => {}),
    new Promise<void>((res) => window.setTimeout(res, Math.min(ms, 350))),
  ]);
}

function sampleCanvasBlack(c: HTMLCanvasElement): boolean {
  try {
    const s = document.createElement('canvas');
    s.width = 32; s.height = 32;
    const x = s.getContext('2d', { willReadFrequently: true });
    if (!x) return false;
    x.drawImage(c, 0, 0, 32, 32);
    const data = x.getImageData(0, 0, 32, 32).data;
    return isMostlyBlackFrame(data);
  } catch {
    return false;
  }
}

export function canvasToJpegBlob(c: HTMLCanvasElement, quality = VIDEO_THUMB_QUALITY): Promise<Blob> {
  return new Promise<Blob>((res, rej) => {
    c.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode video thumbnail'))), VIDEO_THUMB_MIME, quality);
  });
}

/**
 * Decode an early non-black video frame into a crisp JPEG thumbnail.
 * Works reliably on iOS Safari (.MOV / H.264 / HEVC), Android Chrome, and desktop browsers by:
 * - attaching an offscreen muted+playsInline <video> to the DOM (required by WebKit to decode frames),
 * - calling v.load() and waiting for metadata + seeked/loadeddata,
 * - falling back to a brief silent play()/pause() when WebKit stalls before painting a frame,
 * - retrying a slightly later timestamp if the first frame is pure black,
 * - always detaching and revoking object URLs in finally.
 */
export async function extractVideoFrame(
  blob: Blob,
  opts: { maxEdge?: number; quality?: number; timeoutMs?: number } = {},
): Promise<ExtractedVideoFrame> {
  const maxEdge = opts.maxEdge ?? VIDEO_THUMB_MAX_EDGE;
  const quality = opts.quality ?? VIDEO_THUMB_QUALITY;
  const timeoutMs = opts.timeoutMs ?? 12_000;

  const v = document.createElement('video');
  v.muted = true;
  v.defaultMuted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.setAttribute('muted', '');
  v.setAttribute('playsinline', '');
  v.setAttribute('webkit-playsinline', '');
  v.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;opacity:0.001;pointer-events:none;';

  const url = URL.createObjectURL(blob);
  const host = document.body || document.documentElement;
  host?.appendChild(v);

  const drawFrame = (w: number, h: number): HTMLCanvasElement => {
    const dim = fitThumbSize(w, h, maxEdge);
    const c = document.createElement('canvas');
    c.width = dim.w;
    c.height = dim.h;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('no canvas');
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, dim.w, dim.h);
    ctx.drawImage(v, 0, 0, dim.w, dim.h);
    return c;
  };

  const seekAndDecode = async (targetSec: number): Promise<void> => {
    const seekWait = waitEvent(v, 'seeked', Math.min(timeoutMs, 5000)).catch(() => {});
    try { v.currentTime = targetSec; } catch { /* ignore */ }
    await seekWait;
    if (v.readyState < 2 || !v.videoWidth) {
      // iOS Safari often refuses to decode a frame on an unplayed <video> until play() is called once.
      try {
        await v.play();
        await waitDecodedFrame(v, 2500);
      } catch {
        await waitDecodedFrame(v, 2500);
      } finally {
        try { v.pause(); } catch { /* ignore */ }
      }
    }
  };

  try {
    v.src = url;
    v.load();
    await waitEvent(v, 'loadedmetadata', timeoutMs);

    let d = v.duration;
    if (!Number.isFinite(d)) {
      // MediaRecorder WebM files sometimes report Infinity duration until seeking past the end.
      try {
        v.currentTime = 1e7;
        await waitEvent(v, 'seeked', 4000).catch(() => {});
        d = v.duration;
      } catch { /* ignore */ }
    }

    const firstAt = pickSeekTime(d);
    await seekAndDecode(firstAt);

    let w = v.videoWidth;
    let h = v.videoHeight;
    if (!w || !h) {
      // One more silent play nudge in case dimensions only populate after first frame paint on iOS.
      try {
        await v.play();
        await waitDecodedFrame(v, 2500);
      } catch { /* ignore */ } finally {
        try { v.pause(); } catch { /* ignore */ }
      }
      w = v.videoWidth;
      h = v.videoHeight;
    }
    if (!w || !h) throw new Error('no frame');

    let canvas = drawFrame(w, h);
    if (sampleCanvasBlack(canvas) && Number.isFinite(d) && d > 0.6) {
      const retryAt = pickFallbackSeekTime(d);
      if (Math.abs(retryAt - firstAt) > 0.05) {
        await seekAndDecode(retryAt);
        const retryCanvas = drawFrame(w, h);
        if (!sampleCanvasBlack(retryCanvas)) canvas = retryCanvas;
      }
    }

    const thumbBlob = await canvasToJpegBlob(canvas, quality);
    return {
      blob: thumbBlob,
      canvas,
      w,
      h,
      thumbW: canvas.width,
      thumbH: canvas.height,
      duration: Number.isFinite(d) && d > 0 ? d : undefined,
    };
  } finally {
    try { v.pause(); } catch { /* ignore */ }
    v.removeAttribute('src');
    try { v.load(); } catch { /* ignore */ }
    v.remove();
    URL.revokeObjectURL(url);
  }
}
