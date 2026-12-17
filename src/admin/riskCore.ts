// HYBRD Staff › Bot & scam watch — pure rules, types and server-JSON mapping shared by the live backend (admin_risk_* RPCs,
// supabase/migrations/20261217090000_bot_scam_watch.sql) and the demo. The database enforces every rule again; these
// copies decide what the console offers. Tested in tools/test-botguard.ts.
//
// Honesty rules for this screen: a risk score is a list of SIGNALS for a person to review, never proof and never "AI".
// Nothing is removed automatically. Staff never see private message text here.
import { GUIDELINES, type GuidelineId } from '../lib/safety';
import { can, ENFORCE, noteTemplate, NOTE_LIMITS, MAX_DAYS, type Perm, type Person, type StaffRole, type UserStatus, type CaseStatus } from './core';

export type RiskLevel = 'low' | 'review' | 'high';
export type RiskStatus = 'open' | 'cleared' | 'actioned';
export type RiskFilter = 'open' | 'high' | 'cleared' | 'actioned' | 'all';
export interface RiskSignal { key: string; points: number; label: string; detail?: string | null }
export interface RiskRow {
  user: Person; score: number; level: RiskLevel; status: RiskStatus; signals: RiskSignal[]; firstFlaggedAt: number; lastScoredAt: number;
  reviewedAt?: number; reviewedBy?: Person | null; reopenedAt?: number; reopenReason?: string | null; joinedAt?: number; userStatus: UserStatus;
}
export interface RiskQueue { refreshed: number; at: number; rows: RiskRow[] }
export interface RiskFacts {
  ageDays: number; newAccount: boolean; textSignals: boolean;
  friendRequests24h: number; friendRequests14d: number; friendRequestsAnswered14d: number; friendRequestsAccepted14d: number;
  messageRequests24h: number; messageRequests30d: number; messageRequestsDeleted30d: number;
  patternPeople: { contact: number; payment: number; crypto: number; link: number }; sameMessagePeople: number;
  workouts: number; friends: number; spamReporters60d: number; otherReporters60d: number;
}
export interface RiskReport { store: 'social' | 'messages'; id: string; reason: string; targetType: string; status: CaseStatus; createdAt: number }
export interface RiskDecision { id: string; action: string; guideline?: string | null; note?: string | null; internal?: string | null; endsAt?: number; reversedAt?: number; createdAt: number; moderator?: Person | null }
export interface RiskFlagState { status: RiskStatus; firstFlaggedAt: number; reviewedAt?: number; reviewedBy?: Person | null; clearedScore?: number | null; decisionId?: string | null; reopenedAt?: number; reopenReason?: string | null }
export interface RiskCase {
  user: Person; userStatus: UserStatus; staffRole?: StaffRole | null; email?: string | null; emailDomain: string; joinedAt?: number; lastSignInAt?: number;
  publicBio?: string | null; profileFlags: string[]; score: number; level: RiskLevel; signals: RiskSignal[]; facts: RiskFacts;
  flag: RiskFlagState | null; signupBlocked: boolean; reports: RiskReport[]; decisions: RiskDecision[];
}
export interface RiskCounts { open: number; high: number; cleared30d: number; actioned30d: number; lastScoredAt?: number }
export interface RiskSettings {
  queueThreshold: number; highThreshold: number; newAccountDays: number;
  newRequestsPerHour: number; newRequestsPerDay: number; newFriendRequestsPerHour: number; newFriendRequestsPerDay: number;
  throttleHighRisk: boolean; dmScan: 'requests' | 'off'; updatedAt?: number; updatedBy?: Person | null; signupBlocks: number;
}
export type RiskAction = 'clear' | 'reopen' | 'warn' | 'restrict_messaging' | 'suspend' | 'remove';
export interface RiskActInput { userId: string; action: RiskAction; note?: string; internal?: string; days?: number | null; guideline?: GuidelineId; blockEmail?: boolean }
export interface RiskActResult { decisionId: string; friendRequestsCancelled?: number; messageRequestsHidden?: number; sessionsRevoked?: number; emailBlocked?: boolean }

