// Staff console backends. LIVE: a separate Supabase client (its own session key, so signing in to the console never
// signs anyone in or out of the HYBRD app on the same browser) calling the admin_* RPCs. Only the public anon key is
// used; the database decides who is staff. DEMO (Local mode only — never on a build that has a backend): see ./demo.
import type { SupabaseClient } from '@supabase/supabase-js';
import { mapInsights, type AudienceInsights, type InsightRange } from '../lib/insights';
import { getBackendConfig } from '../lib/config';
import {
  mapCaseDetail, mapCaseRow, mapDashboard, mapLog, mapStaff, mapUserDetail, mapUserRow,
  type AppealRow, type CaseDetail, type CaseFilter, type CaseRow, type CaseStatus, type CaseStore, type Dashboard, type EnforceInput, type LogEntry, type Me, type StaffMember,
  type Person, type StaffRole, type UserDetail, type UserFilter, type UserRow,
  mapHelpCounts, mapHelpDetail, mapHelpRow, type HelpCounts, type HelpQuery, type HelpTicketDetail, type HelpTicketRow,
} from './core';
import type { HelpStatus } from '../lib/help';
import type { GuidelineId } from '../lib/safety';
import {
  mapRiskAct, mapRiskCase, mapRiskCounts, mapRiskQueue, mapRiskSettings, riskSettingsToServer,
  type RiskActInput, type RiskActResult, type RiskCase, type RiskCounts, type RiskFilter, type RiskQueue, type RiskSettings,
} from './riskCore';
import { mapDraft, mapLockFail, mapStatus, mapUnlock, type Draft, type DraftResult, type LockFail, type LockStatus, type UnlockResult } from './codeCore';

/** Owner-only Code section: the lock (its own username + password) and draft edits. The database checks every call. */
export interface CodeBackend {
  status(token?: string | null): Promise<LockStatus>;
  /** First-time setup by an owner; also unlocks. */
  setup(username: string, password: string): Promise<UnlockResult>;
  unlock(username: string, password: string): Promise<UnlockResult>;
  relock(token: string): Promise<void>;
  change(token: string, username: string, password: string, newUsername: string, newPassword: string): Promise<{ ok: true } | LockFail>;
  drafts(token: string): Promise<Draft[]>;
  draft(token: string, id: string): Promise<Draft & { content: string }>;
  /** Saves a draft revision (never the live site). Needs the lock username + password again. */
  save(token: string, username: string, password: string, i: { path: string; content: string; baseSha: string | null; baseBuild: string | null; note?: string }): Promise<DraftResult>;
  revert(token: string, username: string, password: string, id: string): Promise<DraftResult>;
}

export interface AdminBackend {
  readonly kind: 'demo' | 'live';
  readonly code: CodeBackend;
  /** The staff member for the saved session, or null when signed out. Throws not_staff when the session isn't staff. */
  restore(): Promise<Me | null>;
  signIn(email: string, password: string, remember: boolean): Promise<Me>;
  signOut(): Promise<void>;
  sendReset(email: string): Promise<void>;
  whoami(): Promise<Me>;
  dashboard(): Promise<Dashboard>;
  cases(f: CaseFilter): Promise<CaseRow[]>;
  caseDetail(store: CaseStore, id: string): Promise<CaseDetail>;
  updateCase(store: CaseStore, id: string, patch: { status?: CaseStatus; assignee?: string | null; reply?: string }): Promise<void>;
  addNote(store: CaseStore, id: string, body: string): Promise<void>;
  /** Content reports: remove the reported post / comment / story / activity / message (existing mod_act). */
  removeContent(store: 'social' | 'messages', reportId: string, guideline: GuidelineId, note: string, internal?: string): Promise<void>;
  enforce(i: EnforceInput): Promise<string>;
  lift(decisionId: string, reason: string): Promise<void>;
  users(q: string, filter: UserFilter): Promise<UserRow[]>;
  user(id: string): Promise<UserDetail>;
  setVerified(id: string, on: boolean, note?: string): Promise<void>;
  log(o?: { userId?: string; limit?: number }): Promise<LogEntry[]>;
  staff(): Promise<StaffMember[]>;
  addStaff(email: string, role: StaffRole): Promise<void>;
  setStaffRole(id: string, role: StaffRole): Promise<void>;
  removeStaff(id: string): Promise<void>;
  appeals(): Promise<AppealRow[]>;
  decideAppeal(id: string, status: 'under_review' | 'upheld' | 'reversed', note?: string): Promise<void>;
  /** Help Center chat tickets (owner + moderator). */
  helpCounts(): Promise<HelpCounts>;
  helpTickets(q: HelpQuery): Promise<HelpTicketRow[]>;
  /** Opening a ticket marks the person's messages as read by staff. */
  helpTicket(id: string): Promise<HelpTicketDetail>;
  /** Reply the person sees as "HYBRD Staff", or an internal note only staff see. */
  helpReply(id: string, body: string, internal?: boolean): Promise<void>;
  helpUpdate(id: string, patch: { status?: HelpStatus; assignee?: string | null }): Promise<void>;
  /** Bot & scam watch (owner + moderator; remove and settings changes are owner-only). Signals for people to review. */
  riskCounts(): Promise<RiskCounts>;
  /** Re-scores recent activity first unless refresh is false. */
  riskQueue(f: { status: RiskFilter; q?: string; refresh?: boolean }): Promise<RiskQueue>;
  riskCase(userId: string): Promise<RiskCase>;
  riskAct(i: RiskActInput): Promise<RiskActResult>;
  riskSettings(): Promise<RiskSettings>;
  setRiskSettings(s: RiskSettings): Promise<RiskSettings>;
  /** Owner-only Audience Insights: aggregated countries, age, gender and activities per day (never individual rows). */
  insights(days: InsightRange): Promise<AudienceInsights>;
}

