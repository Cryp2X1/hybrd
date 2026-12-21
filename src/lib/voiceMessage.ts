// Voice messages for HYBRD DMs & group chats — pure helpers (Node-testable) + browser audio helpers.
// Cross-device codec strategy:
// 1. Prefer audio/mp4 (AAC-LC) when MediaRecorder supports it — plays natively on iOS Safari, Android Chrome, and Mac Chrome.
// 2. Fall back to audio/webm;codecs=opus / audio/webm (Android Chrome & Desktop Chrome; plays on iOS 17.4+ Safari and Chrome).
// 3. Fall back to audio/ogg;codecs=opus / audio/ogg (Firefox).

export const VOICE_MAX_SECONDS = 120;
export const VOICE_MIN_SECONDS = 0.5;
export const VOICE_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const VOICE_PEAKS_COUNT = 32;
export const VOICE_SPEEDS = [1, 1.5, 2] as const;
export type VoiceSpeed = (typeof VOICE_SPEEDS)[number];

export const VOICE_ALLOWED_MIMES = [
  'audio/mp4',
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/aac',
  'audio/wav',
] as const;

export const VOICE_MIME_PREFERENCE = [
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
] as const;

/** Strip codec parameters (e.g. "audio/mp4;codecs=mp4a.40.2" -> "audio/mp4") for Storage & DB validation. */
export function stripMimeParams(mime: string | null | undefined): string {
  return (mime || '').split(';')[0].trim().toLowerCase();
}

/** Pick the best supported MediaRecorder MIME type for cross-device playback. */
export function pickVoiceMime(isTypeSupported?: (mime: string) => boolean): string {
  const check =
    isTypeSupported ??
    (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? (t: string) => MediaRecorder.isTypeSupported(t)
      : null);
  if (!check) return '';
  for (const candidate of VOICE_MIME_PREFERENCE) {
    try {
      if (check(candidate)) return candidate;
    } catch {
      // ignore browser quirks
    }
  }
  return '';
}

/** File extension for a voice message MIME type. */
export function voiceExtension(mime: string): string {
  switch (stripMimeParams(mime)) {
    case 'audio/mp4':
    case 'audio/x-m4a':
      return 'm4a';
    case 'audio/webm':
      return 'webm';
    case 'audio/ogg':
      return 'ogg';
    case 'audio/mpeg':
      return 'mp3';
    case 'audio/aac':
      return 'aac';
    case 'audio/wav':
    case 'audio/x-wav':
      return 'wav';
    default:
      return 'bin';
  }
}

/** Format seconds as M:SS (e.g. 0 -> "0:00", 18 -> "0:18", 120 -> "2:00"). */
export function formatVoiceDuration(seconds: number | null | undefined): string {
  const s = typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

/** Thread list & reply preview label for an audio message. */
export function voicePreviewLabel(durationSec?: number): string {
  if (typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0) {
    return `Voice message · ${formatVoiceDuration(Math.round(durationSec))}`;
  }
  return 'Voice message';
}

/** Resample & normalize raw amplitude samples into compact integer bar heights in [10, 100]. */
export function normalizePeaks(raw: number[], targetCount = VOICE_PEAKS_COUNT): number[] {
  const count = Math.max(4, Math.min(64, Math.round(targetCount)));
  const clean = raw.filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0);
  if (!clean.length) return Array.from({ length: count }, () => 24);

  const buckets: number[] = [];
  if (clean.length <= count) {
    for (let i = 0; i < count; i++) {
      const idx = Math.min(clean.length - 1, Math.floor((i * clean.length) / count));
      buckets.push(clean[idx]);
    }
  } else {
    const step = clean.length / count;
    for (let i = 0; i < count; i++) {
      const start = Math.floor(i * step);
      const end = Math.max(start + 1, Math.floor((i + 1) * step));
      let peak = 0;
      for (let j = start; j < end && j < clean.length; j++) {
        if (clean[j] > peak) peak = clean[j];
      }
      buckets.push(peak);
    }
  }

  const max = Math.max(...buckets, 0.001);
  return buckets.map((v) => Math.max(10, Math.min(100, Math.round((v / max) * 90 + 10))));
}

/** Deterministic organic waveform fallback when a message has no stored peaks. */
export function fallbackPeaks(seed: string, count = VOICE_PEAKS_COUNT): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    const u = ((h >>> 0) % 1000) / 1000;
    const env = Math.sin(((i + 0.5) / count) * Math.PI);
    out.push(Math.max(14, Math.min(96, Math.round(16 + (0.35 + 0.65 * env) * u * 78))));
  }
  return out;
}

/** Cycle playback speed: 1x -> 1.5x -> 2x -> 1x. */
export function nextVoiceSpeed(current: number): VoiceSpeed {
  const idx = VOICE_SPEEDS.indexOf(current as VoiceSpeed);
  return VOICE_SPEEDS[(idx + 1) % VOICE_SPEEDS.length];
}