/** Defaults in the migration (botguard_settings). Starting points for Jose to tune, not proven numbers. */
export const RISK_DEFAULTS: RiskSettings = {
  queueThreshold: 30, highThreshold: 60, newAccountDays: 7, newRequestsPerHour: 5, newRequestsPerDay: 15, newFriendRequestsPerHour: 10, newFriendRequestsPerDay: 30,
  throttleHighRisk: true, dmScan: 'requests', signupBlocks: 0,
};
export const RISK_LEVEL: Record<RiskLevel, { label: string; tone: 'bad' | 'warn' | 'mut' }> = { high: { label: 'High', tone: 'bad' }, review: { label: 'Review', tone: 'warn' }, low: { label: 'Low', tone: 'mut' } };
export const RISK_STATUS: Record<RiskStatus, { label: string; tone: 'y' | 'ok' | 'info' }> = { open: { label: 'Needs review', tone: 'y' }, cleared: { label: 'Real person', tone: 'ok' }, actioned: { label: 'Actioned', tone: 'info' } };
export const RISK_FILTERS: { v: RiskFilter; label: string }[] = [
  { v: 'open', label: 'Needs review' }, { v: 'high', label: 'High' }, { v: 'cleared', label: 'Real people' }, { v: 'actioned', label: 'Actioned' }, { v: 'all', label: 'All' },
];
export const levelOf = (score: number, s: Pick<RiskSettings, 'queueThreshold' | 'highThreshold'> = RISK_DEFAULTS): RiskLevel => (score >= s.highThreshold ? 'high' : score >= s.queueThreshold ? 'review' : 'low');

/** Every signal the database can raise: the same label it sends, plus why it matters (the "How scores work" legend). */
export const SIGNAL_INFO: Record<string, { label: string; points: string; why: string; text?: boolean; trust?: boolean }> = {
  reports: { label: 'Reported for spam, scam or a fake account', points: '+15 each, max +45', why: 'Members reporting the same account independently is the strongest signal we have.' },
  reports_other: { label: 'Other reports', points: '+10', why: 'Two or more people reported this account for other reasons.' },
  friend_burst: { label: 'Many friend requests in 24 hours', points: '+10 / +20', why: '10+ (or 20+) requests in a day is unusual for a new member.' },
  friend_ignored: { label: 'Most friend requests are not accepted', points: '+15', why: 'People who don’t know the account don’t accept it.' },
  request_burst: { label: 'Many message requests to people who aren’t friends', points: '+10 / +20', why: 'Mass messaging strangers is how most spam and scams start.' },
  requests_deleted: { label: 'People deleted their message requests', points: '+10 / +20', why: 'Recipients chose to delete rather than accept.' },
  hit_limits: { label: 'Reached the new-account limits', points: '+10', why: 'Sent as many requests as a new account is allowed.' },
  dm_contact: { label: 'Asked people to move to another app or shared a phone number', points: '+10 / +20', why: 'Scams try to move people off HYBRD (WhatsApp, Telegram…) where we can’t protect them.', text: true },
  dm_payment: { label: 'Mentioned payments (Cash App, Venmo, gift cards…)', points: '+15 / +25', why: 'Money requests from strangers are a common scam pattern.', text: true },
  dm_crypto: { label: 'Mentioned crypto, investing or a wallet address', points: '+15 / +25', why: '“Investment” and crypto pitches from strangers are a common scam pattern.', text: true },
  dm_links: { label: 'Sent links to people who aren’t friends', points: '+10', why: 'Links in message requests to 3+ people.', text: true },
  same_message: { label: 'Sent the same message to many people', points: '+15 / +25', why: 'Copy-pasted message requests to 3+ (or 8+) people.', text: true },
  profile_text: { label: 'Public bio or name points people elsewhere or to money', points: '+10 to +20', why: 'Public bio or display name mentions other apps, phone numbers, payments or crypto.' },
  no_training: { label: 'Lots of outreach, no workouts logged', points: '+10', why: 'A fitness app account that only reaches out to people. Only synced workouts count, so check before acting.' },
  new_and_fast: { label: 'New account reaching out fast', points: '+10', why: 'A brand-new account sending 5+ requests in a day.' },
  disposable_email: { label: 'Throwaway email address', points: '+10', why: 'Signed up with a known throwaway inbox provider.' },
  lookalikes: { label: 'Similar accounts joined at the same time', points: '+15', why: 'Several accounts with the same name pattern created within 30 minutes.' },
  numbered_name: { label: 'Username ends in a long number', points: '+5', why: 'Weak on its own; common for auto-made accounts (and for real people too).' },
  prior_decision: { label: 'Earlier spam or fake-account decision', points: '+15', why: 'A standing warning, restriction or suspension for spam or fake accounts.' },
  verified: { label: 'Verified by HYBRD staff', points: '−25', why: 'Staff checked this person.', trust: true },
  trains: { label: 'Logs workouts', points: '−10', why: '5+ synced workouts or routes.', trust: true },
  friends: { label: 'Has accepted friendships', points: '−5', why: '5+ people accepted them as a friend.', trust: true },
  established: { label: 'Account older than 60 days', points: '−5', why: 'Older account with no spam reports.', trust: true },
};
export const FLAG_LABEL: Record<string, string> = { contact: 'another app', phone: 'a phone number', payment: 'payments', crypto: 'crypto or investing', link: 'a link' };