export const STAFF_SESSION_KEY = 'hybrd-staff-auth';
const REMEMBER_KEY = 'hybrd:staff-remember';
const remember = () => { try { return localStorage.getItem(REMEMBER_KEY) !== '0'; } catch { return false; } };
/** "Keep me signed in": the session lives in localStorage; otherwise in sessionStorage (gone when the browser closes). */
export const staffStorage = {
  getItem: (k: string) => { try { return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch { return null; } },
  setItem: (k: string, v: string) => { try { if (remember()) { localStorage.setItem(k, v); sessionStorage.removeItem(k); } else { sessionStorage.setItem(k, v); localStorage.removeItem(k); } } catch { /* storage full */ } },
  removeItem: (k: string) => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch { /* ignore */ } },
};

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const mapMe = (j: J): Me => ({ userId: j.user_id, role: j.role, email: j.email || '', person: j.person ? { id: j.person.id, name: j.person.name, username: j.person.username, verified: !!j.person.verified } : null });

export class LiveCode implements CodeBackend {
  private sb: SupabaseClient;
  constructor(sb: SupabaseClient) { this.sb = sb; }
  private async rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data as T;
  }
  async status(token?: string | null) { return mapStatus(await this.rpc<J>('code_lock_status', { p_token: token || null })); }
  async setup(username: string, password: string) { return mapUnlock(await this.rpc<J>('code_lock_setup', { p_username: username, p_password: password })); }
  async unlock(username: string, password: string) { return mapUnlock(await this.rpc<J>('code_unlock', { p_username: username, p_password: password })); }
  async relock(token: string) { await this.rpc('code_relock', { p_token: token }); }
  async change(token: string, username: string, password: string, newUsername: string, newPassword: string): Promise<{ ok: true } | LockFail> {
    const j = await this.rpc<J>('code_lock_change', { p_token: token, p_username: username, p_password: password, p_new_username: newUsername, p_new_password: newPassword });
    return j?.ok ? { ok: true } : mapLockFail(j || {});
  }
  async drafts(token: string) { return ((await this.rpc<J[]>('code_drafts_list', { p_token: token })) || []).map(mapDraft); }
  async draft(token: string, id: string) { return mapDraft(await this.rpc<J>('code_draft_get', { p_token: token, p_id: id })) as Draft & { content: string }; }
  async save(token: string, username: string, password: string, i: { path: string; content: string; baseSha: string | null; baseBuild: string | null; note?: string }): Promise<DraftResult> {
    const j = await this.rpc<J>('code_draft_save', { p_token: token, p_username: username, p_password: password, p_path: i.path, p_content: i.content, p_base_sha: i.baseSha, p_base_build: i.baseBuild, p_note: i.note || null });
    return j?.ok ? { ok: true, draft: mapDraft(j.draft) } : mapLockFail(j || {});
  }
  async revert(token: string, username: string, password: string, id: string): Promise<DraftResult> {
    const j = await this.rpc<J>('code_draft_revert', { p_token: token, p_username: username, p_password: password, p_id: id });
    return j?.ok ? { ok: true, draft: mapDraft(j.draft) } : mapLockFail(j || {});
  }
}

