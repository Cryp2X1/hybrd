// Calls LIVE backend (Supabase). The database decides who may call whom (call_* functions in supabase/schema.sql ›
// CALLS) and keeps the call log; Realtime delivers rings and state changes; WebRTC signaling (offers / answers / ICE)
// goes over Realtime Broadcast on a private channel "call:<call id>" that only the call's participants may join.
// Media itself is peer-to-peer (DTLS-SRTP), or through your TURN relay when one is configured.
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { canCall, friendlyCallError, hasTurn, type CallCheck, type CallHistoryItem, type CallKind, type CallStatus, type Signal } from './calls';
import { CallEngine, type SignalTransport } from './callEngine';
import { getIceServers } from './callIce';
import { callLog } from './callDiag';
import type { CallBackend, CallEvent, CallMedia, ConnectOpts, PeerCallState, StartResult } from './callsApi';
import type { SupabaseDm } from './messagesSupabase';
import { MAX_CALL_PEOPLE } from './calls';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ts = (s?: string | null) => (s ? Date.parse(s) : 0);

/** Realtime Broadcast transport for one call (private channel; RLS on realtime.messages lets only participants in).
 *  - The user's session token is set on the Realtime socket (setAuth) BEFORE the private channel joins, so the join
 *    carries the signed-in role that the call_broadcast_* policies require (same fix as Go Live, Dec 2026).
 *  - Nothing is sent until the channel is SUBSCRIBED; messages wait in a queue.
 *  - A failed / timed-out / dropped join is retried with backoff while the call lasts (it used to stay silent forever,
 *    with every offer, answer and ICE candidate stuck in the queue). A channel that closes after it was joined
 *    (socket reconnect) is re-opened too; the engine's hello / offer repeats then recover any lost messages.
 *  - Sends are chained so messages leave in the order they were queued (offer before its ICE candidates). */
export class SupabaseSignal implements SignalTransport {
  private ch: RealtimeChannel | null = null;
  private cbs = new Set<(m: unknown) => void>();
  private queue: Signal[] = [];
  private ready = false;
  private closed = false;
  private opening = false;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private sb: SupabaseClient;
  private callId: string;
  /** ms before retry number n (1-based); capped */
  static retryDelay(n: number) { return Math.min(4000, 500 * Math.max(1, n)); }
  constructor(sb: SupabaseClient, callId: string) {
    this.sb = sb;
    this.callId = callId;
    void this.open();
  }
  private async ensureAuth() {
    try {
      const { data } = await this.sb.auth.getSession();
      const token = data?.session?.access_token;
      if (token) await this.sb.realtime.setAuth(token);
      else await this.sb.realtime.setAuth();
    } catch { await this.sb.realtime.setAuth().catch(() => undefined); }
  }
  private async open() {
    if (this.closed || this.opening) return;
    this.opening = true;
    try {
      await this.ensureAuth();
      if (this.closed) return;
      const ch = this.sb.channel(`call:${this.callId}`, { config: { private: true, broadcast: { self: false, ack: false } } })
        .on('broadcast', { event: 'sig' }, ({ payload }) => { for (const f of this.cbs) f(payload); });
      this.ch = ch;
      ch.subscribe((status, err) => {
        if (this.closed || this.ch !== ch) return;
        if (status === 'SUBSCRIBED') {
          this.attempt = 0;
          this.ready = true;
          callLog('signal channel joined', `call:${this.callId}`);
          void this.flush();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          this.ready = false;
          this.ch = null;
          callLog('signal channel', status, err ? String((err as Error).message || err) : '');
          this.sb.removeChannel(ch).catch(() => undefined);
          this.scheduleRetry();
        }
      });
    } catch (e) {
      callLog('signal channel open failed', e);
      this.scheduleRetry();
    } finally { this.opening = false; }
  }
  private scheduleRetry() {
    if (this.closed || this.retryTimer) return;
    this.attempt++;
    const ms = SupabaseSignal.retryDelay(this.attempt);
    this.retryTimer = setTimeout(() => { this.retryTimer = null; void this.open(); }, ms);
  }
  private flush() {
    const pending = this.queue.splice(0);
    for (const m of pending) void this.deliver(m);
  }
  private deliver(m: Signal) {
    this.chain = this.chain.then(async () => {
      const ch = this.ch;
      if (this.closed) return;
      if (!this.ready || !ch) { if (this.queue.length < 200) this.queue.push(m); return; }
      try {
        const r = await ch.send({ type: 'broadcast', event: 'sig', payload: m });
        if (r !== 'ok') callLog('signal send', r, m.t);
      } catch (e) { callLog('signal send failed', m.t, e); }
    });
    return this.chain;
  }
  async send(m: Signal) {
    if (this.closed) return;
    if (!this.ready) { if (this.queue.length < 200) this.queue.push(m); return; }
    await this.deliver(m);
  }
  on(cb: (m: unknown) => void) { this.cbs.add(cb); return () => { this.cbs.delete(cb); }; }
  close() {
    this.closed = true;
    this.ready = false;
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    this.cbs.clear();
    this.queue.length = 0;
    const ch = this.ch; this.ch = null;
    if (ch) this.sb.removeChannel(ch).catch(() => undefined);
  }
}

