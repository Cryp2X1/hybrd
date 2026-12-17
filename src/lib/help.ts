// Help Center chat: people start a chat with HYBRD Staff from anywhere in the app. Every chat is a help ticket with its
// own claim number (HYB-000123). LIVE accounts use the help_* RPCs (supabase/schema.sql, HELP CENTER CHAT): the number
// comes from a database sequence, RLS keeps every ticket private to its owner and staff. Local mode keeps a demo copy on
// this device that the staff console demo (VITE_ADMIN_DEMO preview builds) reads and answers.
// Pure rules here mirror the SQL. Tested in tools/test-help.ts and tools/sql/test-help.sql.
import type { SupabaseClient } from '@supabase/supabase-js';

export type HelpStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type HelpTopic = 'account' | 'workouts' | 'gps' | 'nutrition' | 'social' | 'bug' | 'idea' | 'other';
export const HELP_TOPICS: { v: HelpTopic; label: string; icon: string }[] = [
  { v: 'account', label: 'Account & sign-in', icon: 'user' },
  { v: 'workouts', label: 'Workouts', icon: 'train' },
  { v: 'gps', label: 'GPS & recording', icon: 'map' },
  { v: 'nutrition', label: 'Fuel & nutrition', icon: 'fuel' },
  { v: 'social', label: 'Social & messages', icon: 'users' },
  { v: 'bug', label: 'Bug or glitch', icon: 'alert' },
  { v: 'idea', label: 'Idea or feedback', icon: 'bolt' },
  { v: 'other', label: 'Something else', icon: 'help' },
];
export const topicLabel = (t: string) => HELP_TOPICS.find((x) => x.v === t)?.label || 'Something else';
export const HELP_STATUS: Record<HelpStatus, { label: string; sub: string; tone: 'y' | 'info' | 'ok' | 'mut' }> = {
  open: { label: 'Open', sub: 'Waiting for HYBRD Staff', tone: 'y' },
  in_progress: { label: 'In progress', sub: 'HYBRD Staff is on it', tone: 'info' },
  resolved: { label: 'Resolved', sub: 'Reply here if you still need help', tone: 'ok' },
  closed: { label: 'Closed', sub: 'Start a new chat if you need more help', tone: 'mut' },
};
export const HELP_STATUSES: HelpStatus[] = ['open', 'in_progress', 'resolved', 'closed'];
export const HELP_LIMITS = { bodyMin: 2, bodyMax: 2000, subjectMax: 120, perHour: 5, perDay: 20, msgsPer10Min: 30 } as const;

