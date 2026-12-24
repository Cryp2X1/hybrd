// Staff console — pure rules, types and server-JSON mapping shared by the live backend (Supabase admin_* RPCs in
// supabase/schema.sql, section STAFF ADMIN CONSOLE) and the demo backend. The database enforces every rule again;
// these copies only decide what the console offers. Tested in tools/test-admin.ts.
import { GUIDELINES, type GuidelineId } from '../lib/safety';
import { categoryLabel } from '../lib/support';
import { REPORT_REASONS } from '../lib/safety';
import { codeErrorText } from './codeCore';
import { ticketCode, type HelpStatus, type HelpTopic } from '../lib/help';

export type StaffRole = 'owner' | 'moderator';
export type Perm = 'cases' | 'notes' | 'appeals' | 'warn' | 'restrict_messaging' | 'suspend' | 'lift' | 'remove_content' | 'terminate' | 'reinstate' | 'verify' | 'staff' | 'emails' | 'code';
const MODERATOR_PERMS: Perm[] = ['cases', 'notes', 'appeals', 'warn', 'restrict_messaging', 'suspend', 'lift', 'remove_content'];
/** Owners can do everything; moderators handle cases, warnings, messaging restrictions, suspensions and lifting them. */
export const can = (role: StaffRole | null | undefined, p: Perm) => role === 'owner' || (role === 'moderator' && MODERATOR_PERMS.includes(p));
export const ROLE_LABEL: Record<StaffRole, string> = { owner: 'Owner', moderator: 'Moderator' };
export const ROLE_SUB: Record<StaffRole, string> = {
  owner: 'Everything, including terminations, reinstating accounts, verified checkmarks and managing staff',
  moderator: 'Review cases, add notes, warn, restrict messaging, suspend and lift suspensions',
};

export interface Person { id: string; name: string; username?: string | null; verified?: boolean; avatarPath?: string | null; avatarUrl?: string }
export interface Me { userId: string; role: StaffRole; email: string; person: Person | null }

/** Who may act on whom. Mirrors admin_enforce(): never yourself; moderators never on staff; nobody on an owner. */
export function canActOn(me: { userId: string; role: StaffRole }, target: { id: string; staffRole?: StaffRole | null }): { ok: true } | { ok: false; why: string } {
  if (target.id === me.userId) return { ok: false, why: 'You can’t take action on your own account.' };
  if (target.staffRole === 'owner') return { ok: false, why: 'Owners can’t be actioned. Change their role first.' };
  if (target.staffRole && me.role !== 'owner') return { ok: false, why: 'Only an owner can take action on a staff member.' };
  return { ok: true };
}

