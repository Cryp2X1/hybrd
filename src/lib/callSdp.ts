// Opus tuning for voice calls. Pure string work so it can be unit-tested without a browser.
// These fmtp values describe what THIS side wants to RECEIVE, so each side applies them to its own offer/answer:
//  - useinbandfec=1   Opus forward error correction: hides lost packets instead of crackling.
//  - stereo=0 / sprop-stereo=0 / maxplaybackrate=48000  mono speech (a phone mic is mono; stereo only wastes bits).
//  - maxaveragebitrate  caps the other side's audio at a sensible speech rate (wideband voice sounds clean at 32 kbps).
//  - usedtx is NOT turned on: silence suppression can make quiet speech choppy, and it saves almost nothing in a 1:1 call.
//  - minptime=10 is kept (what Chrome and Safari already offer).
export const OPUS_MAX_AVG_BITRATE = 32_000;

/** Returns the SDP with the Opus fmtp line set to speech-friendly values. Anything unexpected → the SDP unchanged. */
export function tuneOpus(sdp: string, maxAvgBitrate = OPUS_MAX_AVG_BITRATE): string {
  if (!sdp || !/\r?\nm=audio /.test('\n' + sdp)) return sdp;
  const eol = sdp.includes('\r\n') ? '\r\n' : '\n';
  const lines = sdp.split(/\r?\n/);
  const pts = new Set<string>();
  for (const l of lines) { const m = /^a=rtpmap:(\d+) opus\/48000(?:\/2)?$/i.exec(l); if (m) pts.add(m[1]); }
  if (!pts.size) return sdp;
  const want: Record<string, string> = { useinbandfec: '1', stereo: '0', 'sprop-stereo': '0', maxplaybackrate: '48000', maxaveragebitrate: String(maxAvgBitrate) };
  const out: string[] = [];
  const done = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const f = /^a=fmtp:(\d+) (.*)$/.exec(l);
    if (f && pts.has(f[1])) {
      const kv = new Map<string, string>();
      for (const part of f[2].split(';')) { const t = part.trim(); if (!t) continue; const [k, ...v] = t.split('='); kv.set(k, v.join('=')); }
      for (const [k, v] of Object.entries(want)) kv.set(k, v);
      out.push(`a=fmtp:${f[1]} ${[...kv].map(([k, v]) => (v === '' ? k : `${k}=${v}`)).join(';')}`);
      done.add(f[1]);
      continue;
    }
    out.push(l);
    const r = /^a=rtpmap:(\d+) opus\/48000/i.exec(l);
    // no fmtp line for Opus at all: add one right after the rtpmap line
    if (r && !lines.some((x) => x.startsWith(`a=fmtp:${r[1]} `))) {
      out.push(`a=fmtp:${r[1]} minptime=10;${Object.entries(want).map(([k, v]) => `${k}=${v}`).join(';')}`);
      done.add(r[1]);
    }
  }
  return out.join(eol);
}

/** Opus payload types in an SDP (for tests and the debug panel). */
export function opusFmtp(sdp: string): string[] {
  const pts = [...sdp.matchAll(/^a=rtpmap:(\d+) opus\/48000/gim)].map((m) => m[1]);
  return [...sdp.matchAll(/^a=fmtp:(\d+) (.*)$/gim)].filter((m) => pts.includes(m[1])).map((m) => m[2].replace(/\r$/, ''));
}
