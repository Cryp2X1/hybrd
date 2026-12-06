// Cross-browser call test: WebKit (the iPhone side) calls Chrome (the Android side) through the real call engine.
// Signaling: a small HTTP relay in this script. Media: a local coturn TURN relay over TCP (this box blocks direct UDP),
// or STUN/host only with XB_NO_TURN=1. Checks that BOTH sides get remote audio + video tracks, that packets arrive,
// and that the remote <video>/<audio> elements actually play (the exact way the call screen attaches them).
// Needs: playwright (any folder, XB_PLAYWRIGHT=/path/to/node_modules/playwright), google-chrome, turnserver.
// Run: XB_PLAYWRIGHT=/workspace/hybrd-calltest/node_modules/playwright/index.mjs node tools/test-calls-xbrowser.mjs
import { build } from 'vite';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { spawn, execSync } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import crypto from 'node:crypto';

const pw = await import(process.env.XB_PLAYWRIGHT || 'playwright');
const MODE = process.env.XB_MODE || 'app'; // 'app' = the app's attach helper, 'legacy' = the pre-fix attach code
const root = new URL('./calls-xbrowser/', import.meta.url).pathname;
const out = '/tmp/hybrd-calls-xbrowser';
await build({ root, base: './', logLevel: 'error', configFile: false, build: { outDir: out, emptyOutDir: true, minify: false } });