// ---------- enforcement ----------
export type EnforceAction = 'warn' | 'restrict_messaging' | 'suspend' | 'terminate';
export const ENFORCE: Record<EnforceAction, { label: string; verb: string; sub: string; tone: 'caution' | 'danger'; icon: string; perm: Perm }> = {
  warn: { label: 'Warn', verb: 'Send warning', sub: 'They see it next time they open HYBRD. Nothing is limited.', tone: 'caution', icon: 'alert', perm: 'warn' },
  restrict_messaging: { label: 'Restrict messaging', verb: 'Restrict messaging', sub: 'They can’t message or call anyone for a while. Posting still works.', tone: 'caution', icon: 'chat', perm: 'restrict_messaging' },
  suspend: { label: 'Suspend', verb: 'Suspend account', sub: 'Hidden from everyone; can’t post, comment, message or call until it ends.', tone: 'danger', icon: 'lock', perm: 'suspend' },
  terminate: { label: 'Terminate', verb: 'Terminate account', sub: 'Permanent ban from Friends & Stories, Messages and calls. Owners only.', tone: 'danger', icon: 'ban', perm: 'terminate' },
};
export const DURATIONS = [1, 3, 7, 30] as const;
export const MAX_DAYS = 365;
export const NOTE_LIMITS = { min: 5, max: 500, internal: 1000, caseNote: 2000, reply: 1000 } as const;
export interface EnforceInput { userId: string; action: EnforceAction; guideline: GuidelineId | ''; note: string; internal?: string; days?: number | null; store?: CaseStore | null; caseId?: string | null }
export function validateEnforce(i: EnforceInput, role: StaffRole): string | null {
  if (!can(role, ENFORCE[i.action]?.perm)) return i.action === 'terminate' ? 'Only an owner can terminate an account. Assign the case to an owner with a note.' : 'You don’t have permission to do this.';
  if (!i.guideline || !GUIDELINES.some((g) => g.id === i.guideline)) return 'Choose the guideline that was broken.';
  const n = i.note.trim().length;
  if (n < NOTE_LIMITS.min || n > NOTE_LIMITS.max) return 'Write the message the person will see (5 to 500 characters).';
  if ((i.internal || '').length > NOTE_LIMITS.internal) return 'The internal note is too long.';
  if (i.action === 'suspend' || i.action === 'restrict_messaging') {
    const d = Number(i.days);
    if (!Number.isInteger(d) || d < 1 || d > MAX_DAYS) return 'Choose 1 to 365 days.';
  }
  return null;
}
/** A starting message for the person, based on the guideline (staff edit it before sending). */
export function noteTemplate(a: EnforceAction, g: GuidelineId | '', days?: number | null): string {
  const gl = GUIDELINES.find((x) => x.id === g);
  if (!gl) return '';
  const rule = '“' + gl.title + '”';
  if (a === 'warn') return 'This is a warning: something you posted or sent broke our ' + rule + ' guideline. Please review the Community Guidelines.';
  if (a === 'restrict_messaging') return 'Messages you sent broke our ' + rule + ' guideline, so messaging and calls are off for ' + (days || 0) + ' day' + (days === 1 ? '' : 's') + '.';
  if (a === 'suspend') return 'Your account broke our ' + rule + ' guideline, so it’s suspended for ' + (days || 0) + ' day' + (days === 1 ? '' : 's') + '.';
  return 'Your account repeatedly or seriously broke our ' + rule + ' guideline, so it has been terminated.';
}
export const fmtDays = (d: number) => d + ' day' + (d === 1 ? '' : 's');