export const RISK_ACTIONS: Record<RiskAction, { label: string; verb: string; sub: string; tone: 'ok' | 'caution' | 'danger' | 'mut'; icon: string; perm: Perm; guideline?: GuidelineId; days?: boolean; note?: boolean }> = {
  clear: { label: 'Real person', verb: 'Mark as real person', sub: 'Takes them out of the queue. They come back only if a new spam or scam report arrives or the score clearly rises.', tone: 'ok', icon: 'check', perm: 'cases' },
  reopen: { label: 'Re-open', verb: 'Re-open review', sub: 'Puts them back in the queue.', tone: 'mut', icon: 'refresh', perm: 'cases' },
  warn: { label: ENFORCE.warn.label, verb: ENFORCE.warn.verb, sub: ENFORCE.warn.sub, tone: 'caution', icon: ENFORCE.warn.icon, perm: 'warn', guideline: 'spam', note: true },
  restrict_messaging: { label: ENFORCE.restrict_messaging.label, verb: ENFORCE.restrict_messaging.verb, sub: ENFORCE.restrict_messaging.sub, tone: 'caution', icon: ENFORCE.restrict_messaging.icon, perm: 'restrict_messaging', guideline: 'spam', days: true, note: true },
  suspend: { label: ENFORCE.suspend.label, verb: ENFORCE.suspend.verb, sub: ENFORCE.suspend.sub, tone: 'danger', icon: ENFORCE.suspend.icon, perm: 'suspend', guideline: 'spam', days: true, note: true },
  remove: { label: 'Ban & remove', verb: 'Remove account', sub: 'Owners only. Terminates the account, cancels its pending friend requests, hides its unanswered message requests and signs it out everywhere. They can still sign in to see the decision and appeal.', tone: 'danger', icon: 'ban', perm: 'terminate', guideline: 'authentic', note: true },
};
export const RISK_ACTION_ORDER: RiskAction[] = ['clear', 'warn', 'restrict_messaging', 'suspend', 'remove'];