// ---------- tiny signaling relay ----------
const log = []; const waiters = new Set();
const srv = createServer(async (req, res) => {
  const u = new URL(req.url || '/', 'http://x');
  if (u.pathname === '/sig') {
    let b = ''; for await (const c of req) b += c;
    log.push({ from: u.searchParams.get('me'), m: JSON.parse(b) });
    for (const w of waiters) w(); waiters.clear();
    res.writeHead(204); res.end(); return;
  }
  if (u.pathname === '/poll') {
    const me = u.searchParams.get('me'); let since = Number(u.searchParams.get('since') || 0);
    const take = () => { const msgs = log.slice(since).filter((x) => x.from !== me).map((x) => x.m); return { msgs, next: log.length }; };
    let r = take();
    if (!r.msgs.length) { await new Promise((ok) => { waiters.add(ok); setTimeout(ok, 5000); }); r = take(); }
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(r)); return;
  }
  try { const p = join(out, u.pathname === '/' ? 'index.html' : u.pathname.replace(/\.\./g, '')); const body = await readFile(p); res.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript' }[extname(p)] || 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, '127.0.0.1');
await new Promise((r) => srv.once('listening', r));
const url = `http://127.0.0.1:${srv.address().port}/`;

let failed = 0;
const check = (name, cond, detail) => { if (!cond) { failed++; console.error('FAIL', name, detail !== undefined ? JSON.stringify(detail) : ''); } else console.log('ok', name); };

// ---------- TURN ----------
let ICE = [{ urls: 'stun:stun.l.google.com:19302' }]; let turn = null;
if (!process.env.XB_NO_TURN) {
  const ip = Object.values(networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal)?.address;
  const TPORT = 35000 + Math.floor(Math.random() * 1000);
  try { execSync('command -v turnserver', { stdio: 'ignore' }); } catch { console.error('turnserver (coturn) not installed: apt install coturn'); process.exit(1); }
  turn = spawn('turnserver', ['-n', `--listening-ip=${ip}`, `--relay-ip=${ip}`, `--listening-port=${TPORT}`, '--use-auth-secret', '--static-auth-secret=hybrd-xb', '--realm=hybrd.test', '--no-tls', '--no-dtls', '--fingerprint', '--no-cli', '--log-file=stdout', '--simple-log', `--min-port=${TPORT + 1}`, `--max-port=${TPORT + 400}`], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const username = `${Math.floor(Date.now() / 1000) + 3600}:xb`;
  const credential = crypto.createHmac('sha1', 'hybrd-xb').update(username).digest('base64');
  ICE = [{ urls: `turn:${ip}:${TPORT}?transport=tcp`, username, credential }];
}

const webkit = await pw.webkit.launch({ headless: true });
const chrome = await pw.chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const pages = {};
async function open(name, browser) {
  const ctx = await browser.newContext(browser === webkit ? { permissions: ['camera', 'microphone'] } : { permissions: ['camera', 'microphone'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { failed++; console.error(name, 'pageerror', e.message); });
  page.on('console', (m) => { if (process.env.XB_VERBOSE || m.type() === 'error') console.log(`[${name}]`, m.text()); });
  await page.goto(url); await page.waitForFunction(() => window.H);
  pages[name] = page; return page;
}

// Page-side world: start an engine, attach remote media like the call screen does, report what plays.
const WORLD = ({ me, ice, mode, relay }) => {
  window.W = {
    me, views: [], els: {},
    async start() {
      const local = await navigator.mediaDevices.getUserMedia({ audio: H.AUDIO, video: { width: 320, height: 240 } });
      this.mic = await H.tuneMic(local);
      this.local = local;
      this.e = new H.CallEngine({ callId: 'xb-call', me, transport: H.httpTransport(me), iceServers: ice, relayOnly: relay, local, maxPeople: H.MAX_CALL_PEOPLE,
        onUpdate: (v) => { this.views = v; this.render(v); }, statsMs: 1000, log: (...a) => console.log('[engine]', ...a.map(String)) });
      this.e.start();
      return { audio: local.getAudioTracks().length, video: local.getVideoTracks().length };
    },
    render(views) {
      for (const p of views) {
        const els = (this.els[p.id] ||= {});
        if (mode === 'legacy') {
          // exactly the pre-fix Call.tsx: <audio> mounted as soon as the peer exists (stream still empty), play() once;
          // <video> mounted once p.cam && there's a video track, srcObject = the same stream, play() once.
          if (!els.a) { const a = document.createElement('audio'); a.autoplay = true; document.body.appendChild(a); a.srcObject = p.stream; a.play().catch((e) => { els.aErr = e.name; }); els.a = a; els.aStream = p.stream; }
          else if (els.aStream !== p.stream) { els.a.srcObject = p.stream; els.aStream = p.stream; els.a.play().catch((e) => { els.aErr = e.name; }); }
          if (p.cam && p.stream.getVideoTracks().length && !els.v) { const v = document.createElement('video'); v.autoplay = true; v.playsInline = true; v.muted = true; document.body.appendChild(v); v.srcObject = p.stream; v.play().catch((e) => { els.vErr = e.name; }); els.v = v; }
        } else {
          if (!els.a) { els.a = document.createElement('audio'); document.body.appendChild(els.a); els.ha = H.attachRemote(els.a, 'audio'); }
          els.ha.update(p.stream);
          if (p.cam && p.stream.getVideoTracks().length && !els.v) { els.v = document.createElement('video'); document.body.appendChild(els.v); els.hv = H.attachRemote(els.v, 'video'); }
          els.hv?.update(p.stream);
        }
      }
    },
    async report() {
      const p = this.views[0]; if (!p) return { peers: 0 };
      const pc = this.e.peers.get(p.id)?.pc;
      const inb = { audio: 0, video: 0, frames: 0 };
      let pair = null;
      if (pc) {
        const st = await pc.getStats(); const by = new Map(); st.forEach((s) => by.set(s.id, s));
        st.forEach((s) => {
          if (s.type === 'inbound-rtp') { inb[s.kind] += s.packetsReceived || 0; if (s.kind === 'video') inb.frames += s.framesDecoded || 0; }
          if (s.type === 'candidate-pair' && s.state === 'succeeded' && (s.nominated || s.selected)) pair = `${by.get(s.localCandidateId)?.candidateType}/${by.get(s.remoteCandidateId)?.candidateType}`;
        });
      }
      const els = this.els[p.id] || {};
      // ---- audio quality facts (echo / doubled sound) ----
      const ps = this.e.peers.get(p.id);
      const senders = pc ? pc.getSenders().map((s) => s.track?.kind || 'none') : [];
      const audioTransceivers = pc ? pc.getTransceivers().filter((x) => x.receiver.track.kind === 'audio').length : 0;
      let prio = null;
      try { const prm = ps?.audio?.getParameters(); prio = prm?.encodings?.[0] ? { priority: prm.encodings[0].priority, networkPriority: prm.encodings[0].networkPriority } : null; } catch { /* */ }
      const allAudioEls = [...document.querySelectorAll('audio')];
      const audio = {
        mic: this.mic, micSettings: this.local.getAudioTracks()[0].getSettings(), contentHint: this.local.getAudioTracks()[0].contentHint,
        localFmtp: H.opusFmtp(pc?.localDescription?.sdp || ''), remoteFmtp: H.opusFmtp(pc?.remoteDescription?.sdp || ''),
        firstCodec: (pc?.localDescription?.sdp.match(/^m=audio .*$/m) || [''])[0].split(' ').slice(3, 4)[0],
        senders, audioTransceivers, prio,
        audioElements: allAudioEls.length, audioPlaying: H.playingAudioCount(), audioHandles: H.audioHandleCount(),
        localAudioOnAnyElement: [...document.querySelectorAll('audio,video')].some((m) => m.srcObject && m.srcObject.getAudioTracks().some((t) => this.local.getAudioTracks().includes(t)) && !m.muted),
        videoElsMuted: [...document.querySelectorAll('video')].filter((m) => m.srcObject).every((m) => m.muted || m.srcObject.getAudioTracks().length === 0),
      };
      const el = (m) => m ? { paused: m.paused, readyState: m.readyState, t: Math.round(m.currentTime * 10) / 10, w: m.videoWidth, tracks: m.srcObject ? m.srcObject.getTracks().map((t) => `${t.kind}:${t.readyState}${t.muted ? ':muted' : ''}`) : [] } : null;
      return {
        conn: p.conn, pc: pc?.connectionState, ice: pc?.iceConnectionState, pair, cam: p.cam,
        stream: p.stream.getTracks().map((t) => `${t.kind}:${t.readyState}${t.muted ? ':muted' : ''}`),
        transceivers: pc?.getTransceivers().map((t) => `${t.mid}:${t.currentDirection}:${t.receiver.track.kind}`),
        inb, audioEl: el(els.a), videoEl: el(els.v), aErr: els.aErr, vErr: els.vErr,
        audio,
        sdpLen: pc?.localDescription?.sdp.length, remoteSdpLen: pc?.remoteDescription?.sdp.length,
      };
    },
    /** Can this browser render ANY camera video here? Headless Linux WebKit can't (not even the local camera). */
    async canRenderVideo() {
      const v = document.createElement('video'); v.muted = true; v.playsInline = true; document.body.appendChild(v);
      v.srcObject = new MediaStream(this.local.getVideoTracks()); v.play().catch(() => undefined);
      await new Promise((r) => setTimeout(r, 1500)); const w = v.videoWidth; v.remove(); return w > 0;
    },
    /** Force an offer collision: both sides restart ICE at the same moment (exercises the explicit rollback). */
    glare() { for (const p of this.e.peers.values()) p.pc.restartIce(); },
    async probe() {
      const p = this.views[0]; const pc = this.e.peers.get(p.id).pc;
      const recv = pc.getTransceivers().map((t) => t.receiver.track);
      const mk = async (name, src, muted = true) => { const v = document.createElement('video'); v.muted = muted; v.playsInline = true; v.autoplay = true; document.body.appendChild(v); v.srcObject = src; let err = 'pending'; await Promise.race([v.play().then(() => { err = null; }, (e) => { err = e.name; }), new Promise((r) => setTimeout(r, 1500))]); return { name, v, err }; };
      const tests = [
        await mk('same stream (both kinds)', p.stream),
        await mk('new MediaStream(video only)', new MediaStream(p.stream.getVideoTracks())),
        await mk('new MediaStream(all tracks)', new MediaStream(p.stream.getTracks())),
        await mk('receiver tracks', new MediaStream(recv)),
        await mk('LOCAL camera (control)', new MediaStream(this.local.getVideoTracks())),
        await mk('remote audio-only, unmuted', new MediaStream(p.stream.getAudioTracks()), false),
      ];
      await new Promise((r) => setTimeout(r, 2500));
      return tests.map(({ name, v, err }) => ({ name, err, paused: v.paused, rs: v.readyState, w: v.videoWidth, t: Math.round(v.currentTime * 10) / 10 }));
    },
    stop() { this.e?.hangup(); this.local?.getTracks().forEach((t) => t.stop()); },
  };
};

async function scenario(label, iosId, androidId) {
  log.length = 0;
  const ios = await open(`ios(${iosId})`, webkit);
  const and = await open(`android(${androidId})`, chrome);
  const relay = !process.env.XB_NO_TURN;
  await ios.evaluate(WORLD, { me: iosId, ice: ICE, mode: MODE, relay });
  await and.evaluate(WORLD, { me: androidId, ice: ICE, mode: MODE, relay });
  const li = await ios.evaluate(() => W.start());
  check(`${label}: WebKit got fake camera + mic`, li.audio === 1 && li.video === 1, li);
  await new Promise((r) => setTimeout(r, 1500)); // caller rings, callee accepts a moment later
  await and.evaluate(() => W.start());
  await new Promise((r) => setTimeout(r, 9000));
  const ri = await ios.evaluate(() => W.report());
  const ra = await and.evaluate(() => W.report());
  console.log(`--- ${label} iOS side (WebKit):`, JSON.stringify(ri));
  console.log(`--- ${label} Android side (Chrome):`, JSON.stringify(ra));
  check(`${label}: both connected`, ri.pc === 'connected' && ra.pc === 'connected', { ios: ri.pc, android: ra.pc });
  check(`${label}: Android receives iOS audio+video packets`, ra.inb?.audio > 20 && ra.inb?.video > 20, ra.inb);
  check(`${label}: iOS receives Android audio+video packets`, ri.inb?.audio > 20 && ri.inb?.video > 20, ri.inb);
  check(`${label}: iOS remote stream has audio + video`, ri.stream?.some((t) => t.startsWith('audio:live')) && ri.stream?.some((t) => t.startsWith('video:live')), ri.stream);
  check(`${label}: iOS remote tracks are live and NOT muted (WebKit rollback bug)`, ri.stream?.includes('audio:live') && ri.stream?.includes('video:live'), ri.stream);
  check(`${label}: iOS remote <audio> is playing (readyState ≥ 2)`, ri.audioEl && !ri.audioEl.paused && ri.audioEl.readyState >= 2 && ri.audioEl.tracks.some((t) => t.startsWith('audio')), ri.audioEl);
  check(`${label}: Android remote <audio> is playing (readyState ≥ 2)`, ra.audioEl && !ra.audioEl.paused && ra.audioEl.readyState >= 2, ra.audioEl);
  // ---- echo / audio quality ----
  for (const [side, r] of [['iOS', ri], ['Android', ra]]) {
    const a = r.audio;
    console.log(`--- ${label} ${side} audio facts:`, JSON.stringify(a));
    check(`${label}: ${side} mic opened with echo cancellation + noise suppression + auto gain ON (or the browser can't report it)`, ['echoCancellation', 'noiseSuppression', 'autoGainControl'].every((k) => a.micSettings[k] !== false), a.micSettings);
    check(`${label}: ${side} mic is mono`, a.micSettings.channelCount === undefined || a.micSettings.channelCount === 1, a.micSettings);
    check(`${label}: ${side} mic hinted as speech`, a.contentHint === 'speech' || a.contentHint === undefined, a.contentHint);
    check(`${label}: ${side} our Opus description: FEC on, mono, bitrate capped`, a.localFmtp.length > 0 && a.localFmtp.every((f) => /useinbandfec=1/.test(f) && /stereo=0/.test(f) && /maxaveragebitrate=32000/.test(f) && !/usedtx=1/.test(f)), a.localFmtp);
    check(`${label}: ${side} accepted the other side's tuned Opus description`, a.remoteFmtp.length > 0 && a.remoteFmtp.every((f) => /useinbandfec=1/.test(f) && /maxaveragebitrate=32000/.test(f)), a.remoteFmtp);
    check(`${label}: ${side} exactly one audio sender and one audio receiver (nothing added twice)`, a.senders.filter((k) => k === 'audio').length === 1 && a.audioTransceivers === 1, { senders: a.senders, audioTransceivers: a.audioTransceivers });
    check(`${label}: ${side} exactly ONE remote audio element playing for the one person on the call`, a.audioPlaying === 1 && a.audioHandles === 1 && a.audioElements === 1, { playing: a.audioPlaying, handles: a.audioHandles, elements: a.audioElements });
    check(`${label}: ${side} my own microphone is not played on any unmuted element`, !a.localAudioOnAnyElement, a);
    check(`${label}: ${side} every <video> with a stream is muted or carries no audio`, a.videoElsMuted, a);
    if (a.prio) check(`${label}: ${side} audio sender priority high`, a.prio.priority === 'high' || a.prio.priority === undefined, a.prio);
  }
  const iosVideoOk = await ios.evaluate(() => W.canRenderVideo());
  const andVideoOk = await and.evaluate(() => W.canRenderVideo());
  const videoCheck = (side, r, canRender) => {
    if (canRender) check(`${label}: ${side} remote <video> is playing with frames`, r.videoEl && !r.videoEl.paused && r.videoEl.w > 0 && r.videoEl.t > 1, r.videoEl);
    else check(`${label}: ${side} remote video track live+unmuted, frames decoded, <video> attached & not paused (this headless browser can't paint any video, not even its own camera)`, r.videoEl && !r.videoEl.paused && r.videoEl.tracks.some((t) => t === 'video:live') && r.inb.frames > 20, { el: r.videoEl, frames: r.inb.frames });
  };
  videoCheck('iOS', ri, iosVideoOk); videoCheck('Android', ra, andVideoOk);
  if (process.env.XB_GLARE !== '0') {
    await ios.evaluate(() => W.glare()); await and.evaluate(() => W.glare());
    await new Promise((r) => setTimeout(r, 6000));
    const g0 = await ios.evaluate(() => W.report());
    await new Promise((r) => setTimeout(r, 2000));
    const gi = await ios.evaluate(() => W.report()); const ga = await and.evaluate(() => W.report());
    console.log(`--- ${label} after forced glare, iOS:`, JSON.stringify({ pc: gi.pc, stream: gi.stream, inb: gi.inb, audioEl: gi.audioEl }));
    check(`${label} glare: still connected both sides`, gi.pc === 'connected' && ga.pc === 'connected', { ios: gi.pc, android: ga.pc });
    check(`${label} glare: iOS remote tracks still live and unmuted`, gi.stream.includes('audio:live') && gi.stream.includes('video:live'), gi.stream);
    // (WebKit restarts its inbound counters after an ICE restart, so compare two samples 2 s apart)
    check(`${label} glare: iOS keeps receiving audio + video`, gi.inb.audio - g0.inb.audio > 40 && gi.inb.video - g0.inb.video > 20 && gi.inb.frames > g0.inb.frames, { t0: g0.inb, t2s: gi.inb });
    check(`${label} glare: iOS remote <audio> still playing`, gi.audioEl && !gi.audioEl.paused && gi.audioEl.readyState >= 2, gi.audioEl);
    check(`${label} glare: still exactly one audio sender/receiver and one playing audio element (iOS)`, gi.audio.senders.filter((k) => k === 'audio').length === 1 && gi.audio.audioTransceivers === 1 && gi.audio.audioPlaying === 1, gi.audio);
    check(`${label} glare: still exactly one audio sender/receiver and one playing audio element (Android)`, ga.audio.senders.filter((k) => k === 'audio').length === 1 && ga.audio.audioTransceivers === 1 && ga.audio.audioPlaying === 1, ga.audio);
    check(`${label} glare: re-negotiated Opus description still tuned (iOS)`, gi.audio.localFmtp.every((f) => /useinbandfec=1/.test(f)), gi.audio.localFmtp);
  }
  await ios.evaluate(() => W.stop()); await and.evaluate(() => W.stop());
  await ios.context().close(); await and.context().close();
}
try {
  await scenario('iOS impolite', 'a-ios', 'b-android');   // isPolite = me > other → iOS yields never
  await scenario('iOS polite', 'z-ios', 'b-android');     // iOS yields on glare (implicit rollback in WebKit)
} finally {
  await webkit.close(); await chrome.close(); srv.close(); turn?.kill();
}
console.log(failed ? `\n${failed} FAILED (mode=${MODE})` : `\nALL PASSED (mode=${MODE})`);
process.exit(failed ? 1 : 0);