// ---------- cases ----------
export type CaseStore = 'case' | 'social' | 'messages';
export type CaseKind = 'misconduct' | 'app_issue' | 'report';
export type CaseStatus = 'open' | 'in_review' | 'resolved' | 'dismissed';
export type StatusFilter = 'active' | CaseStatus | 'all';
export const CASE_STATUS: Record<CaseStatus, { label: string; tone: 'y' | 'info' | 'ok' | 'mut' }> = {
  open: { label: 'Open', tone: 'y' }, in_review: { label: 'In review', tone: 'info' }, resolved: { label: 'Resolved', tone: 'ok' }, dismissed: { label: 'Dismissed', tone: 'mut' },
};
export const KIND_LABEL: Record<CaseKind, string> = { misconduct: 'Misconduct claim', app_issue: 'App issue', report: 'Content report' };
export const PRIORITY = ['Urgent', 'High', 'Normal'] as const;
/** Report rows use open / reviewing / actioned / dismissed; the console shows one vocabulary. Mirrors admin_status_of(). */
export const normStatus = (store: CaseStore, s: string): CaseStatus => (store === 'case' ? (s as CaseStatus) : s === 'reviewing' ? 'in_review' : s === 'actioned' ? 'resolved' : (s as CaseStatus));
export const rawStatus = (store: CaseStore, s: CaseStatus): string => (store === 'case' ? s : s === 'in_review' ? 'reviewing' : s === 'resolved' ? 'actioned' : s);
export const statusMatches = (f: StatusFilter, s: CaseStatus) => f === 'all' || (f === 'active' ? s === 'open' || s === 'in_review' : s === f);
export function caseCategoryLabel(kind: CaseKind, category: string) {
  if (kind === 'report') return REPORT_REASONS.find((r) => r.v === category)?.label || category;
  return categoryLabel(kind, category);
}
export interface CaseRow {
  store: CaseStore; id: string; kind: CaseKind; category: string; title: string; targetType?: string | null; targetUser?: Person | null; reporter?: Person | null;
  status: CaseStatus; priority: 0 | 1 | 2; assignee?: Person | null; createdAt: number; preview?: string; reportCount: number;
}
export interface CaseEvent { id: string; kind: 'created' | 'status' | 'assign' | 'note' | 'action'; body?: string | null; data?: Record<string, unknown> | null; createdAt: number; actor?: Person | null }
export interface CaseAction { id: string; action: string; guideline?: string | null; note?: string | null; internal?: string | null; endsAt?: number; reversedAt?: number; createdAt: number; moderator?: Person | null }
export type UserStatus = 'active' | 'paused' | 'deletion_pending' | 'restricted' | 'suspended' | 'terminated';
export interface CaseDetail extends CaseRow {
  details?: string | null; occurredAt?: number; context?: Record<string, unknown> | null; snapshot?: Record<string, unknown> | null; targetId?: string | null; conversationId?: string | null;
  resolvedAt?: number; reply?: string | null; contentRemoved?: boolean | null;
  target?: (Person & { status: UserStatus; warnings: number; staffRole?: StaffRole | null }) | null;
  events: CaseEvent[]; actions: CaseAction[];
}
export interface CaseFilter { kind: CaseKind | 'all'; status: StatusFilter; assignee?: 'me' | 'none' | null; q?: string }
/** Client-side filter + sort for the demo (the live server does the same in admin_cases()). Urgent first, then newest. */
export function filterCases(rows: CaseRow[], f: CaseFilter, meId?: string): CaseRow[] {
  const q = (f.q || '').trim().toLowerCase();
  return rows.filter((r) => (f.kind === 'all' || r.kind === f.kind) && statusMatches(f.status, r.status)
    && (!f.assignee || (f.assignee === 'me' ? r.assignee?.id === meId : !r.assignee))
    && (!q || [r.title, r.preview, r.category, r.targetUser?.username, r.targetUser?.name].some((x) => (x || '').toLowerCase().includes(q))))
    .sort((a, b) => a.priority - b.priority || b.createdAt - a.createdAt);
}

// ---------- users ----------
export const USER_STATUS: Record<UserStatus, { label: string; tone: 'ok' | 'mut' | 'warn' | 'bad' }> = {
  active: { label: 'Active', tone: 'ok' }, paused: { label: 'On a break', tone: 'mut' }, deletion_pending: { label: 'Deleting', tone: 'mut' },
  restricted: { label: 'Messaging restricted', tone: 'warn' }, suspended: { label: 'Suspended', tone: 'bad' }, terminated: { label: 'Terminated', tone: 'bad' },
};
export type UserFilter = 'all' | 'suspended' | 'terminated' | 'verified' | 'warned' | 'restricted' | 'staff';
export interface UserRow { id: string; username?: string | null; displayName?: string | null; verified: boolean; status: UserStatus; staffRole?: StaffRole | null; hasProfile: boolean; createdAt: number; email?: string | null; suspendedUntil?: number; warnings: number; openReports: number }
export interface Decision { id: string; action: string; guideline?: string | null; note?: string | null; internal?: string | null; contentType?: string | null; contentPreview?: string | null; endsAt?: number; reversedAt?: number; acknowledgedAt?: number; decisionId?: string | null; reportStore?: string | null; reportId?: string | null; createdAt: number; moderator?: Person | null; appeal?: { id: string; status: string; body: string; createdAt: number } | null }
export interface UserDetail extends UserRow { publicBio?: string | null; verifiedAt?: number; privacy?: string | null; isMinor: boolean; friendCount: number; postCount: number; decisions: Decision[]; cases: CaseRow[]; filed: number }
/** Decisions that can still be lifted right now (active suspension / restriction, unreversed warning or termination). */
export function liftable(d: Pick<Decision, 'action' | 'endsAt' | 'reversedAt'>, now = Date.now()) {
  if (d.reversedAt) return false;
  if (d.action === 'warn' || d.action === 'terminate') return true;
  if (d.action === 'suspend' || d.action === 'restrict_messaging') return (d.endsAt || 0) > now;
  return false;
}
export function userStatusFrom(decisions: Pick<Decision, 'action' | 'endsAt' | 'reversedAt'>[], now = Date.now()): UserStatus {
  const live = decisions.filter((d) => !d.reversedAt);
  if (live.some((d) => d.action === 'terminate')) return 'terminated';
  if (live.some((d) => d.action === 'suspend' && (d.endsAt || 0) > now)) return 'suspended';
  if (live.some((d) => d.action === 'restrict_messaging' && (d.endsAt || 0) > now)) return 'restricted';
  return 'active';
}

