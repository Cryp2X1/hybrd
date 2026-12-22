// Messages › downloads: turn an allowed item into a file on the person's device.
// iPhone / iPad: the Web Share API with a file opens the share sheet, where "Save Image" / "Save Video" puts it in Photos
// (and "Save to Files" works for anything). Everywhere else (and if sharing isn't available) we use a normal download link.
// Workouts are saved as a PNG card drawn here, so they land in Photos like a picture.
import { fmtTime } from './calc';
import type { Message } from './messages';
import type { WorkoutCard } from './social';

const KM_PER_MI = 1.609344;
const EXT: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/svg+xml': 'svg', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'm4a', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/wave': 'wav', 'audio/x-wav': 'wav' };
const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
/** e.g. hybrd-photo-2026-12-04.jpg, hybrd-workout-tempo-run-5k.png, hybrd-voice-message-2026-12-04.m4a */
export function dlFileName(m: Pick<Message, 'kind' | 'createdAt' | 'workout'>, mime: string): string {
  const day = new Date(m.createdAt || Date.now()).toISOString().slice(0, 10);
  if (m.kind === 'workout') return `hybrd-workout-${slug(m.workout?.title || '') || day}.png`;
  if (m.kind === 'audio') return `hybrd-voice-message-${day}.${EXT[(mime || '').split(';')[0].trim().toLowerCase()] || 'm4a'}`;
  return `hybrd-${m.kind === 'video' ? 'video' : 'photo'}-${day}.${EXT[mime] || (m.kind === 'video' ? 'mp4' : 'jpg')}`;
}
export const isIOS = () => typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

export async function fetchBlob(url: string, mime: string): Promise<Blob> {
  const r = await fetch(url);
  if (!r.ok) throw new Error('Couldn’t download the file. Check your connection and try again.');
  const b = await r.blob();
  return b.type ? b : new Blob([b], { type: mime });
}

/** Can this device open the share sheet with this file (iOS "Save to Photos")? */
export function canShareFile(f: File): boolean {
  try { return isIOS() && typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [f] }); } catch { return false; }
}
export type SaveResult = 'shared' | 'downloaded' | 'cancelled';
/** Must run straight from a tap (share sheets need a user gesture): prepare the File first, then call this in the click handler. */
export async function saveFile(f: File): Promise<SaveResult> {
  if (canShareFile(f)) {
    try { await navigator.share({ files: [f] }); return 'shared'; }
    catch (e) { if ((e as Error)?.name === 'AbortError') return 'cancelled'; /* NotAllowedError etc. → fall back to a download */ }
  }
  const url = URL.createObjectURL(f);
  const a = document.createElement('a');
  a.href = url; a.download = f.name; a.rel = 'noopener'; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}

/** A clean 1080×1350 dark card of a shared workout (same facts as the chat card). */
export async function renderWorkoutPng(w: WorkoutCard, imperial: boolean): Promise<Blob> {
  const W = 1080, H = 1350;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); if (!g) throw new Error('Couldn’t draw the workout.');
  try { await (document as Document & { fonts?: FontFaceSet }).fonts?.ready; } catch { /* ignore */ }
  g.fillStyle = '#0b0b0c'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#f5d000'; g.fillRect(0, 0, W, 14);
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#f5d000'; g.font = '64px Anton, Impact, sans-serif'; g.fillText('HYBRD', 80, 150);
  g.fillStyle = '#9a9aa2'; g.font = '500 30px "JetBrains Mono", monospace'; g.fillText((w.label || 'Workout').toUpperCase(), 80, 250);
  g.fillStyle = '#ffffff'; g.font = '84px Anton, Impact, sans-serif';
  // wrap the title over up to 3 lines
  const words = (w.title || w.label).toUpperCase().split(/\s+/); let line = ''; let y = 350; let lines = 0;
  for (const word of words) {
    const t = line ? `${line} ${word}` : word;
    if (g.measureText(t).width > W - 160 && line) { g.fillText(line, 80, y); y += 96; line = word; if (++lines === 2) break; } else line = t;
  }
  if (line && lines < 3) { g.fillText(line, 80, y); y += 96; }
  g.fillStyle = '#9a9aa2'; g.font = '400 32px Inter, system-ui, sans-serif';
  g.fillText(new Date(w.date).toLocaleDateString(undefined, { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' }), 80, y + 10);
  const cells: [string, string][] = [];
  if (w.distanceM) cells.push(['DISTANCE', `${(w.distanceM / 1000 / (imperial ? KM_PER_MI : 1)).toFixed(2)} ${imperial ? 'mi' : 'km'}`]);
  cells.push(['TIME', fmtTime(w.durationSec)]);
  if (w.paceSecPerKm) cells.push(['PACE', `${fmtTime(Math.round(w.paceSecPerKm * (imperial ? KM_PER_MI : 1)))} /${imperial ? 'mi' : 'km'}`]);
  if (w.kcal) cells.push(['CALORIES (EST.)', `${w.kcal} kcal`]);
  if (typeof w.hybridScore === 'number') cells.push(['HYBRID SCORE', String(w.hybridScore)]);
  const top = Math.max(y + 90, 700);
  cells.slice(0, 4).forEach(([l, v], i) => {
    const x = 80 + (i % 2) * 470, yy = top + Math.floor(i / 2) * 230;
    g.fillStyle = '#17171a'; g.beginPath(); g.roundRect?.(x, yy, 440, 200, 28); if (!g.roundRect) g.rect(x, yy, 440, 200); g.fill();
    g.fillStyle = '#ffffff'; g.font = '600 64px "JetBrains Mono", monospace'; g.fillText(v, x + 36, yy + 110);
    g.fillStyle = '#9a9aa2'; g.font = '500 24px "JetBrains Mono", monospace'; g.fillText(l, x + 36, yy + 160);
  });
  g.fillStyle = '#5c5c63'; g.font = '400 26px Inter, system-ui, sans-serif'; g.fillText('Shared on HYBRD', 80, H - 70);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Couldn’t draw the workout.'))), 'image/png'));
}

/** Voice messages: save the clip that is already playable in the chat (signed URL, blob: or data: URL).
 *  Voice messages aren't part of the photo/video download-approval flow, so participants save them directly. */
export async function saveVoiceMessage(url: string, mime: string, name: string): Promise<SaveResult> {
  if (!url) throw new Error('This voice message isn’t available any more.');
  const blob = await fetchBlob(url, mime || 'audio/mp4');
  const type = blob.type && blob.type !== 'application/octet-stream' ? blob.type : (mime || 'audio/mp4');
  return saveFile(new File([blob], name, { type }));
}