/** Format speed pill label ("1x", "1.5x", "2x"). */
export function formatVoiceSpeed(speed: VoiceSpeed): string {
  return `${speed}x`;
}

/** Validate a recorded voice message before upload/send. */
export function validateVoiceBlob(info: { type: string; size: number; duration: number }): string | null {
  const base = stripMimeParams(info.type);
  if (!base || !(VOICE_ALLOWED_MIMES as readonly string[]).includes(base)) {
    return 'This audio format isn’t supported. Try recording again.';
  }
  if (!Number.isFinite(info.size) || info.size <= 0) {
    return 'Recording was empty. Try again.';
  }
  if (info.size > VOICE_MAX_BYTES) {
    return `Voice messages can be up to ${Math.round(VOICE_MAX_BYTES / (1024 * 1024))} MB.`;
  }
  if (!Number.isFinite(info.duration) || info.duration < VOICE_MIN_SECONDS) {
    return 'Recording was too short. Hold or speak a little longer.';
  }
  if (info.duration > VOICE_MAX_SECONDS + 1) {
    return `Voice messages can be up to ${VOICE_MAX_SECONDS / 60} minutes.`;
  }
  return null;
}

/** Map browser microphone / MediaRecorder errors to clear, friendly inline copy. */
export function friendlyMicError(err: unknown): string {
  const name = (err as { name?: string })?.name || '';
  const msg = ((err as { message?: string })?.message || '').toLowerCase();
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || /denied|permission/.test(msg)) {
    return 'Microphone access was blocked. Allow microphone access in your browser settings and try again.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || /no.*microphone|not found/.test(msg)) {
    return 'No microphone was found on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || /in use|busy/.test(msg)) {
    return 'Your microphone is busy in another app. Close it and try again.';
  }
  if (name === 'NotSupportedError' || /mediarecorder|not supported/.test(msg)) {
    return 'Voice recording isn’t supported in this browser.';
  }
  if (/secure|https/.test(msg)) {
    return 'Voice recording requires a secure (HTTPS) connection.';
  }
  return 'Couldn’t start recording. Check your microphone and try again.';
}

// ---------- single-active playback coordinator ----------
let activePlayback: { id: string; pause: () => void } | null = null;

export function claimVoicePlayback(id: string, pause: () => void): void {
  if (activePlayback && activePlayback.id !== id) {
    try {
      activePlayback.pause();
    } catch {
      // ignore
    }
  }
  activePlayback = { id, pause };
}

export function releaseVoicePlayback(id: string): void {
  if (activePlayback?.id === id) activePlayback = null;
}

// ---------- demo mode synthesized WAV audio (real playable audio, tiny footprint) ----------
const demoUrlCache = new Map<string, string>();

/** Generate a tiny 8 kHz mono 8-bit PCM WAV blob with a gentle warm hum/cadence for demo voice messages. */
export function synthesizeDemoVoiceWav(durationSec: number, baseFreq = 220): Blob {
  const sampleRate = 8000;
  const clamped = Math.max(1, Math.min(30, Math.round(durationSec)));
  const numSamples = sampleRate * clamped;
  const buf = new ArrayBuffer(44 + numSamples);
  const v = new DataView(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  v.setUint32(4, 36 + numSamples, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  v.setUint32(16, 16, true); // PCM chunk size
  v.setUint16(20, 1, true); // PCM format
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate, true); // byte rate
  v.setUint16(32, 1, true); // block align
  v.setUint16(34, 8, true); // bits per sample
  writeStr(36, 'data');
  v.setUint32(40, numSamples, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const phrase = 0.5 + 0.5 * Math.sin(t * 2.6) * Math.sin(t * 0.9 + 0.4);
    const fade = Math.min(1, t * 8, (clamped - t) * 8);
    const tone =
      0.55 * Math.sin(2 * Math.PI * baseFreq * t) +
      0.3 * Math.sin(2 * Math.PI * baseFreq * 1.5 * t) +
      0.15 * Math.sin(2 * Math.PI * baseFreq * 2 * t);
    const sample = Math.max(-1, Math.min(1, tone * phrase * fade * 0.18));
    v.setUint8(44 + i, Math.round(128 + sample * 127));
  }
  return new Blob([buf], { type: 'audio/wav' });
}

/** Resolve a "demo:voice:<seconds>:<freq>" URL to a cached object URL. */
export function resolveDemoVoiceUrl(url: string): string {
  if (!url.startsWith('demo:voice:')) return url;
  const cached = demoUrlCache.get(url);
  if (cached) return cached;
  const parts = url.split(':');
  const sec = Number(parts[2]) || 12;
  const freq = Number(parts[3]) || 220;
  const objUrl = URL.createObjectURL(synthesizeDemoVoiceWav(sec, freq));
  demoUrlCache.set(url, objUrl);
  return objUrl;
}