// ---------- log ----------
export interface LogEntry { id: string; action: string; guideline?: string | null; note?: string | null; internal?: string | null; endsAt?: number; reversedAt?: number; reportStore?: string | null; reportId?: string | null; createdAt: number; moderator?: Person | null; target?: Person | null }
export const ACTION_LABEL: Record<string, string> = {
  warn: 'Warned', restrict_messaging: 'Restricted messaging', suspend: 'Suspended', terminate: 'Terminated', lift: 'Lifted', reinstate: 'Reinstated',
  verify: 'Verified', unverify: 'Removed verification', staff_add: 'Added to staff', staff_remove: 'Removed from staff', staff_role: 'Changed staff role',
  remove_content: 'Removed content', restore_content: 'Restored content', dismiss: 'Dismissed report', review: 'Started review',
  appeal_reviewing: 'Reviewing appeal', appeal_upheld: 'Upheld on appeal', appeal_reversed: 'Reversed on appeal',
  risk_clear: 'Marked as real person', risk_reopen: 'Re-opened bot review', risk_remove: 'Removed (Bot & scam watch)', risk_settings: 'Changed Bot & scam watch settings',
};
export const ACTION_TONE = (a: string): 'bad' | 'warn' | 'ok' | 'info' | 'mut' =>
  a === 'terminate' || a === 'suspend' || a === 'remove_content' || a === 'risk_remove' ? 'bad' : a === 'warn' || a === 'restrict_messaging' ? 'warn' : a === 'lift' || a === 'reinstate' || a === 'verify' || a === 'appeal_reversed' || a === 'restore_content' || a === 'risk_clear' ? 'ok' : a.startsWith('staff') ? 'info' : 'mut';

export interface Dashboard { misconductOpen: number; appIssuesOpen: number; reportsOpen: number; appealsOpen: number; urgentOpen: number; unassignedOpen: number; suspendedUsers: number; terminatedUsers: number; verifiedUsers: number; warnings30d: number; totalUsers: number; staff: number; recent: LogEntry[] }
export interface StaffMember { userId: string; role: StaffRole; createdAt: number; person: Person | null; email?: string | null; addedBy?: Person | null }
export interface AppealRow { id: string; userId: string; userName?: string; text: string; status: string; createdAt: number; decision: { id: string; kind: string; guideline: string; note?: string; createdAt: number; endsAt?: number; contentPreview?: string } }

