// Support cases people file from the app: misconduct claims (about a person) and app issues (bugs, crashes, GPS …).
// They land in the staff console (/admin) queues. Pure rules + the live (Supabase RPCs, supabase/schema.sql §ADMIN) and
// on-device demo backends. The database checks everything again (lengths, categories, rate limits, no self-claims).
// Tested in tools/test-admin.ts.
import type { SupabaseClient } from '@supabase/supabase-js';

export type SupportKind = 'misconduct' | 'app_issue';
export type CaseStatus = 'open' | 'in_review' | 'resolved' | 'dismissed';
export interface CategoryInfo { v: string; label: string; sub: string; guideline?: string }

export const MISCONDUCT_CATEGORIES: CategoryInfo[] = [
  { v: 'harassment', label: 'Harassment or bullying', sub: 'Insults, shaming, unwanted repeated contact', guideline: 'respect' },
  { v: 'threats', label: 'Threats or violence', sub: 'Threatening someone or encouraging harm', guideline: 'violence' },
  { v: 'hate', label: 'Hate', sub: 'Attacks on people for who they are', guideline: 'hate' },
  { v: 'sexual', label: 'Sexual misconduct', sub: 'Unwanted sexual messages, images or advances', guideline: 'sexual' },
  { v: 'minor_safety', label: 'A minor’s safety', sub: 'An adult targeting a minor, or a child at risk', guideline: 'minors' },
  { v: 'scam', label: 'Scam or fraud', sub: 'Asking for money, fake offers, phishing', guideline: 'spam' },
  { v: 'impersonation', label: 'Impersonation', sub: 'Pretending to be someone else or a brand', guideline: 'authentic' },
  { v: 'cheating', label: 'Cheating in challenges', sub: 'Faked activities, results or leaderboard entries', guideline: 'authentic' },
  { v: 'privacy', label: 'Sharing private information', sub: 'Posting someone’s address, photos or details without consent', guideline: 'privacy' },
  { v: 'other', label: 'Something else', sub: 'Tell us what happened', guideline: 'respect' },
];
export const APP_ISSUE_CATEGORIES: CategoryInfo[] = [
  { v: 'bug', label: 'Something isn’t working', sub: 'A button, screen or number looks wrong' },
  { v: 'crash', label: 'The app crashed or froze', sub: 'Blank screen, stuck loading, closed by itself' },
  { v: 'gps', label: 'GPS, distance or maps', sub: 'Route, pace or distance looks off' },
  { v: 'sync', label: 'Sync or missing data', sub: 'Workouts or logs didn’t save or sync' },
  { v: 'calls', label: 'Calls', sub: 'Audio, video or connection problems' },
  { v: 'messages', label: 'Messages', sub: 'Not sending, not arriving, notifications' },
  { v: 'account', label: 'Account or sign-in', sub: 'Can’t sign in, email, password' },
  { v: 'performance', label: 'Slow or uses a lot of battery', sub: 'Lag, heat, battery drain' },
  { v: 'suggestion', label: 'Idea or feature request', sub: 'Something that would make HYBRD better' },
  { v: 'other', label: 'Something else', sub: 'Anything not listed' },
];
export const categoriesOf = (k: SupportKind) => (k === 'misconduct' ? MISCONDUCT_CATEGORIES : APP_ISSUE_CATEGORIES);
export const categoryLabel = (k: string, c: string) => (k === 'misconduct' ? MISCONDUCT_CATEGORIES : k === 'app_issue' ? APP_ISSUE_CATEGORIES : []).find((x) => x.v === c)?.label || c;
/** 0 urgent, 1 high, 2 normal. Mirrors support_priority() in SQL. */
export function supportPriority(k: SupportKind, c: string): 0 | 1 | 2 {
  if (k === 'misconduct' && c === 'minor_safety') return 0;
  if (k === 'misconduct' && ['threats', 'sexual', 'harassment', 'hate'].includes(c)) return 1;
  if (k === 'app_issue' && ['crash', 'account'].includes(c)) return 1;
  return 2;
}
export const SUPPORT_LIMITS = { titleMin: 3, titleMax: 120, detailsMin: 10, detailsMax: 2000, perHour: 5, perDay: 20 } as const;
export const CASE_STATUS: Record<CaseStatus, { label: string; sub: string; tone: 'y' | 'info' | 'ok' | 'mut' }> = {
  open: { label: 'Received', sub: 'Waiting for our team', tone: 'y' },
  in_review: { label: 'In review', sub: 'Someone on our team is looking at it', tone: 'info' },
  resolved: { label: 'Resolved', sub: 'We’ve handled it', tone: 'ok' },
  dismissed: { label: 'Closed', sub: 'We reviewed it and closed it', tone: 'mut' },
};