export class LiveAdmin implements AdminBackend {
  readonly kind = 'live' as const;
  private sb: SupabaseClient;
  readonly code: CodeBackend;
  constructor(sb: SupabaseClient) { this.sb = sb; this.code = new LiveCode(sb); }
  static async create(): Promise<LiveAdmin> {
    const cfg = getBackendConfig();
    const { createClient } = await import('@supabase/supabase-js');
    return new LiveAdmin(createClient(cfg.url, cfg.anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: STAFF_SESSION_KEY, storage: staffStorage } }));
  }
  private async rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data as T;
  }
  async restore() { const { data } = await this.sb.auth.getSession(); if (!data.session) return null; return this.whoami(); }
  async signIn(email: string, password: string, keep: boolean) {
    try { localStorage.setItem(REMEMBER_KEY, keep ? '1' : '0'); } catch { /* ignore */ }
    const { error } = await this.sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(error.message);
    try { return await this.whoami(); }
    catch (e) { await this.sb.auth.signOut().catch(() => undefined); throw e; } // not staff → never keep the session
  }
  async signOut() { await this.sb.auth.signOut().catch(() => undefined); staffStorage.removeItem(STAFF_SESSION_KEY); }
  async sendReset(email: string) {
    const { error } = await this.sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: new URL(import.meta.env.BASE_URL, location.origin).toString() + '?next=reset-password' });
    if (error) throw new Error(error.message);
  }
  async whoami() { return mapMe(await this.rpc<J>('admin_whoami')); }
  async dashboard() { return mapDashboard(await this.rpc<J>('admin_dashboard')); }
  async cases(f: CaseFilter) { return ((await this.rpc<J[]>('admin_cases', { p_kind: f.kind, p_status: f.status, p_assignee: f.assignee || null, p_q: f.q || null, p_limit: 300 })) || []).map(mapCaseRow); }
  async caseDetail(store: CaseStore, id: string) { return mapCaseDetail(await this.rpc<J>('admin_case', { p_store: store, p_id: id })); }
  async updateCase(store: CaseStore, id: string, p: { status?: CaseStatus; assignee?: string | null; reply?: string }) {
    await this.rpc('admin_case_update', { p_store: store, p_id: id, p_status: p.status ?? null, p_assignee: p.assignee || null, p_unassign: p.assignee === null, p_resolution: p.reply ?? null });
  }
  async addNote(store: CaseStore, id: string, body: string) { await this.rpc('admin_case_note', { p_store: store, p_id: id, p_body: body }); }
  async removeContent(store: 'social' | 'messages', reportId: string, guideline: GuidelineId, note: string, internal?: string) {
    await this.rpc('mod_act', { p_store: store, p_report: reportId, p_action: 'remove_content', p_guideline: guideline, p_note: note || null, p_days: null, p_internal: internal || null });
  }
  async enforce(i: EnforceInput) {
    return this.rpc<string>('admin_enforce', { p_user: i.userId, p_action: i.action, p_guideline: i.guideline, p_note: i.note.trim(), p_internal: i.internal?.trim() || null, p_days: i.days ?? null, p_store: i.store || null, p_case: i.caseId || null });
  }
  async lift(decisionId: string, reason: string) { await this.rpc('admin_lift', { p_decision: decisionId, p_reason: reason.trim() }); }
  async users(q: string, filter: UserFilter) { return ((await this.rpc<J[]>('admin_users', { p_q: q || null, p_filter: filter, p_limit: 100 })) || []).map(mapUserRow); }
  async user(id: string) { return mapUserDetail(await this.rpc<J>('admin_user', { p_user: id })); }
  async setVerified(id: string, on: boolean, note?: string) { await this.rpc('admin_set_verified', { p_user: id, p_on: on, p_note: note || null }); }
  async log(o: { userId?: string; limit?: number } = {}) { return ((await this.rpc<J[]>('admin_log', { p_limit: o.limit || 200, p_user: o.userId || null, p_before: null })) || []).map(mapLog); }
  async staff() { return ((await this.rpc<J[]>('admin_staff')) || []).map(mapStaff); }
  async addStaff(email: string, role: StaffRole) {
    try { await this.rpc('admin_add_staff', { p_email: email.trim(), p_role: role }); }
    catch (e) {
      // No account yet: if the optional staff-invite Edge Function is deployed, it emails an invite and adds them.
      // Not deployed → keep the original, clear "create an account first" error.
      if (!/staff_no_account/.test(String((e as Error)?.message))) throw e;
      const { data, error } = await this.sb.functions.invoke('staff-invite', { body: { email: email.trim(), role } });
      if (error || !(data as J)?.ok) throw e;
    }
  }
  async setStaffRole(id: string, role: StaffRole) { await this.rpc('admin_set_staff_role', { p_user: id, p_role: role }); }
  async removeStaff(id: string) { await this.rpc('admin_remove_staff', { p_user: id }); }
  async appeals() {
    const q = await this.rpc<J>('mod_queue');
    return ((q?.appeals || []) as J[]).map((a): AppealRow => ({ id: a.id, userId: a.user_id, userName: a.user_name || undefined, text: a.body, status: a.status, createdAt: Date.parse(a.created_at),
      decision: { id: a.decision.id, kind: a.decision.kind, guideline: a.decision.guideline, note: a.decision.note || undefined, createdAt: Date.parse(a.decision.created_at), endsAt: a.decision.ends_at ? Date.parse(a.decision.ends_at) : undefined, contentPreview: a.decision.content_preview || undefined } }));
  }
  async decideAppeal(id: string, status: 'under_review' | 'upheld' | 'reversed', note?: string) { await this.rpc('mod_decide_appeal', { p_appeal: id, p_status: status, p_note: note || null }); }
  async helpCounts() { return mapHelpCounts(await this.rpc<J>('admin_help_counts')); }
  async helpTickets(q: HelpQuery) { return ((await this.rpc<J[]>('admin_help_tickets', { p_status: q.status, p_q: q.q?.trim() || null, p_assignee: q.assignee || null, p_limit: 300 })) || []).map(mapHelpRow); }
  async helpTicket(id: string) {
    const d = mapHelpDetail(await this.rpc<J>('admin_help_ticket', { p_id: id }));
    // Profile pictures (needs migration 20261217010000_help_chat_avatars.sql; without it avatarPath is missing → initials).
    const people = [d.user, ...d.messages.map((m) => m.author)].filter((x): x is Person => !!x && !!x.avatarPath);
    const paths = [...new Set(people.map((x) => x.avatarPath as string))];
    if (paths.length) {
      try {
        const { data } = await this.sb.storage.from('social-media').createSignedUrls(paths, 3600);
        const urls = new Map((data || []).filter((x) => x.signedUrl && x.path).map((x) => [x.path as string, x.signedUrl]));
        for (const x of people) x.avatarUrl = urls.get(x.avatarPath as string) || undefined;
      } catch { /* photo unavailable → initials */ }
    }
    return d;
  }
  async helpReply(id: string, body: string, internal = false) { await this.rpc('admin_help_reply', { p_id: id, p_body: body.trim(), p_internal: internal }); }
  async helpUpdate(id: string, p: { status?: HelpStatus; assignee?: string | null }) { await this.rpc('admin_help_update', { p_id: id, p_status: p.status ?? null, p_assignee: p.assignee || null, p_unassign: p.assignee === null }); }
  async riskCounts() { return mapRiskCounts(await this.rpc<J>('admin_risk_counts')); }
  async riskQueue(f: { status: RiskFilter; q?: string; refresh?: boolean }) { return mapRiskQueue(await this.rpc<J>('admin_risk_queue', { p_status: f.status, p_q: f.q || null, p_refresh: f.refresh !== false })); }
  async riskCase(userId: string) { return mapRiskCase(await this.rpc<J>('admin_risk_case', { p_user: userId })); }
  async riskAct(i: RiskActInput) {
    return mapRiskAct(await this.rpc<J>('admin_risk_act', { p_user: i.userId, p_action: i.action, p_note: i.note?.trim() || null, p_internal: i.internal?.trim() || null,
      p_days: i.days ?? null, p_guideline: i.guideline || null, p_block_email: i.blockEmail !== false }));
  }
  async riskSettings() { return mapRiskSettings(await this.rpc<J>('admin_risk_settings')); }
  async setRiskSettings(s: RiskSettings) { return mapRiskSettings(await this.rpc<J>('admin_risk_set_settings', { p: riskSettingsToServer(s) })); }
  async insights(days: InsightRange) { return mapInsights(await this.rpc<J>('admin_audience_insights', { p_days: days })); }
}