// ---------- server JSON → types ----------
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ts = (s?: string | null) => (s ? Date.parse(s) : undefined);
export const mapPerson = (p: J | null | undefined): Person | null => (p && p.id ? { id: p.id, name: p.name || 'HYBRD user', username: p.username || null, verified: !!p.verified, avatarPath: p.avatar_path || null } : null);
export const mapCaseRow = (r: J): CaseRow => ({
  store: r.store, id: r.id, kind: r.kind, category: r.category, title: r.title, targetType: r.target_type || null, targetUser: mapPerson(r.target_user), reporter: mapPerson(r.reporter),
  status: normStatus(r.store, r.status), priority: Math.max(0, Math.min(2, Number(r.priority ?? 2))) as 0 | 1 | 2, assignee: mapPerson(r.assignee), createdAt: ts(r.created_at) || 0,
  preview: r.preview || undefined, reportCount: Number(r.report_count || 1),
});
export const mapEvent = (e: J): CaseEvent => ({ id: e.id, kind: e.kind, body: e.body ?? null, data: e.data ?? null, createdAt: ts(e.created_at) || 0, actor: mapPerson(e.actor) });
export const mapAction = (a: J): CaseAction => ({ id: a.id, action: a.action, guideline: a.guideline, note: a.note, internal: a.internal_note, endsAt: ts(a.ends_at), reversedAt: ts(a.reversed_at), createdAt: ts(a.created_at) || 0, moderator: mapPerson(a.moderator) });
export const mapCaseDetail = (r: J): CaseDetail => ({
  ...mapCaseRow(r), details: r.details ?? null, occurredAt: ts(r.occurred_at), context: r.context ?? null, snapshot: r.snapshot ?? null, targetId: r.target_id ?? null, conversationId: r.conversation_id ?? null,
  resolvedAt: ts(r.resolved_at), reply: r.resolution_note ?? null, contentRemoved: r.content_removed ?? null,
  target: r.target_user ? { ...(mapPerson(r.target_user) as Person), status: (r.target_user.status || 'active') as UserStatus, warnings: Number(r.target_user.warnings || 0), staffRole: r.target_user.staff_role || null } : null,
  events: ((r.events || []) as J[]).map(mapEvent), actions: ((r.actions || []) as J[]).map(mapAction),
});
export const mapUserRow = (u: J): UserRow => ({
  id: u.id, username: u.username ?? null, displayName: u.display_name ?? null, verified: !!u.verified, status: (u.status || 'active') as UserStatus, staffRole: u.staff_role || null,
  hasProfile: !!u.has_profile, createdAt: ts(u.created_at) || 0, email: u.email ?? null, suspendedUntil: ts(u.suspended_until), warnings: Number(u.warnings || 0), openReports: Number(u.open_reports || 0),
});
export const mapDecision = (d: J): Decision => ({
  id: d.id, action: d.action, guideline: d.guideline, note: d.note, internal: d.internal_note, contentType: d.content_type, contentPreview: d.content_preview, endsAt: ts(d.ends_at), reversedAt: ts(d.reversed_at),
  acknowledgedAt: ts(d.acknowledged_at), decisionId: d.decision_id, reportStore: d.report_store, reportId: d.report_id, createdAt: ts(d.created_at) || 0, moderator: mapPerson(d.moderator),
  appeal: d.appeal ? { id: d.appeal.id, status: d.appeal.status, body: d.appeal.body, createdAt: ts(d.appeal.created_at) || 0 } : null,
});
export const mapUserDetail = (u: J): UserDetail => ({
  ...mapUserRow(u), publicBio: u.public_bio ?? null, verifiedAt: ts(u.verified_at), privacy: u.privacy ?? null, isMinor: !!u.is_minor, friendCount: Number(u.friend_count || 0), postCount: Number(u.post_count || 0),
  decisions: ((u.decisions || []) as J[]).map(mapDecision), cases: ((u.cases || []) as J[]).map((c) => mapCaseRow({ ...c, report_count: 1 })), filed: Number(u.filed || 0),
});
export const mapLog = (a: J): LogEntry => ({ id: a.id, action: a.action, guideline: a.guideline, note: a.note, internal: a.internal_note, endsAt: ts(a.ends_at), reversedAt: ts(a.reversed_at), reportStore: a.report_store, reportId: a.report_id, createdAt: ts(a.created_at) || 0, moderator: mapPerson(a.moderator), target: mapPerson(a.target) });
export const mapDashboard = (d: J): Dashboard => ({
  misconductOpen: +d.misconduct_open || 0, appIssuesOpen: +d.app_issues_open || 0, reportsOpen: +d.reports_open || 0, appealsOpen: +d.appeals_open || 0, urgentOpen: +d.urgent_open || 0,
  unassignedOpen: +d.unassigned_open || 0, suspendedUsers: +d.suspended_users || 0, terminatedUsers: +d.terminated_users || 0, verifiedUsers: +d.verified_users || 0, warnings30d: +d.warnings_30d || 0,
  totalUsers: +d.total_users || 0, staff: +d.staff || 0, recent: ((d.recent || []) as J[]).map(mapLog),
});
export const mapStaff = (s: J): StaffMember => ({ userId: s.user_id, role: s.role, createdAt: ts(s.created_at) || 0, person: mapPerson(s.person), email: s.email ?? null, addedBy: mapPerson(s.added_by) });