/** What the console offers. Mirrors admin_risk_act(): never yourself or staff; remove is owner-only; notes like admin_enforce. */
export function validateRiskAct(i: RiskActInput, role: StaffRole, meId: string, target?: { staffRole?: StaffRole | null }): string | null {
  const a = RISK_ACTIONS[i.action]; if (!a) return 'Unknown action.';
  if (i.userId === meId) return 'You can’t take action on your own account.';
  if (target?.staffRole) return 'Staff accounts aren’t part of Bot & scam watch.';
  if (!can(role, a.perm)) return i.action === 'remove' ? 'Only an owner can remove an account. Restrict or suspend now and leave a note for an owner.' : 'You don’t have permission to do this.';
  if ((i.internal || '').length > NOTE_LIMITS.internal) return 'The internal note is too long.';
  if (a.note) {
    const n = (i.note || '').trim().length;
    if (n < NOTE_LIMITS.min || n > NOTE_LIMITS.max) return 'Write the message the person will see (5 to 500 characters).';
    if (i.guideline && !GUIDELINES.some((g) => g.id === i.guideline)) return 'Choose the guideline that was broken.';
  }
  if (a.days) { const d = Number(i.days); if (!Number.isInteger(d) || d < 1 || d > MAX_DAYS) return 'Choose 1 to 365 days.'; }
  return null;
}
/** Starting message for the person (staff edit it). Uses the guideline templates the rest of the console uses. */
export function riskNoteTemplate(a: RiskAction, days?: number | null, guideline?: GuidelineId): string {
  const g = guideline || RISK_ACTIONS[a].guideline || 'spam';
  if (a === 'warn') return 'This is a warning: messages or requests you sent look like spam to other members, which breaks our “' + (GUIDELINES.find((x) => x.id === g)?.title || 'Community') + '” guideline. Please review the Community Guidelines.';
  if (a === 'restrict_messaging' || a === 'suspend') return noteTemplate(a, g, days);
  if (a === 'remove') return noteTemplate('terminate', g);
  return '';
}
/** Mirrors the botguard_settings check constraint. */
export function validateRiskSettings(s: RiskSettings): string | null {
  const int = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
  if (!int(s.queueThreshold, 10, 90)) return 'Queue score must be 10 to 90.';
  if (!int(s.highThreshold, 20, 100) || s.highThreshold <= s.queueThreshold) return 'High score must be 20 to 100 and above the queue score.';
  if (!int(s.newAccountDays, 0, 60)) return 'New-account period must be 0 to 60 days.';
  if (!int(s.newRequestsPerHour, 1, 50) || !int(s.newRequestsPerDay, 1, 200) || s.newRequestsPerDay < s.newRequestsPerHour) return 'Message-request limits: 1–50 an hour, 1–200 a day, and the day limit can’t be below the hour limit.';
  if (!int(s.newFriendRequestsPerHour, 1, 50) || !int(s.newFriendRequestsPerDay, 1, 200) || s.newFriendRequestsPerDay < s.newFriendRequestsPerHour) return 'Friend-request limits: 1–50 an hour, 1–200 a day, and the day limit can’t be below the hour limit.';
  if (s.dmScan !== 'requests' && s.dmScan !== 'off') return 'Choose how message requests are checked.';
  return null;
}
/** JS mirror of botguard_text_flags() (demo + tests). The database version is the one that counts. */
export function textFlags(t: string | null | undefined): string[] {
  const raw = t || ''; const x = raw.toLowerCase(); const out: string[] = [];
  if (/(whats ?app|wa\.me\/|telegram|\bt\.me\/|snap ?chat|\bsnap:|\bkik\b|signal app|wechat|\bline id|viber|discord\.gg|text me (at|on)|(dm|message|add|hit) me (on|at) (ig|insta|instagram|snap|tg|wa)|\bmy (ig|insta|snap|tg|wa)\b)/.test(x)) out.push('contact');
  if (/(\+\d{1,3}[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/.test(x) || /\+\d{9,15}\b/.test(x)) out.push('phone');
  if (/(cash ?app|\$[a-z][a-z0-9_]{2,}|venmo|zelle|paypal|western union|moneygram|gift ?cards?|wire (me|transfer)|send (me )?(money|cash)|bank details|routing number)/.test(x)) out.push('payment');
  if (/(bitcoin|\bbtc\b|usdt|ethereum|\beth\b|crypto|forex|binance|coinbase|metamask|trust ?wallet|seed phrase|investment (plan|platform|opportunity)|double your|guaranteed (profit|returns?)|passive income)/.test(x)
    || /\b(bc1[a-z0-9]{25,59}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|0x[0-9a-fA-F]{40}|T[1-9A-HJ-NP-Za-km-z]{33})\b/.test(raw)) out.push('crypto');
  if (/(https?:\/\/|www\.|\b[a-z0-9-]{2,}\.(com|net|org|io|xyz|top|click|link|ly|co|app|site|online|shop|live|info|biz|vip)(\/|\b))/.test(x)) out.push('link');
  return out;
}
export const sumPoints = (sig: RiskSignal[]) => Math.max(0, Math.min(100, sig.reduce((a, s) => a + s.points, 0)));
export const riskSignals = (sig: RiskSignal[]) => [...sig].sort((a, b) => b.points - a.points);

// ---------- server JSON → types ----------
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ts = (s?: string | null) => (s ? Date.parse(s) : undefined);
const person = (p: J | null | undefined): Person | null => (p && p.id ? { id: p.id, name: p.name || 'HYBRD user', username: p.username || null, verified: !!p.verified, avatarPath: p.avatar_path || null } : null);
const sigs = (a: unknown): RiskSignal[] => (Array.isArray(a) ? a.map((s: J) => ({ key: String(s.key), points: Number(s.points) || 0, label: String(s.label || SIGNAL_INFO[s.key]?.label || s.key), detail: s.detail ?? null })) : []);
export const mapRiskRow = (r: J): RiskRow => ({
  user: person(r.user) || { id: '', name: 'Deleted account' }, score: Number(r.score) || 0, level: r.level, status: r.status, signals: sigs(r.signals),
  firstFlaggedAt: ts(r.first_flagged_at) || 0, lastScoredAt: ts(r.last_scored_at) || 0, reviewedAt: ts(r.reviewed_at), reviewedBy: person(r.reviewed_by),
  reopenedAt: ts(r.reopened_at), reopenReason: r.reopen_reason ?? null, joinedAt: ts(r.joined_at), userStatus: r.user_status || 'active',
});
export const mapRiskQueue = (j: J): RiskQueue => ({ refreshed: Number(j?.refreshed || 0), at: ts(j?.at) || Date.now(), rows: (j?.rows || []).map(mapRiskRow) });
const n = (v: unknown) => Number(v) || 0;
export const mapRiskFacts = (f: J | null | undefined): RiskFacts => ({
  ageDays: n(f?.age_days), newAccount: !!f?.new_account, textSignals: f?.text_signals !== false,
  friendRequests24h: n(f?.friend_requests_24h), friendRequests14d: n(f?.friend_requests_14d), friendRequestsAnswered14d: n(f?.friend_requests_answered_14d), friendRequestsAccepted14d: n(f?.friend_requests_accepted_14d),
  messageRequests24h: n(f?.message_requests_24h), messageRequests30d: n(f?.message_requests_30d), messageRequestsDeleted30d: n(f?.message_requests_deleted_30d),
  patternPeople: { contact: n(f?.pattern_people?.contact), payment: n(f?.pattern_people?.payment), crypto: n(f?.pattern_people?.crypto), link: n(f?.pattern_people?.link) },
  sameMessagePeople: n(f?.same_message_people), workouts: n(f?.workouts), friends: n(f?.friends), spamReporters60d: n(f?.spam_reporters_60d), otherReporters60d: n(f?.other_reporters_60d),
});
const caseStatus = (s: string): CaseStatus => (s === 'reviewing' ? 'in_review' : s === 'actioned' ? 'resolved' : (s as CaseStatus));
export const mapRiskCase = (j: J): RiskCase => ({
  user: person(j.user) || { id: '', name: 'Deleted account' }, userStatus: j.user_status || 'active', staffRole: j.staff_role || null, email: j.email ?? null, emailDomain: j.email_domain || '',
  joinedAt: ts(j.joined_at), lastSignInAt: ts(j.last_sign_in_at), publicBio: j.public_bio ?? null, profileFlags: Array.isArray(j.profile_flags) ? j.profile_flags : [],
  score: n(j.score), level: j.level || 'low', signals: sigs(j.signals), facts: mapRiskFacts(j.facts),
  flag: j.flag ? { status: j.flag.status, firstFlaggedAt: ts(j.flag.first_flagged_at) || 0, reviewedAt: ts(j.flag.reviewed_at), reviewedBy: person(j.flag.reviewed_by), clearedScore: j.flag.cleared_score ?? null, decisionId: j.flag.decision_id ?? null, reopenedAt: ts(j.flag.reopened_at), reopenReason: j.flag.reopen_reason ?? null } : null,
  signupBlocked: !!j.signup_blocked,
  reports: (j.reports || []).map((r: J) => ({ store: r.store, id: r.id, reason: r.reason, targetType: r.target_type, status: caseStatus(r.status), createdAt: ts(r.created_at) || 0 })),
  decisions: (j.decisions || []).map((d: J) => ({ id: d.id, action: d.action, guideline: d.guideline, note: d.note, internal: d.internal, endsAt: ts(d.ends_at), reversedAt: ts(d.reversed_at), createdAt: ts(d.created_at) || 0, moderator: person(d.moderator) })),
});
export const mapRiskCounts = (j: J | null | undefined): RiskCounts => ({ open: n(j?.open), high: n(j?.high), cleared30d: n(j?.cleared_30d), actioned30d: n(j?.actioned_30d), lastScoredAt: ts(j?.last_scored_at) });
export const mapRiskSettings = (j: J): RiskSettings => ({
  queueThreshold: n(j.queue_threshold), highThreshold: n(j.high_threshold), newAccountDays: n(j.new_account_days),
  newRequestsPerHour: n(j.new_requests_per_hour), newRequestsPerDay: n(j.new_requests_per_day), newFriendRequestsPerHour: n(j.new_friend_requests_per_hour), newFriendRequestsPerDay: n(j.new_friend_requests_per_day),
  throttleHighRisk: !!j.throttle_high_risk, dmScan: j.dm_scan === 'off' ? 'off' : 'requests', updatedAt: ts(j.updated_at), updatedBy: person(j.updated_by), signupBlocks: n(j.signup_blocks),
});
export const riskSettingsToServer = (s: RiskSettings) => ({
  queue_threshold: s.queueThreshold, high_threshold: s.highThreshold, new_account_days: s.newAccountDays,
  new_requests_per_hour: s.newRequestsPerHour, new_requests_per_day: s.newRequestsPerDay, new_friend_requests_per_hour: s.newFriendRequestsPerHour, new_friend_requests_per_day: s.newFriendRequestsPerDay,
  throttle_high_risk: s.throttleHighRisk, dm_scan: s.dmScan,
});
export const mapRiskAct = (j: J): RiskActResult => ({ decisionId: j?.decision_id, friendRequestsCancelled: j?.friend_requests_cancelled, messageRequestsHidden: j?.message_requests_hidden, sessionsRevoked: j?.sessions_revoked, emailBlocked: j?.email_blocked });