export interface SupportInput { kind: SupportKind; category: string; title: string; details: string; subjectId?: string | null; subjectName?: string; occurredAt?: number | null; context?: Record<string, string | number | boolean> | null }
export function validateSupport(i: Pick<SupportInput, 'kind' | 'category' | 'title' | 'details'>): string | null {
  if (!categoriesOf(i.kind).some((c) => c.v === i.category)) return 'Choose what this is about.';
  const t = i.title.trim(), d = i.details.trim();
  if (t.length < SUPPORT_LIMITS.titleMin || t.length > SUPPORT_LIMITS.titleMax) return 'Add a short title (3 to 120 characters).';
  if (d.length < SUPPORT_LIMITS.detailsMin) return 'Tell us a bit more about what happened (at least 10 characters).';
  if (d.length > SUPPORT_LIMITS.detailsMax) return 'That’s a bit long. Keep it under 2,000 characters.';
  return null;
}
export function supportRateCheck(times: number[], now = Date.now()): string | null {
  if (times.filter((t) => now - t < 86_400_000).length >= SUPPORT_LIMITS.perDay) return 'You’ve sent a lot of reports today. Try again tomorrow.';
  if (times.filter((t) => now - t < 3_600_000).length >= SUPPORT_LIMITS.perHour) return 'You’ve sent a few reports in a short time. Try again in an hour.';
  return null;
}
/** What an app-issue report includes about the device (no personal data, no location). */
export function appContext(o: { build: string; route: string; ua: string; standalone: boolean; online: boolean; theme?: string }): Record<string, string | number | boolean> {
  const ua = o.ua;
  const platform = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Other';
  const browser = /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Other';
  return { build: o.build, platform, browser, installed: o.standalone, online: o.online, screen: o.route.slice(0, 80), ...(o.theme ? { theme: o.theme } : {}) };
}

export interface MyCase { id: string; kind: SupportKind; category: string; title: string; status: CaseStatus; createdAt: number; resolvedAt?: number; reply?: string; subjectName?: string }
export interface SupportBackend { readonly kind: 'demo' | 'live'; submit(i: SupportInput): Promise<string>; mine(): Promise<MyCase[]> }

export function friendlySupportError(e: unknown): string {
  const m = (e as { message?: string })?.message || String(e);
  if (/rate_limit/.test(m)) return 'You’ve sent a few reports in a short time. Please try again later.';
  if (/support_self/.test(m)) return 'You can’t file a claim about yourself.';
  if (/support_title/.test(m)) return 'Add a short title (3 to 120 characters).';
  if (/support_details/.test(m)) return 'Tell us a bit more about what happened (10 to 2,000 characters).';
  if (/function .* does not exist|schema cache|support_submit/.test(m)) return 'Reporting isn’t switched on for this server yet. Please email us instead.';
  if (/fetch|network|offline/i.test(m)) return 'You’re offline. Try again when you’re connected.';
  return m.replace(/^[a-z_]+: /, '');
}

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ts = (s?: string | null) => (s ? Date.parse(s) : undefined);
export const mapMyCase = (c: J): MyCase => ({ id: c.id, kind: c.kind, category: c.category, title: c.title, status: c.status, createdAt: ts(c.created_at) || 0, resolvedAt: ts(c.resolved_at), reply: c.resolution_note || undefined, subjectName: c.subject_name || undefined });

export class SupabaseSupport implements SupportBackend {
  readonly kind = 'live' as const;
  private sb: SupabaseClient;
  constructor(sb: SupabaseClient) { this.sb = sb; }
  async submit(i: SupportInput) {
    const { data, error } = await this.sb.rpc('support_submit', {
      p_kind: i.kind, p_category: i.category, p_title: i.title.trim(), p_details: i.details.trim(), p_subject: i.subjectId || null,
      p_occurred_at: i.occurredAt ? new Date(i.occurredAt).toISOString() : null, p_context: i.context || null,
    });
    if (error) throw new Error(error.message);
    return data as string;
  }
  async mine() { const { data, error } = await this.sb.rpc('support_my_cases'); if (error) throw new Error(error.message); return ((data || []) as J[]).map(mapMyCase); }
}

/** Demo / local mode: cases stay on this device (localStorage), and the demo staff console on the same device can see them. */
export const SUPPORT_DEMO_KEY = 'hybrd:support-demo:v1';
export interface DemoCase extends MyCase { details: string; subjectId?: string | null; occurredAt?: number | null; context?: Record<string, unknown> | null; priority: 0 | 1 | 2 }
export interface KV { get(k: string): string | null; set(k: string, v: string): void }
export const readDemoCases = (kv: KV): DemoCase[] => { try { const v = JSON.parse(kv.get(SUPPORT_DEMO_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
export class DemoSupport implements SupportBackend {
  readonly kind = 'demo' as const;
  private kv: KV;
  private now: () => number;
  constructor(kv: KV, now: () => number = Date.now) { this.kv = kv; this.now = now; }
  async submit(i: SupportInput) {
    const bad = validateSupport(i); if (bad) throw new Error(bad);
    const all = readDemoCases(this.kv);
    const rl = supportRateCheck(all.map((c) => c.createdAt), this.now()); if (rl) throw new Error('rate_limit: ' + rl);
    const id = 'sc-' + this.now().toString(36) + Math.random().toString(36).slice(2, 6);
    all.unshift({ id, kind: i.kind, category: i.category, title: i.title.trim(), details: i.details.trim(), status: 'open', createdAt: this.now(), subjectId: i.subjectId || null, subjectName: i.subjectName, occurredAt: i.occurredAt || null, context: i.context || null, priority: supportPriority(i.kind, i.category) });
    this.kv.set(SUPPORT_DEMO_KEY, JSON.stringify(all.slice(0, 200)));
    return id;
  }
  async mine() { return readDemoCases(this.kv).map(({ id, kind, category, title, status, createdAt, resolvedAt, reply, subjectName }) => ({ id, kind, category, title, status, createdAt, resolvedAt, reply, subjectName })); }
}
export const browserKV: KV = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* full */ } } };