/** Server error codes → words staff can act on. */
export function friendlyAdminError(e: unknown): string {
  const m = (e as { message?: string })?.message || String(e);
  const code = codeErrorText(e); if (code) return code;
  if (/help_/.test(m) && /does not exist|schema cache|Could not find the function/i.test(m)) return 'Help tickets aren’t installed on the server yet (run the Help Center migration, SETUP.md §19).';
  if (/help_not_found/.test(m)) return 'That ticket wasn’t found. It may have been deleted with the account.';
  if (/help_body/.test(m)) return 'Replies can be 1 to 2,000 characters.';
  if (/help_invalid: assignee/.test(m)) return 'Only staff members can be assigned.';
  if (/admin_risk_|botguard/.test(m) && /does not exist|schema cache|Could not find the function/i.test(m)) return 'Bot & scam watch isn’t installed on the server yet (run the v2.1 migration, SETUP.md §20). Nothing was changed.';
  if (/staff_target: staff accounts/.test(m)) return 'Staff accounts aren’t part of Bot & scam watch.';
  if (/admin_invalid: those settings/.test(m)) return 'Those settings are out of range.';
  if (/admin_audience_insights/.test(m) && /does not exist|schema cache|Could not find the function/i.test(m)) return 'Audience Insights isn’t installed on the server yet (run the owner audience insights migration). Nothing was changed.';
  if (/not_staff/.test(m)) return 'This account isn’t on the HYBRD staff list. Ask an owner to add you.';
  if (/owner_only/.test(m)) return m.replace(/^owner_only: /, '').replace(/^./, (c) => c.toUpperCase()) + '.';
  if (/mod_self/.test(m)) return 'You can’t take action on your own account.';
  if (/staff_target/.test(m)) return 'Staff members can’t be actioned. An owner must remove them from staff first.';
  if (/staff_no_account/.test(m)) return 'No HYBRD account uses that email yet. Ask them to create one in the app first, then add them here.';
  if (/staff_exists/.test(m)) return 'They’re already on staff.';
  if (/staff_last_owner/.test(m)) return 'HYBRD needs at least one owner. Make someone else an owner first.';
  if (/mod_guideline/.test(m)) return 'Choose the guideline that was broken.';
  if (/mod_days/.test(m)) return 'Choose 1 to 365 days.';
  if (/admin_note/.test(m)) return 'Write a message or reason (5 to 500 characters).';
  if (/admin_already/.test(m)) return m.replace(/^admin_already: /, '').replace(/^./, (c) => c.toUpperCase()) + '.';
  if (/admin_no_profile/.test(m)) return 'This account has no public profile yet, so there’s no name to show a checkmark next to.';
  if (/admin_not_found/.test(m)) return 'Not found. It may have been deleted.';
  if (/invalid login|invalid credentials/i.test(m)) return 'Email or password is incorrect.';
  if (/email not confirmed/i.test(m)) return 'Confirm your email first. Check your inbox for the link.';
  if (/function .* does not exist|schema cache|admin_whoami/.test(m)) return 'The staff console isn’t installed on the server yet (run the v1.8 SQL). Nothing was changed.';
  if (/fetch|network|offline/i.test(m)) return 'You’re offline. Try again when you’re connected.';
  return m.replace(/^[a-z_]+: /, '');
}


