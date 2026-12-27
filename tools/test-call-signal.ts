// Regression checks for the iPhone ⇄ iPhone call connection fix (27 Dec 2026):
// - the private call:<id> signaling channel sets the session token (realtime.setAuth) BEFORE it joins
// - a failed / timed-out join is retried instead of leaving every signal stuck in the queue forever
// - signals sent before the join wait and then leave in order
// - engine: signaling handled in order, early ICE kept, repeated hellos re-send a lost offer / answer
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-call-signal.ts
import { readFileSync } from 'node:fs';
import { SupabaseSignal } from '../src/lib/callsSupabase.ts';

let failed = 0; let passed = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else { passed++; console.log('ok', name); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Status = 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED';
function fakeSb(opts: { token?: string | null; failFirst?: number }) {
  const log: string[] = [];
  const channels: FakeCh[] = [];
  let fails = opts.failFirst || 0;
  class FakeCh {
    topic: string; cfg: unknown; cb: ((s: Status, e?: Error) => void) | null = null; sent: unknown[] = []; removed = false;
    constructor(topic: string, cfg: unknown) { this.topic = topic; this.cfg = cfg; }
    on() { return this; }
    subscribe(cb: (s: Status, e?: Error) => void) {
      this.cb = cb; log.push('subscribe');
      setTimeout(() => { if (this.removed) return; if (fails > 0) { fails--; cb('CHANNEL_ERROR', new Error('Unauthorized')); } else cb('SUBSCRIBED'); }, 5);
      return this;
    }
    async send(m: unknown) { this.sent.push(m); log.push('send'); return 'ok'; }
  }
  const sb = {
    auth: { getSession: async () => { log.push('getSession'); return { data: { session: opts.token === null ? null : { access_token: opts.token || 'jwt-user' } } }; } },
    realtime: { setAuth: async (t?: string) => { log.push('setAuth:' + (t || 'none')); } },
    channel: (topic: string, cfg: unknown) => { const c = new FakeCh(topic, cfg); channels.push(c); log.push('channel'); return c; },
    removeChannel: async (c: FakeCh) => { c.removed = true; log.push('remove'); },
  };
  return { sb: sb as never, log, channels };
}
const sig = (t: string, n = 0) => ({ v: 1, call: 'c1', from: 'a', sid: 's', t, n }) as never;

// 1. auth before join
{
  const f = fakeSb({});
  const s = new SupabaseSignal(f.sb, 'c1');
  await s.send(sig('hello'));
  await s.send(sig('offer'));
  await sleep(60);
  const iAuth = f.log.indexOf('setAuth:jwt-user');
  const iSub = f.log.indexOf('subscribe');
  check('private call channel: session token set with realtime.setAuth before subscribe', iAuth >= 0 && iSub > iAuth, f.log);
  check('private call channel: joined as private', (f.channels[0]?.cfg as { config?: { private?: boolean } })?.config?.private === true);
  const sent = f.channels[0].sent.map((m) => (m as { payload: { t: string } }).payload.t);
  check('signals queued before SUBSCRIBED are flushed in order', JSON.stringify(sent) === JSON.stringify(['hello', 'offer']), sent);
  s.close();
}

// 2. failed join retried
{
  const f = fakeSb({ failFirst: 2 });
  const s = new SupabaseSignal(f.sb, 'c1');
  await s.send(sig('offer'));
  await sleep(2600);
  check('CHANNEL_ERROR join is retried until SUBSCRIBED', f.channels.length === 3 && f.channels[0].removed && f.channels[1].removed, f.channels.length);
  check('queued offer delivered after the retry succeeds', f.channels[2]?.sent.length === 1, f.channels[2]?.sent.length);
  check('setAuth repeated before each retry', f.log.filter((x) => x === 'setAuth:jwt-user').length === 3, f.log);
  // drop after joined → re-open
  f.channels[2].cb?.('CLOSED');
  await sleep(800);
  check('channel closed mid-call is re-opened', f.channels.length === 4, f.channels.length);
  s.close();
  const n = f.channels.length;
  await sleep(1200);
  check('no retry after close', f.channels.length === n, f.channels.length);
}

// 3. engine + backend source guards
{
  const eng = readFileSync(new URL('../src/lib/callEngine.ts', import.meta.url), 'utf8');
  const sb = readFileSync(new URL('../src/lib/callsSupabase.ts', import.meta.url), 'utf8');
  check('engine handles signaling one message at a time, in order', /this\.chain = this\.chain\.then\(\(\) => this\.handle\(raw\)\)/.test(eng));
  check('engine keeps ICE candidates that arrive before the peer exists', /if \(!p && m\.t === 'ice'\)/.test(eng) && /earlyIce/.test(eng) && /p\.pendingIce\.push\(x\.c\)/.test(eng));
  check('engine still queues ICE until the remote description is set', /if \(!p\.pc\.remoteDescription\) \{ p\.pendingIce\.push\(c\); return; \}/.test(eng));
  check('engine re-sends offer / answer when a known peer says hello again', /else if \(m\.t === 'hello'\) \{[\s\S]*resendNegotiation\(p\)/.test(eng) && /have-local-offer/.test(eng) && /re-sending our answer/.test(eng));
  check('failed participant lookup does not create an empty allow-list', /if \(error \|\| !data \|\| !data\.length\)/.test(sb));
  check('retry backoff is bounded', SupabaseSignal.retryDelay(1) === 500 && SupabaseSignal.retryDelay(99) === 4000);
}

console.log(failed ? `\n${failed} FAILED, ${passed} passed` : `\nALL ${passed} CALL SIGNAL CHECKS PASSED`);
process.exit(failed ? 1 : 0);
