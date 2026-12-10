// Train › Meditation audio: a synthesized singing-bowl bell (Web Audio, no recordings) and optional voice guidance
// (Web Speech API). iOS Safari only allows both after a tap, so the player calls unlockMeditationAudio() in Start.
let ctx: AudioContext | null = null;

function ac(): AudioContext | null {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    if (!ctx) ctx = new AC();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  } catch { return null; }
}

/** Call inside the Start / Resume tap. Primes audio and speech so later bells and cues are allowed on iOS. */
export function unlockMeditationAudio(voice: boolean) {
  const c = ac();
  if (c) { try { const o = c.createOscillator(), g = c.createGain(); g.gain.value = 0.0001; o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + 0.02); } catch { /* ignore */ } }
  // Let bells mix with music the person is already playing (Safari 16.4+ Audio Session API).
  try { const as = (navigator as unknown as { audioSession?: { type: string } }).audioSession; if (as && as.type !== 'transient') as.type = 'transient'; } catch { /* ignore */ }
  if (voice && speechOk()) { try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch { /* ignore */ } }
}

/** A soft singing-bowl strike: a few inharmonic partials with long exponential decays. strikes = 1 (interval) or 3 (end). */
export function bell(strikes = 1, volume = 0.22) {
  const c = ac(); if (!c) return;
  const base = 220; // A3: warm, not piercing on phone speakers
  const partials: [number, number, number][] = [[1, 1, 7], [2.76, 0.5, 5], [5.4, 0.25, 3.2], [8.93, 0.12, 2]];
  for (let k = 0; k < strikes; k++) {
    const t0 = c.currentTime + 0.03 + k * 3.2;
    const master = c.createGain(); master.gain.value = volume; master.connect(c.destination);
    for (const [ratio, amp, decay] of partials) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(base * ratio, t0);
      o.detune.setValueAtTime((ratio * 7) % 5 - 2.5, t0); // tiny beating, like a real bowl
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(amp, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
      o.connect(g).connect(master); o.start(t0); o.stop(t0 + decay + 0.05);
    }
  }
}

export const speechOk = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
let voicePick: SpeechSynthesisVoice | null | undefined;
function pickVoice(): SpeechSynthesisVoice | null {
  if (voicePick !== undefined && voicePick) return voicePick;
  try {
    const vs = speechSynthesis.getVoices().filter((v) => /^en(-|_|$)/i.test(v.lang));
    const pref = [/samantha/i, /ava/i, /allison/i, /google us english/i, /serena/i, /karen/i, /moira/i, /daniel/i];
    voicePick = pref.map((r) => vs.find((v) => r.test(v.name))).find(Boolean) || vs.find((v) => v.localService) || vs[0] || null;
  } catch { voicePick = null; }
  return voicePick;
}
/** Speak a cue calmly. Cancels anything still being spoken so cues never pile up after a pause or a slow device. */
export function speak(text: string) {
  if (!speechOk()) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
    u.rate = 0.88; u.pitch = 0.95; u.volume = 1;
    speechSynthesis.speak(u);
  } catch { /* ignore */ }
}
export function stopSpeaking() { try { if (speechOk()) speechSynthesis.cancel(); } catch { /* ignore */ } }
export function vibrateSoft(p: number | number[]) { try { if ('vibrate' in navigator) navigator.vibrate(p); } catch { /* not supported (iOS) */ } }