// ---------- help tickets (Help Center chat; admin_help_* RPCs in supabase/schema.sql, HELP CENTER CHAT) ----------
export type HelpFilter = 'active' | HelpStatus | 'all';
export const HELP_FILTERS: { v: HelpFilter; label: string }[] = [{ v: 'active', label: 'Active' }, { v: 'open', label: 'Open' }, { v: 'in_progress', label: 'In progress' }, { v: 'resolved', label: 'Resolved' }, { v: 'closed', label: 'Closed' }, { v: 'all', label: 'All' }];
export const HELP_STAFF_STATUS: Record<HelpStatus, { label: string; tone: 'y' | 'info' | 'ok' | 'mut'; sub: string }> = {
  open: { label: 'Open', tone: 'y', sub: 'Waiting for staff' }, in_progress: { label: 'In progress', tone: 'info', sub: 'Someone is working on it' },
  resolved: { label: 'Resolved', tone: 'ok', sub: 'They can reply to reopen it' }, closed: { label: 'Closed', tone: 'mut', sub: 'They must start a new chat' },
};
export const helpStatusMatches = (f: HelpFilter, s: HelpStatus) => f === 'all' || (f === 'active' ? s === 'open' || s === 'in_progress' : s === f);
export interface HelpTicketRow {
  id: string; number: number; code: string; user: Person | null; topic: HelpTopic; subject: string; status: HelpStatus; priority: 0 | 1 | 2; assignee: Person | null;
  createdAt: number; lastMessageAt: number; unread: boolean; lastFrom: 'user' | 'staff'; preview?: string; messages: number;
}
export interface HelpStaffMessage { id: string; fromStaff: boolean; internal: boolean; kind: 'message' | 'status'; body: string; author: Person | null; createdAt: number }
export interface HelpTicketDetail extends Omit<HelpTicketRow, 'preview' | 'messages'> {
  userStatus?: string; context: Record<string, unknown> | null; resolvedAt?: number; closedAt?: number; messages: HelpStaffMessage[];
  otherTickets: { id: string; code: string; subject: string; status: HelpStatus; lastMessageAt: number }[];
}
export interface HelpCounts { open: number; inProgress: number; unread: number; mine: number }
export interface HelpQuery { status: HelpFilter; q?: string; assignee?: 'me' | 'none' | null }
export const HELP_REPLY_MAX = 2000;
export const mapHelpRow = (t: J): HelpTicketRow => ({
  id: t.id, number: Number(t.number), code: t.code || ticketCode(Number(t.number)), user: mapPerson(t.user), topic: t.topic, subject: t.subject, status: t.status, priority: (t.priority ?? 2) as 0 | 1 | 2,
  assignee: mapPerson(t.assignee), createdAt: ts(t.created_at) || 0, lastMessageAt: ts(t.last_message_at) || 0, unread: !!t.unread, lastFrom: t.last_from === 'staff' ? 'staff' : 'user',
  preview: t.preview || undefined, messages: Number(t.messages || 0),
});
export const mapHelpDetail = (t: J): HelpTicketDetail => {
  const { preview: _p, messages: _m, ...row } = mapHelpRow({ ...t, messages: 0 });
  return { ...row, userStatus: t.user_status || undefined, context: t.context || null, resolvedAt: ts(t.resolved_at), closedAt: ts(t.closed_at),
    messages: ((t.messages || []) as J[]).map((m) => ({ id: m.id, fromStaff: !!m.from_staff, internal: !!m.internal, kind: m.kind === 'status' ? 'status' : 'message', body: m.body || '', author: mapPerson(m.author), createdAt: ts(m.created_at) || 0 })),
    otherTickets: ((t.other_tickets || []) as J[]).map((o) => ({ id: o.id, code: o.code, subject: o.subject, status: o.status, lastMessageAt: ts(o.last_message_at) || 0 })) };
};
export const mapHelpCounts = (j: J | null | undefined): HelpCounts => ({ open: Number(j?.open || 0), inProgress: Number(j?.in_progress || 0), unread: Number(j?.unread || 0), mine: Number(j?.mine || 0) });