/** HYB-000123. Mirrors the generated column help_tickets.code. */
export const ticketCode = (n: number) => 'HYB-' + (n < 1_000_000 ? String(n).padStart(6, '0') : String(n));
/** "HYB-000123", "hyb123", "#123", "123" → 123. Mirrors help_parse_number(). */
export function parseTicketNumber(q: string | null | undefined): number | null {
  const s = (q || '').trim();
  if (!/^(#|hyb[- ]?)?0*[0-9]{1,12}$/i.test(s)) return null;
  const d = s.replace(/[^0-9]/g, '');
  return d ? Number(d) : null;
}
/** Subject for a new ticket: what they typed, or the first line of the message. Mirrors help_open(). */
export function subjectFrom(subject: string | null | undefined, body: string): string {
  let s = (subject || '').trim();
  if (!s) {
    s = body.trim().split('\n')[0].trim();
    const sentence = s.match(/^(.{10,}?[.!?])(\s|$)/);
    if (sentence && sentence[1].length <= 80) s = sentence[1];
    else if (s.length > 80) { const cut = s.slice(0, 80); const sp = cut.lastIndexOf(' '); s = (sp >= 40 ? cut.slice(0, sp) : cut).replace(/[\s,;:–-]+$/, '') + '…'; }
  }
  if (s.length < 3) s = 'Help request';
  return s.slice(0, HELP_LIMITS.subjectMax);
}
export const topicPriority = (t: HelpTopic): 1 | 2 => (t === 'account' || t === 'bug' ? 1 : 2);
export function validateHelpBody(body: string, first: boolean): string | null {
  const n = body.trim().length;
  if (n < (first ? HELP_LIMITS.bodyMin : 1)) return first ? 'Tell us a little about what you need.' : 'Write a message first.';
  if (n > HELP_LIMITS.bodyMax) return 'That’s a bit long. Keep it under 2,000 characters.';
  return null;
}
export function helpRateCheck(times: number[], now = Date.now()): string | null {
  if (times.filter((t) => now - t < 86_400_000).length >= HELP_LIMITS.perDay) return 'You’ve started a lot of chats today. Keep writing in an open ticket, or try again tomorrow.';
  if (times.filter((t) => now - t < 3_600_000).length >= HELP_LIMITS.perHour) return 'You’ve started a few chats in a short time. Keep writing in an open ticket, or try again in an hour.';
  return null;
}

export interface HelpMessage { id: string; fromStaff: boolean; kind: 'message' | 'status'; body: string; createdAt: number }
export interface MyTicket {
  id: string; number: number; code: string; topic: HelpTopic; subject: string; status: HelpStatus; createdAt: number; lastMessageAt: number;
  resolvedAt?: number; closedAt?: number; unread: boolean; last?: { fromStaff: boolean; body: string } | null;
}
export interface MyThread extends Omit<MyTicket, 'unread' | 'last'> { messages: HelpMessage[] }
export interface HelpOpenInput { topic: HelpTopic; subject?: string; body: string; context?: Record<string, string | number | boolean> | null }
export interface HelpBackend {
  readonly kind: 'demo' | 'live';
  mine(): Promise<MyTicket[]>;
  thread(id: string): Promise<MyThread>;
  open(i: HelpOpenInput): Promise<{ id: string; number: number; code: string }>;
  send(id: string, body: string): Promise<{ reopened: boolean }>;
  markRead(id: string): Promise<void>;
}

/** True when the server doesn't have the Help Center yet (migration not applied). */
export const helpUnavailable = (e: unknown) => /function .*help_|help_[a-z_]+.* does not exist|schema cache|PGRST202|Could not find the function/i.test((e as { message?: string })?.message || String(e));
export function friendlyHelpError(e: unknown): string {
  const m = (e as { message?: string })?.message || String(e);
  if (helpUnavailable(e)) return 'Help chat isn’t switched on for this server yet.';
  if (/rate_limit/.test(m)) return /chats/.test(m) ? 'You’ve started a few chats in a short time. Keep writing in an open ticket, or try again later.' : 'You’re sending messages very fast. Wait a minute and try again.';
  if (/help_closed/.test(m)) return 'This ticket is closed. Start a new chat if you still need help.';
  if (/help_not_found/.test(m)) return 'We couldn’t find that ticket.';
  if (/help_body/.test(m)) return 'Messages can be 1 to 2,000 characters.';
  if (/help_auth|JWT/.test(m)) return 'Sign in to chat with HYBRD Staff.';
  if (/fetch|network|offline/i.test(m)) return 'You’re offline. Try again when you’re connected.';
  return m.replace(/^[a-z_]+: /, '');
}

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ts = (s?: string | null) => (s ? Date.parse(s) : undefined);
export const mapHelpMessage = (m: J): HelpMessage => ({ id: m.id, fromStaff: !!m.from_staff, kind: m.kind === 'status' ? 'status' : 'message', body: m.body || '', createdAt: ts(m.created_at) || 0 });
export const mapMyTicket = (t: J): MyTicket => ({
  id: t.id, number: Number(t.number), code: t.code || ticketCode(Number(t.number)), topic: t.topic, subject: t.subject, status: t.status,
  createdAt: ts(t.created_at) || 0, lastMessageAt: ts(t.last_message_at) || ts(t.created_at) || 0, resolvedAt: ts(t.resolved_at), closedAt: ts(t.closed_at),
  unread: !!t.unread, last: t.last ? { fromStaff: !!t.last.from_staff, body: t.last.body || '' } : null,
});
export const mapMyThread = (t: J): MyThread => { const { unread: _u, last: _l, ...rest } = mapMyTicket(t); return { ...rest, messages: ((t.messages || []) as J[]).map(mapHelpMessage) }; };

export class LiveHelp implements HelpBackend {
  readonly kind = 'live' as const;
  private sb: SupabaseClient;
  constructor(sb: SupabaseClient) { this.sb = sb; }
  private async rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data as T;
  }
  async mine() { return ((await this.rpc<J[]>('help_my_tickets')) || []).map(mapMyTicket); }
  async thread(id: string) { return mapMyThread(await this.rpc<J>('help_ticket_thread', { p_ticket: id })); }
  async open(i: HelpOpenInput) {
    const j = await this.rpc<J>('help_open', { p_subject: i.subject?.trim() || null, p_body: i.body.trim(), p_topic: i.topic, p_context: i.context || null });
    return { id: j.id, number: Number(j.number), code: j.code };
  }
  async send(id: string, body: string) { const j = await this.rpc<J>('help_send', { p_ticket: id, p_body: body.trim() }); return { reopened: !!j?.reopened }; }
  async markRead(id: string) { await this.rpc('help_mark_read', { p_ticket: id }); }
}

// ---------- on-device demo (Local mode) — shared with the staff console demo ----------
export const HELP_DEMO_KEY = 'hybrd:help-demo:v1';
export const HELP_CHANGED_EVENT = 'hybrd:help-changed';
/** The person using this device in Local mode (same id as the staff console demo's "You (this device)"). */
export const DEVICE_USER_ID = 'demo-me';
export interface DemoHelpMessage { id: string; fromStaff: boolean; internal?: boolean; kind: 'message' | 'status'; body: string; createdAt: number; authorId?: string | null }
export interface DemoHelpTicket {
  id: string; number: number; userId: string; topic: HelpTopic; subject: string; status: HelpStatus; priority: 0 | 1 | 2; assigneeId?: string | null;
  context?: Record<string, unknown> | null; createdAt: number; updatedAt: number; lastMessageAt: number; lastUserMessageAt?: number; lastStaffMessageAt?: number;
  userReadAt?: number; staffReadAt?: number; resolvedAt?: number; closedAt?: number; messages: DemoHelpMessage[];
}
export interface HelpDemoState { v: 1; seq: number; seeded?: boolean; tickets: DemoHelpTicket[] }
export interface KV { get(k: string): string | null; set(k: string, v: string): void }
export function readHelpDemo(kv: KV): HelpDemoState {
  try { const v = JSON.parse(kv.get(HELP_DEMO_KEY) || 'null'); if (v?.v === 1 && Array.isArray(v.tickets)) return v as HelpDemoState; } catch { /* corrupt → fresh */ }
  return { v: 1, seq: 0, tickets: [] };
}
export function writeHelpDemo(kv: KV, s: HelpDemoState) {
  kv.set(HELP_DEMO_KEY, JSON.stringify({ ...s, tickets: s.tickets.slice(0, 300) }));
  try { window.dispatchEvent(new Event(HELP_CHANGED_EVENT)); } catch { /* not in a browser (tests) */ }
}
let dseq = 0;
export const demoId = (p: string, now: number) => p + '-' + now.toString(36) + (dseq++).toString(36) + Math.random().toString(36).slice(2, 5);
/** Next ticket number on this device (the database does this with a sequence on live accounts). */
export function nextDemoNumber(s: HelpDemoState) { s.seq = Math.max(s.seq, ...s.tickets.map((t) => t.number), 0) + 1; return s.seq; }
export const demoUnreadForUser = (t: DemoHelpTicket) => !!t.lastStaffMessageAt && t.lastStaffMessageAt > (t.userReadAt || 0);
export const demoUnreadForStaff = (t: DemoHelpTicket) => !!t.lastUserMessageAt && t.lastUserMessageAt > (t.staffReadAt || 0);

export class DemoHelp implements HelpBackend {
  readonly kind = 'demo' as const;
  private kv: KV; private now: () => number; private userId: string;
  constructor(kv: KV, now: () => number = Date.now, userId = DEVICE_USER_ID) { this.kv = kv; this.now = now; this.userId = userId; }
  private mineRaw(s: HelpDemoState) { return s.tickets.filter((t) => t.userId === this.userId); }
  private find(s: HelpDemoState, id: string) { const t = s.tickets.find((x) => x.id === id && x.userId === this.userId); if (!t) throw new Error('help_not_found: ticket not found'); return t; }
  async mine() {
    return this.mineRaw(readHelpDemo(this.kv)).sort((a, b) => b.lastMessageAt - a.lastMessageAt).map((t): MyTicket => {
      const last = [...t.messages].reverse().find((m) => !m.internal && m.kind === 'message');
      return { id: t.id, number: t.number, code: ticketCode(t.number), topic: t.topic, subject: t.subject, status: t.status, createdAt: t.createdAt, lastMessageAt: t.lastMessageAt,
        resolvedAt: t.resolvedAt, closedAt: t.closedAt, unread: demoUnreadForUser(t), last: last ? { fromStaff: last.fromStaff, body: last.body.slice(0, 140) } : null };
    });
  }
  async thread(id: string): Promise<MyThread> {
    const t = this.find(readHelpDemo(this.kv), id);
    return { id: t.id, number: t.number, code: ticketCode(t.number), topic: t.topic, subject: t.subject, status: t.status, createdAt: t.createdAt, lastMessageAt: t.lastMessageAt,
      resolvedAt: t.resolvedAt, closedAt: t.closedAt, messages: t.messages.filter((m) => !m.internal).map(({ id, fromStaff, kind, body, createdAt }) => ({ id, fromStaff, kind, body, createdAt })) };
  }
  async open(i: HelpOpenInput) {
    if (!HELP_TOPICS.some((x) => x.v === i.topic)) throw new Error('help_invalid: topic');
    const bad = validateHelpBody(i.body, true); if (bad) throw new Error('help_body: ' + bad);
    const s = readHelpDemo(this.kv); const now = this.now();
    const rl = helpRateCheck(this.mineRaw(s).map((t) => t.createdAt), now); if (rl) throw new Error('rate_limit: help chats');
    const number = nextDemoNumber(s);
    const t: DemoHelpTicket = { id: demoId('ht', now), number, userId: this.userId, topic: i.topic, subject: subjectFrom(i.subject, i.body), status: 'open', priority: topicPriority(i.topic),
      assigneeId: null, context: i.context || null, createdAt: now, updatedAt: now, lastMessageAt: now, lastUserMessageAt: now, userReadAt: now,
      messages: [{ id: demoId('hm', now), fromStaff: false, kind: 'message', body: i.body.trim(), createdAt: now, authorId: this.userId }] };
    s.tickets.unshift(t); writeHelpDemo(this.kv, s);
    return { id: t.id, number, code: ticketCode(number) };
  }
  async send(id: string, body: string) {
    const s = readHelpDemo(this.kv); const t = this.find(s, id); const now = this.now();
    if (t.status === 'closed') throw new Error('help_closed: this ticket is closed, start a new chat');
    const bad = validateHelpBody(body, false); if (bad) throw new Error('help_body: ' + bad);
    const recent = s.tickets.filter((x) => x.userId === this.userId).flatMap((x) => x.messages).filter((m) => !m.fromStaff && now - m.createdAt < 600_000).length;
    if (recent >= HELP_LIMITS.msgsPer10Min) throw new Error('rate_limit: help messages');
    const reopened = t.status === 'resolved';
    if (reopened) { t.messages.push({ id: demoId('hm', now), fromStaff: false, kind: 'status', body: 'Reopened', createdAt: now, authorId: this.userId }); t.status = 'open'; t.resolvedAt = undefined; }
    t.messages.push({ id: demoId('hm', now), fromStaff: false, kind: 'message', body: body.trim(), createdAt: now, authorId: this.userId });
    t.lastMessageAt = now; t.lastUserMessageAt = now; t.userReadAt = now; t.updatedAt = now;
    writeHelpDemo(this.kv, s);
    return { reopened };
  }
  async markRead(id: string) { const s = readHelpDemo(this.kv); const t = s.tickets.find((x) => x.id === id && x.userId === this.userId); if (t) { t.userReadAt = this.now(); writeHelpDemo(this.kv, s); } }
}