export class SupabaseCalls implements CallBackend {
  readonly kind = 'live' as const;
  readonly myId: string;
  private sb: SupabaseClient;
  private dm: SupabaseDm;
  private subs = new Set<(e: CallEvent) => void>();
  private participants = new Map<string, Set<string>>();
  constructor(sb: SupabaseClient, myId: string, dm: SupabaseDm) { this.sb = sb; this.myId = myId; this.dm = dm; }
  private async rpc<T = unknown>(fn: string, args?: Row): Promise<T> {
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) { const e = new Error(error.message); (e as Error & { friendly?: string }).friendly = friendlyCallError(error); throw e; }
    return data as T;
  }
  private emit(e: CallEvent) { for (const f of this.subs) { try { f(e); } catch { /* ignore */ } } }

  async check(conversationId: string): Promise<CallCheck> {
    const c = await this.dm.conversation(conversationId);
    if (!c) return { ok: false, reason: 'not_member', msg: 'This chat isn’t available.' };
    if (c.blocked) return { ok: false, reason: 'blocked', msg: 'You can’t call this account.' };
    // Everything else (their settings, under-18, Do not disturb) is decided by the server when the call starts.
    return canCall({ me: this.myId, kind: c.kind, myState: c.me.state, request: c.request, others: c.others.filter((o) => o.state === 'active').map((o) => o.userId), graph: { requests: [], friends: [], blocks: [] }, theirWho: Object.fromEntries(c.others.map((o) => [o.userId, 'everyone' as const])), online: navigator.onLine });
  }
  async start(conversationId: string, kind: CallKind): Promise<StartResult> {
    const r = await this.rpc<Row>('call_start', { p_conv: conversationId, p_kind: kind });
    return { callId: r.id, status: r.status, ringing: r.ringing || [] };
  }
  async answer(callId: string) { await this.rpc('call_answer', { p_call: callId }); }
  async decline(callId: string, busy = false) { await this.rpc('call_decline', { p_call: callId, p_busy: busy }); }
  async leave(callId: string, reason: 'hangup' | 'timeout' | 'failed') { await this.rpc('call_leave', { p_call: callId, p_reason: reason }); }
  async heartbeat(callId: string) { return (await this.rpc<string | null>('call_heartbeat', { p_call: callId }).catch(() => null)) as CallStatus | null; }
  private async loadParticipants(callId: string): Promise<Set<string> | undefined> {
    const { data, error } = await this.sb.from('call_participants').select('user_id, state').eq('call_id', callId);
    // A failed lookup must not become an EMPTY allow-list (that would silently drop every offer / answer / ICE).
    // Leave it unset instead: the private channel already admits only this call's participants.
    if (error || !data || !data.length) { callLog('participants lookup failed; not filtering signals', error?.message || ''); this.participants.delete(callId); return undefined; }
    const set = new Set<string>(data.map((r: Row) => r.user_id as string));
    this.participants.set(callId, set);
    return set;
  }
  async connect(callId: string, o: ConnectOpts): Promise<CallMedia> {
    await this.loadParticipants(callId);
    const ice = await getIceServers(this.sb);
    const e = new CallEngine({
      callId, me: this.myId, transport: new SupabaseSignal(this.sb, callId), iceServers: ice, relayOnly: !!o.relayOnly && hasTurn(ice), local: o.local, maxPeople: MAX_CALL_PEOPLE,
      allowed: () => this.participants.get(callId), onUpdate: o.onUpdate, onPeerLeft: o.onPeerLeft,
      log: (...a) => callLog(...a),
    });
    return e;
  }
  subscribe(cb: (e: CallEvent) => void): () => void {
    this.subs.add(cb);
    const seen = new Set<string>();
    const incoming = async () => {
      const rows = (await this.rpc<Row[]>('call_incoming').catch(() => [])) || [];
      for (const r of rows) {
        if (seen.has(r.call_id)) continue; seen.add(r.call_id);
        this.emit({ type: 'incoming', invite: { callId: r.call_id, conversationId: r.conversation_id, kind: r.kind, callerId: r.caller_id, at: ts(r.created_at), group: !!r.is_group } });
      }
    };
    const ch = this.sb.channel(`calls:${this.myId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'call_participants' }, (p) => {
        const r = (p.new || {}) as Row;
        if (!r.call_id) return;
        if (r.user_id === this.myId && r.state === 'ringing') { void incoming(); return; }
        if (r.user_id !== this.myId) {
          this.participants.get(r.call_id)?.add(r.user_id);
          this.emit({ type: 'peer', callId: r.call_id, userId: r.user_id, state: r.state as PeerCallState });
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'calls' }, (p) => {
        const r = p.new as Row; if (!r?.id) return;
        this.emit({ type: 'status', callId: r.id, status: r.status });
        if (r.status !== 'ringing' && r.status !== 'active') this.emit({ type: 'history' });
      })
      .subscribe();
    // fallback when Realtime isn't enabled yet (or the socket dropped): look for rings every 12 s while the app is open
    void incoming();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void incoming(); }, 12_000);
    const vis = () => { if (document.visibilityState === 'visible') void incoming(); };
    document.addEventListener('visibilitychange', vis);
    return () => { this.subs.delete(cb); window.clearInterval(t); document.removeEventListener('visibilitychange', vis); this.sb.removeChannel(ch).catch(() => undefined); };
  }
  async history(): Promise<CallHistoryItem[]> {
    const rows = (await this.rpc<Row[]>('call_history', { p_limit: 60 }).catch(() => [])) || [];
    return rows.map((r) => ({
      id: r.call_id, conversationId: r.conversation_id, kind: r.kind, status: r.status, callerId: r.caller_id || '', at: ts(r.created_at),
      durationSec: r.answered_at && r.ended_at ? Math.max(0, Math.round((ts(r.ended_at) - ts(r.answered_at)) / 1000)) : 0,
      peers: r.peers || [], group: !!r.is_group, title: r.title || undefined,
    }));
  }
  async hide(callId: string) { await this.rpc('call_hide', { p_call: callId }); this.emit({ type: 'history' }); }
  async hasRelay() { return hasTurn(await getIceServers(this.sb)); }
}
