// Staff console DEMO backend — Local mode only (a copy of HYBRD with no server). Clearly labelled sample people and cases,
// stored on this device. It follows the same rules as the database (./core mirrors them) so the console can be tried
// end to end. It is never used when a backend is configured, so demo passwords can't open a real console.
import { GUIDELINES, type GuidelineId } from '../lib/safety';
import type { DemoCase as SupportDemoCase } from '../lib/support';
import type { AdminBackend } from './api';
import type { AudienceInsights, InsightRange } from '../lib/insights';
import { DemoCode, type CodeDemoState } from './codeDemo';
import { demoId, demoUnreadForStaff, HELP_STATUSES, nextDemoNumber, parseTicketNumber, readHelpDemo, ticketCode, writeHelpDemo, type DemoHelpMessage, type DemoHelpTicket, type HelpDemoState, type HelpStatus, type KV as HelpKV } from '../lib/help';
import { artUrl } from '../lib/socialArt';
import { levelOf, RISK_ACTIONS, sumPoints, textFlags, validateRiskAct, validateRiskSettings, type RiskActInput, type RiskActResult, type RiskCase, type RiskCounts, type RiskFacts, type RiskFilter, type RiskQueue, type RiskRow, type RiskSettings } from './riskCore';
import { RISK_DEMO_USERS, seedRiskDemo, type RiskDemoFlag, type RiskDemoState } from './riskDemo';
import {
  can, canActOn, filterCases, liftable, userStatusFrom, validateEnforce, ENFORCE,
  type AppealRow, type CaseDetail, type CaseEvent, type CaseFilter, type CaseKind, type CaseRow, type CaseStatus, type CaseStore, type Dashboard, type Decision,
  helpStatusMatches, HELP_REPLY_MAX, type HelpCounts, type HelpQuery, type HelpTicketDetail, type HelpTicketRow,
  type EnforceInput, type LogEntry, type Me, type Person, type StaffMember, type StaffRole, type UserDetail, type UserFilter, type UserRow, type UserStatus,
} from './core';

const DAY = 86_400_000, H = 3_600_000;
export const DEMO_ACCOUNTS = [
  { email: 'owner@demo.hybrd', password: 'hybrd-owner', role: 'owner' as const, label: 'Owner' },
  { email: 'moderator@demo.hybrd', password: 'hybrd-mod', role: 'moderator' as const, label: 'Moderator' },
  { email: 'athlete@demo.hybrd', password: 'hybrd-athlete', role: null, label: 'Not staff' },
];
export const DEMO_ME_ID = 'demo-me';

interface DUser { id: string; username: string | null; displayName: string | null; email: string; verified: boolean; verifiedAt?: number; createdAt: number; bio?: string; privacy?: string; isMinor?: boolean; friends: number; posts: number; paused?: boolean }
interface DCase { store: CaseStore; id: string; kind: CaseKind; category: string; title: string; details?: string; targetType?: string | null; targetUserId?: string | null; reporterId?: string | null; status: CaseStatus; priority: 0 | 1 | 2; assigneeId?: string | null; createdAt: number; resolvedAt?: number; reply?: string; snapshot?: Record<string, unknown> | null; context?: Record<string, unknown> | null; occurredAt?: number; contentRemoved?: boolean | null; reportCount?: number; fromDevice?: boolean }
interface DEvent { id: string; store: CaseStore; caseId: string; actorId: string | null; kind: CaseEvent['kind']; body?: string | null; data?: Record<string, unknown> | null; createdAt: number }
interface DAction { id: string; moderatorId: string | null; targetId: string | null; action: string; guideline?: string | null; note?: string | null; internal?: string | null; endsAt?: number; reversedAt?: number; acknowledgedAt?: number; decisionId?: string | null; reportStore?: string | null; reportId?: string | null; contentType?: string | null; contentPreview?: string | null; createdAt: number }
interface DAppeal { id: string; decisionId: string; userId: string; body: string; status: string; createdAt: number }
export interface AdminDemoState { v: 1; users: DUser[]; staff: { userId: string; role: StaffRole; createdAt: number; addedBy?: string | null }[]; cases: DCase[]; events: DEvent[]; actions: DAction[]; appeals: DAppeal[]; session: string | null; imported: string[]; risk?: RiskDemoState }
export interface AdminDemoDeps {
  load(): AdminDemoState | null; save(s: AdminDemoState): void; now?: () => number;
  /** Cases filed with Help › Report a problem / Misconduct claim on this device (demo). */
  deviceCases?: () => SupportDemoCase[];
  /** A decision on "You (this device)": mirrored into the app's safety demo so the warning / suspension screens can be tried. */
  onDeviceDecision?: (d: { kind: 'warn' | 'restrict_messaging' | 'suspend' | 'terminate'; guideline: GuidelineId; note: string; days?: number }) => Promise<void>;
  /** Code section demo (lock + drafts) storage on this device. */
  /** Help Center chat store on this device (the app's Help Center demo writes the same key). */
  helpKV?: HelpKV;
  codeLoad?: () => CodeDemoState | null; codeSave?: (s: CodeDemoState) => void; codeIterations?: number;
}
const err = (code: string, msg: string) => new Error(code + ': ' + msg);
let seq = 0;
const nid = (p: string, now: number) => p + '-' + now.toString(36) + (seq++).toString(36);

export function seedAdminDemo(now: number): AdminDemoState {
  const u = (id: string, username: string | null, displayName: string | null, email: string, ago: number, x: Partial<DUser> = {}): DUser => ({ id, username, displayName, email, verified: false, createdAt: now - ago, friends: 0, posts: 0, ...x });
  const users: DUser[] = [
    u('demo-owner', 'jose.hybrd', 'José Cruz', 'owner@demo.hybrd', 40 * DAY, { friends: 12, posts: 9 }),
    u('demo-mod', 'taylor.mod', 'Taylor (moderator)', 'moderator@demo.hybrd', 20 * DAY, { friends: 3, posts: 1 }),
    u('demo-athlete', 'sample.athlete', 'Avery Athlete', 'athlete@demo.hybrd', 9 * DAY, { friends: 5, posts: 4 }),
    u(DEMO_ME_ID, 'you.demo', 'You (this device)', 'you@this.device', 2 * DAY, { bio: 'The demo person on this device. Actions here show up in the app’s demo.', friends: 3, posts: 2 }),
    u('s-maya', 'sample.maya', 'Maya R.', 'maya@sample.test', 30 * DAY, { bio: 'Trail runner. Training for a spring 50K.', friends: 41, posts: 63 }),
    u('s-leo', 'sample.leo', 'Leo K.', 'leo@sample.test', 28 * DAY, { verified: true, verifiedAt: now - 10 * DAY, bio: 'HYROX doubles. Wall balls are my nemesis.', friends: 88, posts: 120 }),
    u('s-rivera', 'sample.rivera', 'Coach Rivera', 'rivera@sample.test', 35 * DAY, { verified: true, verifiedAt: now - 20 * DAY, bio: 'Strength coach. Form tips every week.', friends: 230, posts: 310 }),
    u('s-fastgains', 'sample.fastgains', 'FastGains Store', 'gains@sample.test', 3 * DAY, { bio: 'Best supplements, DM for deals', friends: 0, posts: 14 }),
    u('s-rival', 'sample.rival', 'Rival Runner', 'rival@sample.test', 12 * DAY, { friends: 7, posts: 22 }),
    u('s-quiet', 'sample.quietrunner', 'Quiet Runner', 'quiet@sample.test', 15 * DAY, { friends: 4, posts: 6 }),
    u('s-pacebot', 'sample.pacebot', 'Pace Bot', 'pace@sample.test', 6 * DAY, { friends: 2, posts: 31 }),
    u('s-fakecoach', 'sample.riveracoach', 'Coach Rivera Official', 'fake@sample.test', 1 * DAY, { bio: 'Official account. Paid plans in DMs.', friends: 0, posts: 3 }),
    u('s-cooldown', 'sample.cooldown', 'Cool Down', 'cool@sample.test', 18 * DAY, { friends: 9, posts: 17 }),
    u('s-troll', 'sample.oldtroll', 'Old Troll', 'troll@sample.test', 50 * DAY, { friends: 1, posts: 40 }),
    u('s-newbie', null, null, 'newbie@sample.test', 4 * H, {}),
  ];
  const c = (x: Omit<DCase, 'status' | 'createdAt'> & { status?: CaseStatus; ago: number }): DCase => { const { ago, ...rest } = x; return { status: 'open', createdAt: now - ago, ...rest }; };
  const cases: DCase[] = [
    c({ store: 'case', id: 'mc-1', kind: 'misconduct', category: 'harassment', title: 'Keeps insulting my runs in comments', details: 'For two weeks @sample.rival comments on every run I post calling me slow and fat. I blocked them on one account and they came back. Screens in my posts.', targetType: 'user', targetUserId: 's-rival', reporterId: 's-maya', priority: 1, ago: 5 * H, occurredAt: now - 2 * DAY }),
    c({ store: 'case', id: 'mc-2', kind: 'misconduct', category: 'minor_safety', title: 'Adult asking a teen for private chats', details: 'Someone in the 5K challenge comments asked my 15-year-old to move to another app. Please look urgently.', targetType: 'user', targetUserId: 's-pacebot', reporterId: 's-quiet', priority: 0, ago: 40 * 60_000 }),
    c({ store: 'case', id: 'mc-3', kind: 'misconduct', category: 'impersonation', title: 'Fake Coach Rivera account selling plans', details: '@sample.riveracoach uses Coach Rivera’s name and photos and asks for payment in DMs.', targetType: 'user', targetUserId: 's-fakecoach', reporterId: 's-rivera', priority: 2, assigneeId: 'demo-mod', status: 'in_review', ago: 20 * H }),
    c({ store: 'case', id: 'mc-4', kind: 'misconduct', category: 'cheating', title: 'Car-speed “runs” on the leaderboard', details: 'Pace Bot logs 2:30/mi runs every day. Looks like driving with GPS on.', targetType: 'user', targetUserId: 's-pacebot', reporterId: 's-leo', priority: 2, ago: 2 * DAY }),
    c({ store: 'case', id: 'ai-1', kind: 'app_issue', category: 'gps', title: 'GPS stops when the screen locks', details: 'On iPhone the distance stops after the screen turns off and then jumps.', reporterId: 's-maya', priority: 2, ago: 3 * H, context: { build: '2026.12.10-voicefix', platform: 'iOS', browser: 'Safari', installed: true, online: true, screen: '/record' } }),
    c({ store: 'case', id: 'ai-2', kind: 'app_issue', category: 'crash', title: 'Blank screen after the update', details: 'Opened HYBRD and only saw the logo. Closing and reopening twice fixed it.', reporterId: 's-cooldown', priority: 1, ago: 9 * H, context: { build: '2026.12.10-voiceguide', platform: 'Android', browser: 'Samsung Internet', installed: true, online: true, screen: '/' } }),
    c({ store: 'case', id: 'ai-3', kind: 'app_issue', category: 'suggestion', title: 'Rowing machine workouts please', details: 'Would love an indoor rowing mode with split times.', reporterId: 's-leo', priority: 2, ago: 3 * DAY, status: 'resolved', resolvedAt: now - DAY, reply: 'Thanks Leo! It’s on our list for early next year.', context: { build: '2026.12.10-meditate', platform: 'macOS', browser: 'Chrome', installed: false, online: true, screen: '/train' } }),
    c({ store: 'case', id: 'ai-4', kind: 'app_issue', category: 'sync', title: 'Workout from yesterday missing', details: 'Logged a strength workout offline on my phone, it never showed up on my laptop.', reporterId: 's-quiet', priority: 2, ago: 26 * H, context: { build: '2026.12.10-voicefix', platform: 'Android', browser: 'Chrome', installed: true, online: false, screen: '/train/log' } }),
    c({ store: 'social', id: 'rp-1', kind: 'report', category: 'spam', title: 'Post report', targetType: 'post', targetUserId: 's-fastgains', reporterId: 's-maya', priority: 2, ago: 6 * H, snapshot: { text: '🔥 50% off SHRED stack 🔥 link in bio, DM me for the code!!!' }, reportCount: 4, contentRemoved: false }),
    c({ store: 'messages', id: 'rp-2', kind: 'report', category: 'harassment', title: 'Message report', targetType: 'message', targetUserId: 's-rival', reporterId: 's-maya', priority: 1, ago: 8 * H, snapshot: { messages: [{ body: 'You’ll never finish that 50K, quit embarrassing yourself.' }, { body: 'Everyone in the club laughs at your pace.' }] }, contentRemoved: false }),
    c({ store: 'social', id: 'rp-3', kind: 'report', category: 'self_harm', title: 'Comment report', targetType: 'comment', targetUserId: 's-quiet', reporterId: 's-leo', priority: 0, ago: 70 * 60_000, snapshot: { body: 'Sometimes I don’t see the point of any of this anymore.' }, contentRemoved: false }),
    c({ store: 'social', id: 'rp-4', kind: 'report', category: 'impersonation', title: 'User report', targetType: 'user', targetUserId: 's-fakecoach', reporterId: 's-rivera', priority: 2, ago: 22 * H, reportCount: 2 }),
  ];
  const actions: DAction[] = [
    { id: 'ma-1', moderatorId: 'demo-owner', targetId: 's-troll', action: 'terminate', guideline: 'hate', note: 'Repeated slurs in comments after two suspensions.', internal: 'Third strike.', createdAt: now - 9 * DAY },
    { id: 'ma-2', moderatorId: 'demo-mod', targetId: 's-cooldown', action: 'suspend', guideline: 'respect', note: 'Piling on another member in comments.', endsAt: now + 4 * DAY, createdAt: now - 3 * DAY },
    { id: 'ma-3', moderatorId: 'demo-mod', targetId: 's-rival', action: 'warn', guideline: 'respect', note: 'Mocking someone’s pace breaks our Respect people guideline.', acknowledgedAt: now - 5 * DAY, createdAt: now - 6 * DAY },
    { id: 'ma-4', moderatorId: 'demo-owner', targetId: 's-rivera', action: 'verify', internal: 'Certified coach, ID checked.', createdAt: now - 20 * DAY },
    { id: 'ma-5', moderatorId: 'demo-owner', targetId: 's-leo', action: 'verify', internal: 'HYROX pro division athlete.', createdAt: now - 10 * DAY },
    { id: 'ma-6', moderatorId: 'demo-owner', targetId: 'demo-mod', action: 'staff_add', internal: 'moderator', createdAt: now - 19 * DAY },
  ];
  const appeals: DAppeal[] = [{ id: 'ap-1', decisionId: 'ma-2', userId: 's-cooldown', body: 'I was joking with a friend, we train together. Sorry if it looked bad.', status: 'submitted', createdAt: now - 2 * DAY }];
  const events: DEvent[] = cases.map((x) => ({ id: 'ev-' + x.id, store: x.store, caseId: x.id, actorId: x.reporterId || null, kind: 'created' as const, createdAt: x.createdAt }));
  events.push({ id: 'ev-mc3-a', store: 'case', caseId: 'mc-3', actorId: 'demo-owner', kind: 'assign', data: { to: 'demo-mod', to_name: 'Taylor (moderator)' }, createdAt: now - 19 * H });
  events.push({ id: 'ev-mc3-n', store: 'case', caseId: 'mc-3', actorId: 'demo-mod', kind: 'note', body: 'Asked Coach Rivera for proof of identity. Fake account created yesterday.', createdAt: now - 18 * H });
  return { v: 1, users, staff: [{ userId: 'demo-owner', role: 'owner', createdAt: now - 40 * DAY }, { userId: 'demo-mod', role: 'moderator', createdAt: now - 19 * DAY, addedBy: 'demo-owner' }], cases, events, actions, appeals, session: null, imported: [] };
}

export class DemoAdmin implements AdminBackend {
  readonly accounts = DEMO_ACCOUNTS;
  readonly kind = 'demo' as const;
  private s: AdminDemoState;
  private deps: AdminDemoDeps;
  private now: () => number;
  readonly code: DemoCode;
  constructor(deps: AdminDemoDeps) {
    this.deps = deps; this.now = deps.now || Date.now; this.s = deps.load() || seedAdminDemo(this.now()); this.importDevice();
    this.code = new DemoCode({ who: () => this.me(), person: (id) => { const p = this.person(id); return p ? { id: p.id, name: p.name, username: p.username ?? null } : null; }, load: deps.codeLoad, save: deps.codeSave, now: () => this.now(), iterations: deps.codeIterations });
  }
  private commit() { this.deps.save(this.s); }
  private importDevice() {
    for (const c of this.deps.deviceCases?.() || []) {
      if (this.s.imported.includes(c.id)) continue;
      this.s.imported.push(c.id);
      this.s.cases.unshift({ store: 'case', id: c.id, kind: c.kind, category: c.category, title: c.title, details: c.details, targetType: c.subjectId ? 'user' : null, targetUserId: c.subjectId && this.s.users.some((u) => u.id === c.subjectId) ? c.subjectId : null, reporterId: DEMO_ME_ID, status: 'open', priority: c.priority, createdAt: c.createdAt, context: c.context || null, occurredAt: c.occurredAt || undefined, fromDevice: true });
      this.s.events.push({ id: 'ev-' + c.id, store: 'case', caseId: c.id, actorId: DEMO_ME_ID, kind: 'created', createdAt: c.createdAt });
    }
    this.commit();
  }
  reset() {
    const session = this.s.session; this.s = seedAdminDemo(this.now()); this.s.session = session; this.commit(); this.code.reset();
    const h = readHelpDemo(this.hkv()); h.tickets = h.tickets.filter((t) => t.userId === DEMO_ME_ID); h.seeded = false; writeHelpDemo(this.hkv(), h); // keep this device's own chats
  }
  private role(id: string | null | undefined): StaffRole | null { return this.s.staff.find((x) => x.userId === id)?.role || null; }
  private me(): { userId: string; role: StaffRole } {
    const id = this.s.session; const role = this.role(id);
    if (!id || !role) throw err('not_staff', 'this account is not on the HYBRD staff list');
    return { userId: id, role };
  }
  private need(p: Parameters<typeof can>[1]) { const m = this.me(); if (!can(m.role, p)) throw err('owner_only', 'only an owner can do this'); return m; }
  private person(id: string | null | undefined): Person | null {
    const u = this.s.users.find((x) => x.id === id); if (!u) return null;
    // Local mode: drawn sample profile pictures (no real photos) so the chat avatars can be previewed; s-quiet has none → initials.
    const hue = [...u.id].reduce((a, c) => a + c.charCodeAt(0) * 7, 0) % 360;
    const ini = (u.displayName || u.email).split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
    return { id: u.id, name: u.displayName || u.email.split('@')[0], username: u.username, verified: u.verified, avatarUrl: u.id === 's-quiet' || u.id === DEMO_ME_ID ? undefined : artUrl('av:' + ini + ':' + hue) };
  }
  private ustatus(id: string): UserStatus { return this.s.users.find((u) => u.id === id)?.paused ? 'paused' : userStatusFrom(this.s.actions.filter((a) => a.targetId === id), this.now()); }
  private row(c: DCase): CaseRow {
    const a = this.s.events.filter((e) => e.store === c.store && e.caseId === c.id && e.kind === 'assign').pop();
    const asg = c.assigneeId ?? (a?.data?.to as string | null | undefined) ?? null;
    return { store: c.store, id: c.id, kind: c.kind, category: c.category, title: c.title, targetType: c.targetType, targetUser: this.person(c.targetUserId), reporter: this.person(c.reporterId), status: c.status, priority: c.priority, assignee: this.person(asg), createdAt: c.createdAt, reportCount: c.reportCount || 1,
      preview: c.snapshot ? String((c.snapshot as { text?: string; body?: string }).text || (c.snapshot as { body?: string }).body || ((c.snapshot as { messages?: { body: string }[] }).messages || [])[0]?.body || '') : c.details?.slice(0, 140) };
  }
  private findCase(store: CaseStore, id: string) { const c = this.s.cases.find((x) => x.store === store && x.id === id); if (!c) throw err('admin_not_found', 'case not found'); return c; }
  private ev(store: CaseStore, caseId: string, kind: CaseEvent['kind'], body?: string | null, data?: Record<string, unknown> | null) { this.s.events.push({ id: nid('ev', this.now()), store, caseId, actorId: this.s.session, kind, body: body || null, data: data || null, createdAt: this.now() }); }
  private act(a: Omit<DAction, 'id' | 'createdAt' | 'moderatorId'>) { const x: DAction = { id: nid('ma', this.now()), moderatorId: this.s.session, createdAt: this.now(), ...a }; this.s.actions.unshift(x); return x; }
  private meOut(): Me { const m = this.me(); const u = this.s.users.find((x) => x.id === m.userId)!; return { userId: m.userId, role: m.role, email: u.email, person: this.person(m.userId) }; }
  private log1(a: DAction): LogEntry { return { id: a.id, action: a.action, guideline: a.guideline, note: a.note, internal: a.internal, endsAt: a.endsAt, reversedAt: a.reversedAt, reportStore: a.reportStore, reportId: a.reportId, createdAt: a.createdAt, moderator: this.person(a.moderatorId), target: this.person(a.targetId) }; }

  // ---------- help tickets (Help Center chat). Shares one on-device store with the app's Help Center demo. ----------
  private memKV: HelpKV = (() => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => { m.set(k, v); } }; })();
  private hkv(): HelpKV { return this.deps.helpKV || this.memKV; }
  private helpState(): HelpDemoState { const s = readHelpDemo(this.hkv()); if (!s.seeded) { seedHelpDemo(s, this.now()); writeHelpDemo(this.hkv(), s); } return s; }
  private helpRow(t: DemoHelpTicket): HelpTicketRow {
    const vis = t.messages.filter((m) => !m.internal && m.kind === 'message');
    return { id: t.id, number: t.number, code: ticketCode(t.number), user: this.person(t.userId), topic: t.topic, subject: t.subject, status: t.status, priority: t.priority, assignee: this.person(t.assigneeId),
      createdAt: t.createdAt, lastMessageAt: t.lastMessageAt, unread: demoUnreadForStaff(t), lastFrom: (t.lastStaffMessageAt || 0) >= (t.lastUserMessageAt || 0) ? 'staff' : 'user',
      preview: vis[vis.length - 1]?.body.slice(0, 140), messages: vis.length };
  }
  private findHelp(s: HelpDemoState, id: string) { const t = s.tickets.find((x) => x.id === id); if (!t) throw err('help_not_found', 'ticket not found'); return t; }
  async helpCounts(): Promise<HelpCounts> {
    const m = this.need('cases'); const all = this.helpState().tickets; const act = all.filter((t) => t.status === 'open' || t.status === 'in_progress');
    return { open: all.filter((t) => t.status === 'open').length, inProgress: all.filter((t) => t.status === 'in_progress').length, unread: act.filter(demoUnreadForStaff).length, mine: act.filter((t) => t.assigneeId === m.userId).length };
  }
  async helpTickets(f: HelpQuery): Promise<HelpTicketRow[]> {
    const m = this.need('cases'); const q = (f.q || '').trim().toLowerCase(); const num = parseTicketNumber(f.q);
    return this.helpState().tickets
      .filter((t) => helpStatusMatches(f.status, t.status))
      .filter((t) => !f.assignee || (f.assignee === 'me' ? t.assigneeId === m.userId : !t.assigneeId))
      .filter((t) => {
        if (!q) return true; if (num !== null && t.number === num) return true;
        const p = this.person(t.userId);
        return (ticketCode(t.number) + ' ' + t.subject + ' ' + (p?.username || '') + ' ' + (p?.name || '')).toLowerCase().includes(q) || t.messages.some((x) => x.body.toLowerCase().includes(q));
      })
      .sort((a, b) => b.lastMessageAt - a.lastMessageAt).map((t) => this.helpRow(t));
  }
  async helpTicket(id: string): Promise<HelpTicketDetail> {
    this.need('cases'); const s = this.helpState(); const t = this.findHelp(s, id);
    t.staffReadAt = this.now(); writeHelpDemo(this.hkv(), s);
    const { preview: _p, messages: _m, ...row } = this.helpRow(t);
    return { ...row, unread: false, userStatus: this.s.users.some((u) => u.id === t.userId) ? this.ustatus(t.userId) : undefined, context: t.context || null, resolvedAt: t.resolvedAt, closedAt: t.closedAt,
      messages: t.messages.map((x) => ({ id: x.id, fromStaff: x.fromStaff, internal: !!x.internal, kind: x.kind, body: x.body, author: this.person(x.authorId), createdAt: x.createdAt })),
      otherTickets: s.tickets.filter((o) => o.userId === t.userId && o.id !== t.id).sort((a, b) => b.lastMessageAt - a.lastMessageAt).slice(0, 10).map((o) => ({ id: o.id, code: ticketCode(o.number), subject: o.subject, status: o.status, lastMessageAt: o.lastMessageAt })) };
  }
  async helpReply(id: string, body: string, internal = false) {
    const m = this.need('cases'); const s = this.helpState(); const t = this.findHelp(s, id); const now = this.now(); const b = body.trim();
    if (b.length < 1 || b.length > HELP_REPLY_MAX) throw err('help_body', 'write 1 to 2,000 characters');
    t.messages.push({ id: demoId('hm', now), fromStaff: true, internal, kind: 'message', body: b, createdAt: now, authorId: m.userId });
    t.staffReadAt = now; t.updatedAt = now;
    if (!internal) { t.lastMessageAt = now; t.lastStaffMessageAt = now; if (t.status === 'open') t.status = 'in_progress'; if (!t.assigneeId) t.assigneeId = m.userId; }
    writeHelpDemo(this.hkv(), s);
  }
  async helpUpdate(id: string, p: { status?: HelpStatus; assignee?: string | null }) {
    const m = this.need('cases'); const s = this.helpState(); const t = this.findHelp(s, id); const now = this.now();
    if (p.status && !HELP_STATUSES.includes(p.status)) throw err('help_invalid', 'status');
    if (p.assignee && !this.role(p.assignee)) throw err('help_invalid', 'assignee must be staff');
    if (p.status && p.status !== t.status) {
      t.status = p.status; t.updatedAt = now;
      t.resolvedAt = p.status === 'resolved' ? now : p.status === 'closed' ? t.resolvedAt : undefined; t.closedAt = p.status === 'closed' ? now : undefined;
      t.messages.push({ id: demoId('hm', now), fromStaff: true, kind: 'status', body: p.status === 'resolved' ? 'Marked resolved' : p.status === 'closed' ? 'Ticket closed' : p.status === 'open' ? 'Reopened' : 'In progress', createdAt: now, authorId: m.userId });
    }
    if (p.assignee === null && t.assigneeId) { t.assigneeId = null; t.updatedAt = now; t.messages.push({ id: demoId('hm', now), fromStaff: true, internal: true, kind: 'status', body: 'Unassigned', createdAt: now, authorId: m.userId }); }
    else if (p.assignee && p.assignee !== t.assigneeId) { t.assigneeId = p.assignee; t.updatedAt = now; t.messages.push({ id: demoId('hm', now), fromStaff: true, internal: true, kind: 'status', body: 'Assigned to ' + (this.person(p.assignee)?.name || 'staff'), createdAt: now, authorId: m.userId }); }
    writeHelpDemo(this.hkv(), s);
  }

  // ---------- Bot & scam watch (demo) ----------
  private risk(): RiskDemoState {
    if (this.s.risk?.v === 1) return this.s.risk;
    const now = this.now();
    for (const u of RISK_DEMO_USERS) if (!this.s.users.some((x) => x.id === u.id)) this.s.users.push({ id: u.id, username: u.username, displayName: u.displayName, email: u.email, verified: false, createdAt: now - u.ago, bio: u.bio, friends: u.friends, posts: u.posts });
    if (!this.s.actions.some((a) => a.id === 'ma-demo-giftcard')) {
      this.s.actions.push({ id: 'ma-demo-giftcard', moderatorId: 'demo-owner', targetId: 'b-giftcard', action: 'terminate', guideline: 'spam', note: 'Your account was removed for sending gift-card scam messages to members.', internal: 'Same gift-card message to 12 strangers, 4 reports', createdAt: now - 4 * DAY });
      this.s.actions.push({ id: 'ma-demo-giftcard-rm', moderatorId: 'demo-owner', targetId: 'b-giftcard', action: 'risk_remove', decisionId: 'ma-demo-giftcard', internal: 'Bot & scam watch clean-up: 3 pending friend requests cancelled, 9 message requests hidden, 1 sessions signed out, email blocked from signing up again.', createdAt: now - 4 * DAY });
    }
    // Sample member reports behind b-amy's "Reported for spam, scam or a fake account" signal (2 people), so the case page and Content reports agree.
    if (!this.s.cases.some((c) => c.id === 'rp-amy-1')) {
      this.s.cases.push(
        { store: 'messages', id: 'rp-amy-1', kind: 'report', category: 'scam', title: 'Message report', targetType: 'conversation', targetUserId: 'b-amy', reporterId: 's-maya', priority: 1, status: 'open', createdAt: now - 20 * H, snapshot: { messages: [{ body: 'Hi dear, I turned $500 into $5k with my BTC plan. Add me on Telegram @amytrades and I will show you how.' }] }, contentRemoved: false },
        { store: 'messages', id: 'rp-amy-2', kind: 'report', category: 'fake', title: 'Message report', targetType: 'conversation', targetUserId: 'b-amy', reporterId: 's-quiet', priority: 1, status: 'open', createdAt: now - 6 * H, snapshot: { messages: [{ body: 'Hi dear, I turned $500 into $5k with my BTC plan. Add me on Telegram @amytrades and I will show you how.' }] }, contentRemoved: false },
      );
    }
    this.s.risk = seedRiskDemo(now);
    this.commit();
    return this.s.risk;
  }
  private riskFacts(p: Partial<RiskFacts>): RiskFacts {
    return { ageDays: 0, newAccount: false, textSignals: this.risk().settings.dmScan !== 'off', friendRequests24h: 0, friendRequests14d: 0, friendRequestsAnswered14d: 0, friendRequestsAccepted14d: 0,
      messageRequests24h: 0, messageRequests30d: 0, messageRequestsDeleted30d: 0, patternPeople: { contact: 0, payment: 0, crypto: 0, link: 0 }, sameMessagePeople: 0, workouts: 0, friends: 0,
      spamReporters60d: 0, otherReporters60d: 0, ...p };
  }
  private riskSigs(f: RiskDemoFlag) { const off = this.risk().settings.dmScan === 'off'; return f.signals.filter((x) => !(off && /^(dm_|same_message)/.test(x.key))); }
  private riskRow(f: RiskDemoFlag): RiskRow {
    const sig = this.riskSigs(f); const score = sumPoints(sig); const u = this.s.users.find((x) => x.id === f.userId);
    return { user: this.person(f.userId) || { id: f.userId, name: 'Deleted account' }, score, level: levelOf(score, this.risk().settings), status: f.status, signals: sig, firstFlaggedAt: f.firstFlaggedAt, lastScoredAt: f.lastScoredAt,
      reviewedAt: f.reviewedAt, reviewedBy: this.person(f.reviewedBy), reopenedAt: f.reopenedAt, reopenReason: f.reopenReason ?? null, joinedAt: u?.createdAt, userStatus: this.ustatus(f.userId) };
  }
  private riskAfterLift(userId: string | null, decisionId: string, terminated: boolean) {
    const r = this.risk(); if (!userId) return;
    if (terminated) r.blocked = r.blocked.filter((x) => x !== userId);
    const f = r.flags.find((x) => x.userId === userId);
    if (f && f.status === 'actioned' && f.decisionId === decisionId) { f.status = 'cleared'; f.clearedScore = sumPoints(f.signals); f.reviewedAt = this.now(); f.reviewedBy = this.s.session; f.decisionId = null; }
  }
  async riskCounts(): Promise<RiskCounts> {
    this.me(); const rows = this.risk().flags.map((f) => this.riskRow(f)); const since = this.now() - 30 * DAY;
    return { open: rows.filter((r) => r.status === 'open').length, high: rows.filter((r) => r.status === 'open' && r.level === 'high').length,
      cleared30d: rows.filter((r) => r.status === 'cleared' && (r.reviewedAt || 0) > since).length, actioned30d: rows.filter((r) => r.status === 'actioned' && (r.reviewedAt || 0) > since).length,
      lastScoredAt: Math.max(...rows.map((r) => r.lastScoredAt)) };
  }
  async riskQueue(f: { status: RiskFilter; q?: string; refresh?: boolean }): Promise<RiskQueue> {
    this.me(); const q = (f.q || '').trim().toLowerCase();
    const rows = this.risk().flags.map((x) => this.riskRow(x))
      .filter((r) => f.status === 'all' || (f.status === 'high' ? r.status === 'open' && r.level === 'high' : r.status === f.status))
      .filter((r) => !q || r.user.name.toLowerCase().includes(q) || (r.user.username || '').includes(q))
      .sort((a, b) => b.score - a.score || b.firstFlaggedAt - a.firstFlaggedAt);
    return { refreshed: this.risk().flags.length, at: this.now(), rows };
  }
  async riskCase(userId: string): Promise<RiskCase> {
    const m = this.me(); const u = this.s.users.find((x) => x.id === userId); if (!u) throw err('admin_not_found', 'account not found');
    const r = this.risk(); const f = r.flags.find((x) => x.userId === userId); const sig = f ? this.riskSigs(f) : []; const score = sumPoints(sig);
    return {
      user: this.person(userId)!, userStatus: this.ustatus(userId), staffRole: this.role(userId), email: can(m.role, 'emails') ? u.email : null, emailDomain: u.email.split('@')[1] || '',
      joinedAt: u.createdAt, lastSignInAt: this.now() - 3 * H, publicBio: u.bio || null, profileFlags: textFlags((u.bio || '') + ' ' + (u.displayName || '')),
      score, level: levelOf(score, r.settings), signals: sig, facts: this.riskFacts({ friends: u.friends, ...(f?.facts || {}) }),
      flag: f ? { status: f.status, firstFlaggedAt: f.firstFlaggedAt, reviewedAt: f.reviewedAt, reviewedBy: this.person(f.reviewedBy), clearedScore: f.clearedScore ?? null, decisionId: f.decisionId ?? null, reopenedAt: f.reopenedAt, reopenReason: f.reopenReason ?? null } : null,
      signupBlocked: r.blocked.includes(userId),
      reports: this.s.cases.filter((c) => (c.store === 'social' || c.store === 'messages') && c.targetUserId === userId)
        .map((c) => ({ store: c.store as 'social' | 'messages', id: c.id, reason: c.category, targetType: c.targetType || 'user', status: c.status, createdAt: c.createdAt })),
      decisions: this.s.actions.filter((a) => a.targetId === userId).slice(0, 30)
        .map((a) => ({ id: a.id, action: a.action, guideline: a.guideline, note: a.note, internal: a.internal, endsAt: a.endsAt, reversedAt: a.reversedAt, createdAt: a.createdAt, moderator: this.person(a.moderatorId) })),
    };
  }
  async riskAct(i: RiskActInput): Promise<RiskActResult> {
    const m = this.me(); const u = this.s.users.find((x) => x.id === i.userId); if (!u) throw err('admin_not_found', 'account not found');
    const bad = validateRiskAct(i, m.role, m.userId, { staffRole: this.role(i.userId) });
    if (bad) throw err(i.userId === m.userId ? 'mod_self' : this.role(i.userId) ? 'staff_target' : i.action === 'remove' && m.role !== 'owner' ? 'owner_only' : 'admin_note', bad);
    const r = this.risk(); const now = this.now();
    let f = r.flags.find((x) => x.userId === i.userId);
    if (!f) { f = { userId: i.userId, signals: [], status: 'open', firstFlaggedAt: now, lastScoredAt: now, facts: {} }; r.flags.push(f); }
    if (i.action === 'clear' || i.action === 'reopen') {
      if (i.action === 'clear') { f.status = 'cleared'; f.clearedScore = sumPoints(f.signals); f.reopenedAt = undefined; f.reopenReason = null; }
      else { f.status = 'open'; f.reopenedAt = now; f.reopenReason = 'Re-opened by staff'; }
      f.reviewedAt = now; f.reviewedBy = m.userId;
      const a = this.act({ targetId: i.userId, action: i.action === 'clear' ? 'risk_clear' : 'risk_reopen', internal: i.internal?.trim() || null });
      this.commit(); return { decisionId: a.id };
    }
    const g = i.guideline || RISK_ACTIONS[i.action].guideline || 'spam';
    const res: RiskActResult = { decisionId: '' };
    if (i.action === 'remove') {
      res.decisionId = await this.enforce({ userId: i.userId, action: 'terminate', guideline: g, note: i.note || '', internal: i.internal });
      const p = f.pending || { friendRequests: 0, messageRequests: 0, sessions: 1 };
      res.friendRequestsCancelled = p.friendRequests; res.messageRequestsHidden = p.messageRequests; res.sessionsRevoked = p.sessions; res.emailBlocked = i.blockEmail !== false;
      f.pending = { friendRequests: 0, messageRequests: 0, sessions: 0 };
      if (res.emailBlocked && !r.blocked.includes(i.userId)) r.blocked.push(i.userId);
      this.act({ targetId: i.userId, action: 'risk_remove', decisionId: res.decisionId, internal: 'Bot & scam watch clean-up: ' + p.friendRequests + ' pending friend requests cancelled, ' + p.messageRequests + ' message requests hidden, ' + p.sessions + ' sessions signed out' + (res.emailBlocked ? ', email blocked from signing up again' : '') + '.' });
    } else {
      res.decisionId = await this.enforce({ userId: i.userId, action: i.action, guideline: g, note: i.note || '', internal: i.internal, days: i.days });
    }
    f.status = 'actioned'; f.decisionId = res.decisionId; f.reviewedAt = this.now(); f.reviewedBy = m.userId;
    this.commit(); return res;
  }
  async riskSettings(): Promise<RiskSettings> { this.me(); const r = this.risk(); return { ...r.settings, signupBlocks: r.blocked.length, updatedBy: this.person(r.settings.updatedBy?.id) }; }
  async insights(days: InsightRange): Promise<AudienceInsights> { this.need('staff'); const { demoInsights } = await import('./insightsDemo'); return demoInsights(days); }
  async setRiskSettings(s: RiskSettings): Promise<RiskSettings> {
    const m = this.need('staff'); const bad = validateRiskSettings(s); if (bad) throw err('admin_invalid', 'those settings are out of range');
    const r = this.risk(); const before = r.settings;
    const keys = ['queueThreshold', 'highThreshold', 'newAccountDays', 'newRequestsPerHour', 'newRequestsPerDay', 'newFriendRequestsPerHour', 'newFriendRequestsPerDay', 'throttleHighRisk', 'dmScan'] as const;
    const diff = keys.filter((k) => before[k] !== s[k]).map((k) => k + ' ' + before[k] + ' → ' + s[k]).join(', ') || 'no change';
    r.settings = { ...before, ...Object.fromEntries(keys.map((k) => [k, s[k]])), updatedAt: this.now(), updatedBy: this.person(m.userId) } as RiskSettings;
    this.act({ targetId: null, action: 'risk_settings', internal: 'Bot & scam watch settings changed: ' + diff });
    this.commit(); return this.riskSettings();
  }

  async restore() { if (!this.s.session) return null; return this.meOut(); }
  async signIn(email: string, password: string) {
    const acc = DEMO_ACCOUNTS.find((a) => a.email === email.trim().toLowerCase());
    if (!acc || acc.password !== password) throw new Error('Invalid login credentials');
    const u = this.s.users.find((x) => x.email === acc.email)!;
    if (!this.role(u.id)) throw err('not_staff', 'this account is not on the HYBRD staff list');
    this.s.session = u.id; this.commit();
    return this.meOut();
  }
  async signOut() { this.s.session = null; this.commit(); }
  async sendReset() { /* demo: nothing is sent */ }
  async whoami() { return this.meOut(); }
  async dashboard(): Promise<Dashboard> {
    this.me(); const now = this.now(); const act = (k: CaseKind) => this.s.cases.filter((c) => c.kind === k && (c.status === 'open' || c.status === 'in_review')).length;
    const live = this.s.actions.filter((a) => !a.reversedAt);
    return {
      misconductOpen: act('misconduct'), appIssuesOpen: act('app_issue'), reportsOpen: act('report'), appealsOpen: this.s.appeals.filter((a) => a.status === 'submitted' || a.status === 'under_review').length,
      urgentOpen: this.s.cases.filter((c) => c.priority === 0 && (c.status === 'open' || c.status === 'in_review')).length,
      unassignedOpen: this.s.cases.filter((c) => c.store === 'case' && (c.status === 'open' || c.status === 'in_review') && !this.row(c).assignee).length,
      suspendedUsers: new Set(live.filter((a) => a.action === 'suspend' && (a.endsAt || 0) > now).map((a) => a.targetId)).size,
      terminatedUsers: new Set(live.filter((a) => a.action === 'terminate').map((a) => a.targetId)).size,
      verifiedUsers: this.s.users.filter((u) => u.verified).length, warnings30d: this.s.actions.filter((a) => a.action === 'warn' && a.createdAt > now - 30 * DAY).length,
      totalUsers: this.s.users.length, staff: this.s.staff.length, recent: this.s.actions.slice(0, 8).map((a) => this.log1(a)),
    };
  }
  async cases(f: CaseFilter) { const m = this.me(); return filterCases(this.s.cases.map((c) => this.row(c)), f, m.userId); }
  async caseDetail(store: CaseStore, id: string): Promise<CaseDetail> {
    this.me(); const c = this.findCase(store, id); const t = c.targetUserId ? this.person(c.targetUserId) : null;
    return { ...this.row(c), details: c.details || null, occurredAt: c.occurredAt, context: c.context || null, snapshot: c.snapshot || null, resolvedAt: c.resolvedAt, reply: c.reply || null, contentRemoved: c.contentRemoved ?? null,
      target: t ? { ...t, status: this.ustatus(t.id), warnings: this.s.actions.filter((a) => a.targetId === t.id && a.action === 'warn' && !a.reversedAt).length, staffRole: this.role(t.id) } : null,
      events: this.s.events.filter((e) => e.store === store && e.caseId === id).sort((a, b) => a.createdAt - b.createdAt).map((e) => ({ id: e.id, kind: e.kind, body: e.body, data: e.data, createdAt: e.createdAt, actor: this.person(e.actorId) })),
      actions: this.s.actions.filter((a) => a.reportStore === store && a.reportId === id).map((a) => ({ id: a.id, action: a.action, guideline: a.guideline, note: a.note, internal: a.internal, endsAt: a.endsAt, reversedAt: a.reversedAt, createdAt: a.createdAt, moderator: this.person(a.moderatorId) })) };
  }
  private setStatus(c: DCase, st: CaseStatus) { c.status = st; c.resolvedAt = st === 'resolved' || st === 'dismissed' ? this.now() : undefined; }
  async updateCase(store: CaseStore, id: string, p: { status?: CaseStatus; assignee?: string | null; reply?: string }) {
    this.need('cases'); const c = this.findCase(store, id);
    if (p.assignee !== undefined) {
      if (p.assignee && !this.role(p.assignee)) throw err('admin_invalid', 'cases can only be assigned to staff');
      c.assigneeId = p.assignee; this.ev(store, id, 'assign', null, { to: p.assignee, to_name: p.assignee ? this.person(p.assignee)?.name : null });
    }
    if (p.reply !== undefined) { if (store !== 'case') throw err('admin_invalid', 'only claims and app issues have a reply'); c.reply = p.reply.trim() || undefined; this.ev(store, id, 'note', p.reply, { visible_to_reporter: true }); }
    if (p.status) { this.setStatus(c, p.status); this.ev(store, id, 'status', null, { to: p.status }); }
    this.commit();
  }
  async addNote(store: CaseStore, id: string, body: string) {
    this.need('notes'); this.findCase(store, id);
    if (!body.trim() || body.length > 2000) throw err('admin_invalid', 'write a note (up to 2,000 characters)');
    this.ev(store, id, 'note', body.trim()); this.commit();
  }
  async removeContent(store: 'social' | 'messages', reportId: string, guideline: GuidelineId, note: string, internal?: string) {
    this.need('remove_content'); const c = this.findCase(store, reportId);
    if (c.targetType === 'user' || c.targetType === 'conversation') throw err('mod_invalid', 'this report is about an account or a whole chat — restrict messaging or suspend instead');
    if (c.targetUserId === this.s.session) throw err('mod_self', 'another moderator must handle reports about you');
    c.contentRemoved = true;
    const a = this.act({ targetId: c.targetUserId || null, action: 'remove_content', guideline, note: note || null, internal: internal || null, reportStore: store, reportId, contentType: c.targetType, contentPreview: this.row(c).preview || null });
    this.ev(store, reportId, 'action', internal || null, { action: 'remove_content', decision_id: a.id, guideline });
    this.setStatus(c, 'resolved'); this.ev(store, reportId, 'status', null, { to: 'resolved' }); this.commit();
  }
  async enforce(i: EnforceInput) {
    const m = this.me();
    const bad = validateEnforce(i, m.role);
    if (bad) throw err(i.action === 'terminate' && m.role !== 'owner' ? 'owner_only' : !i.guideline ? 'mod_guideline' : /days/.test(bad) ? 'mod_days' : 'admin_note', bad);
    const t = this.s.users.find((u) => u.id === i.userId); if (!t) throw err('admin_not_found', 'account not found');
    const ok = canActOn(m, { id: t.id, staffRole: this.role(t.id) }); if (!ok.ok) throw err(t.id === m.userId ? 'mod_self' : 'staff_target', ok.why);
    if (i.action === 'terminate' && this.ustatus(t.id) === 'terminated') throw err('admin_already', 'this account is already terminated');
    const days = i.action === 'suspend' || i.action === 'restrict_messaging' ? Number(i.days) : undefined;
    const a = this.act({ targetId: t.id, action: i.action, guideline: i.guideline, note: i.note.trim(), internal: i.internal?.trim() || null, endsAt: days ? this.now() + days * DAY : undefined, reportStore: i.store || null, reportId: i.caseId || null });
    if (i.store && i.caseId) { const c = this.findCase(i.store, i.caseId); this.ev(i.store, i.caseId, 'action', i.internal || null, { action: i.action, decision_id: a.id, days, guideline: i.guideline }); this.setStatus(c, 'resolved'); this.ev(i.store, i.caseId, 'status', null, { to: 'resolved' }); }
    this.commit();
    if (t.id === DEMO_ME_ID) await this.deps.onDeviceDecision?.({ kind: i.action, guideline: i.guideline as GuidelineId, note: i.note.trim(), days });
    return a.id;
  }
  async lift(decisionId: string, reason: string) {
    const m = this.me(); const d = this.s.actions.find((a) => a.id === decisionId);
    if (!d || !['warn', 'restrict_messaging', 'suspend', 'terminate'].includes(d.action)) throw err('admin_not_found', 'decision not found');
    if (!liftable(d, this.now())) throw err('admin_already', 'this was already lifted or has ended');
    if (d.action === 'terminate' && !can(m.role, 'reinstate')) throw err('owner_only', 'only an owner can reinstate an account');
    if (d.targetId === m.userId) throw err('mod_self', 'another staff member must handle your account');
    if (reason.trim().length < 5 || reason.length > 500) throw err('admin_note', 'give a reason (5 to 500 characters)');
    d.reversedAt = this.now();
    this.act({ targetId: d.targetId, action: d.action === 'terminate' ? 'reinstate' : 'lift', decisionId: d.id, note: reason.trim() });
    this.riskAfterLift(d.targetId, d.id, d.action === 'terminate');
    this.commit();
  }
  private urow(u: DUser, own: boolean): UserRow {
    const now = this.now(); const mine = this.s.actions.filter((a) => a.targetId === u.id && !a.reversedAt);
    return { id: u.id, username: u.username, displayName: u.displayName, verified: u.verified, status: this.ustatus(u.id), staffRole: this.role(u.id), hasProfile: !!u.username, createdAt: u.createdAt, email: own ? u.email : null,
      suspendedUntil: Math.max(0, ...mine.filter((a) => a.action === 'suspend' && (a.endsAt || 0) > now).map((a) => a.endsAt || 0)) || undefined,
      warnings: mine.filter((a) => a.action === 'warn').length, openReports: this.s.cases.filter((c) => c.targetUserId === u.id && (c.status === 'open' || c.status === 'in_review')).length };
  }
  async users(q: string, filter: UserFilter) {
    const m = this.me(); const own = m.role === 'owner'; const s = q.trim().toLowerCase();
    return this.s.users.map((u) => this.urow(u, own)).filter((r) => {
      const u = this.s.users.find((x) => x.id === r.id)!;
      const hit = !s || (u.username || '').startsWith(s.replace(/^@/, '')) || (u.displayName || '').toLowerCase().includes(s) || (own && u.email.includes(s));
      const f = filter === 'all' || (filter === 'verified' && r.verified) || (filter === 'staff' && !!r.staffRole) || (filter === 'warned' && r.warnings > 0) || r.status === filter;
      return hit && f;
    }).sort((a, b) => (a.username || '~').localeCompare(b.username || '~'));
  }
  async user(id: string): Promise<UserDetail> {
    const m = this.me(); const u = this.s.users.find((x) => x.id === id); if (!u) throw err('admin_not_found', 'account not found');
    const decisions: Decision[] = this.s.actions.filter((a) => a.targetId === id).map((a) => {
      const ap = this.s.appeals.find((p) => p.decisionId === a.id);
      return { id: a.id, action: a.action, guideline: a.guideline, note: a.note, internal: a.internal, contentType: a.contentType, contentPreview: a.contentPreview, endsAt: a.endsAt, reversedAt: a.reversedAt, acknowledgedAt: a.acknowledgedAt, decisionId: a.decisionId, reportStore: a.reportStore, reportId: a.reportId, createdAt: a.createdAt, moderator: this.person(a.moderatorId), appeal: ap ? { id: ap.id, status: ap.status, body: ap.body, createdAt: ap.createdAt } : null };
    });
    return { ...this.urow(u, m.role === 'owner'), publicBio: u.bio || null, verifiedAt: u.verifiedAt, privacy: u.privacy || 'public', isMinor: !!u.isMinor, friendCount: u.friends, postCount: u.posts, decisions,
      cases: this.s.cases.filter((c) => c.targetUserId === id).map((c) => this.row(c)).sort((a, b) => b.createdAt - a.createdAt), filed: this.s.cases.filter((c) => c.reporterId === id).length };
  }
  async setVerified(id: string, on: boolean, note?: string) {
    this.need('verify'); const u = this.s.users.find((x) => x.id === id); if (!u) throw err('admin_not_found', 'account not found');
    if (!u.username) throw err('admin_no_profile', 'this account has no public profile yet');
    if (on && this.ustatus(id) === 'terminated') throw err('admin_invalid', 'reinstate the account before verifying it');
    if (u.verified === on) return;
    u.verified = on; u.verifiedAt = on ? this.now() : undefined;
    this.act({ targetId: id, action: on ? 'verify' : 'unverify', internal: note?.trim() || null }); this.commit();
  }
  async log(o: { userId?: string; limit?: number } = {}) { this.me(); return this.s.actions.filter((a) => !o.userId || a.targetId === o.userId || a.moderatorId === o.userId).slice(0, o.limit || 200).map((a) => this.log1(a)); }
  async staff(): Promise<StaffMember[]> {
    const m = this.me();
    return this.s.staff.map((x) => ({ userId: x.userId, role: x.role, createdAt: x.createdAt, person: this.person(x.userId), email: m.role === 'owner' || x.userId === m.userId ? this.s.users.find((u) => u.id === x.userId)?.email : null, addedBy: this.person(x.addedBy) }))
      .sort((a, b) => (a.role === b.role ? a.createdAt - b.createdAt : a.role === 'owner' ? -1 : 1));
  }
  async addStaff(email: string, role: StaffRole) {
    this.need('staff'); const u = this.s.users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
    if (!u) throw err('staff_no_account', 'ask them to create a HYBRD account with this email first');
    if (this.role(u.id)) throw err('staff_exists', 'already on staff');
    if (this.ustatus(u.id) === 'terminated') throw err('admin_invalid', 'this account is terminated');
    this.s.staff.push({ userId: u.id, role, createdAt: this.now(), addedBy: this.s.session }); this.act({ targetId: u.id, action: 'staff_add', internal: role }); this.commit();
  }
  private owners() { return this.s.staff.filter((x) => x.role === 'owner').length; }
  async setStaffRole(id: string, role: StaffRole) {
    this.need('staff'); const x = this.s.staff.find((y) => y.userId === id); if (!x) throw err('admin_not_found', 'not on staff');
    if (x.role === role) return;
    if (x.role === 'owner' && this.owners() <= 1) throw err('staff_last_owner', 'HYBRD needs at least one owner');
    this.act({ targetId: id, action: 'staff_role', internal: x.role + ' → ' + role }); x.role = role; this.commit();
  }
  async removeStaff(id: string) {
    this.need('staff'); const x = this.s.staff.find((y) => y.userId === id); if (!x) throw err('admin_not_found', 'not on staff');
    if (x.role === 'owner' && this.owners() <= 1) throw err('staff_last_owner', 'HYBRD needs at least one owner');
    this.s.staff = this.s.staff.filter((y) => y.userId !== id);
    for (const c of this.s.cases) if (c.assigneeId === id) c.assigneeId = null;
    this.act({ targetId: id, action: 'staff_remove', internal: x.role }); this.commit();
  }
  async appeals(): Promise<AppealRow[]> {
    this.need('appeals');
    return this.s.appeals.filter((a) => a.status === 'submitted' || a.status === 'under_review').map((a) => {
      const d = this.s.actions.find((x) => x.id === a.decisionId)!; const p = this.person(a.userId);
      return { id: a.id, userId: a.userId, userName: p ? p.name + (p.username ? ' @' + p.username : '') : undefined, text: a.body, status: a.status, createdAt: a.createdAt, decision: { id: d.id, kind: d.action, guideline: d.guideline || 'respect', note: d.note || undefined, createdAt: d.createdAt, endsAt: d.endsAt, contentPreview: d.contentPreview || undefined } };
    });
  }
  async decideAppeal(id: string, status: 'under_review' | 'upheld' | 'reversed', note?: string) {
    const m = this.need('appeals'); const a = this.s.appeals.find((x) => x.id === id); if (!a) throw err('admin_not_found', 'appeal not found');
    if (a.status === 'upheld' || a.status === 'reversed') throw err('appeal_decided', 'this appeal is already decided');
    if (a.userId === m.userId) throw err('mod_self', 'another moderator must decide your appeal');
    const d = this.s.actions.find((x) => x.id === a.decisionId)!;
    if (d.action === 'terminate' && status === 'reversed' && m.role !== 'owner') throw err('owner_only', 'only an owner can reverse a termination');
    a.status = status;
    this.act({ targetId: a.userId, action: status === 'under_review' ? 'appeal_reviewing' : 'appeal_' + status, decisionId: d.id, note: note || null });
    if (status === 'reversed') d.reversedAt = this.now();
    this.commit();
  }
}
/** Guideline options for the console pickers. */
export const GUIDELINE_OPTIONS = GUIDELINES.map((g) => ({ v: g.id, label: g.title, sub: g.short }));
export { ENFORCE };

/** Sample help tickets for the staff console demo (clearly sample people). Numbers come from the device counter. */
export function seedHelpDemo(s: HelpDemoState, now: number) {
  const mk = (userId: string, topic: DemoHelpTicket['topic'], subject: string, status: DemoHelpTicket['status'], ago: number, msgs: [boolean, string, number, ('status' | 'message')?, boolean?][], x: Partial<DemoHelpTicket> = {}): DemoHelpTicket => {
    const messages: DemoHelpMessage[] = msgs.map(([staff, body, a, kind, internal], i) => ({ id: 'hm-seed-' + subject.length + '-' + i, fromStaff: staff, internal: !!internal, kind: kind || 'message', body, createdAt: now - a, authorId: staff ? 'demo-mod' : userId }));
    const vis = messages.filter((m) => !m.internal && m.kind === 'message');
    const lu = Math.max(0, ...vis.filter((m) => !m.fromStaff).map((m) => m.createdAt)), ls = Math.max(0, ...vis.filter((m) => m.fromStaff).map((m) => m.createdAt));
    return { id: 'ht-seed-' + nextDemoNumber(s), number: s.seq, userId, topic, subject, status, priority: topic === 'account' || topic === 'bug' ? 1 : 2, assigneeId: null, context: { build: '2026.12.16-macfit', platform: 'iOS', browser: 'Safari', installed: true, screen: '/record' },
      createdAt: now - ago, updatedAt: now - Math.min(...msgs.map((m) => m[2])), lastMessageAt: Math.max(...vis.map((m) => m.createdAt)), lastUserMessageAt: lu || undefined, lastStaffMessageAt: ls || undefined,
      userReadAt: ls || undefined, staffReadAt: ls || undefined, messages, ...x };
  };
  s.tickets.push(
    mk('s-quiet', 'account', 'Can’t change the email on my account', 'resolved', 2 * DAY, [[false, 'I want to switch my sign-in email to my new address but I don’t see where.', 2 * DAY], [true, 'Hi! Go to Settings › Account › Email, enter the new address and tap the link we email you. Let us know if it doesn’t arrive.', 2 * DAY - 3 * H], [false, 'Found it, thank you!', 2 * DAY - 4 * H], [true, 'Marked resolved', 2 * DAY - 4 * H, 'status']], { assigneeId: 'demo-mod', resolvedAt: now - 2 * DAY + 4 * H }),
    mk('demo-athlete', 'idea', 'Feature idea: rowing machine workouts', 'closed', 5 * DAY, [[false, 'Would love a rowing machine mode in Record with split per 500 m.', 5 * DAY], [true, 'Great idea, thanks! We added it to the list for a future update.', 5 * DAY - 6 * H], [true, 'Ticket closed', 5 * DAY - 6 * H, 'status']], { assigneeId: 'demo-owner', closedAt: now - 5 * DAY + 6 * H }),
    mk('s-leo', 'workouts', 'How do I log a HYROX simulation?', 'in_progress', 6 * H, [[false, 'I did a full HYROX sim today (8 runs + 8 stations). What’s the best way to log it so the run splits and stations both show up?', 6 * H], [true, 'Checking with the team on the best setup for this. Internal: suggest Logger + manual splits for now.', 5 * H, 'message', true], [true, 'Good question! For now, record the runs with Record and add the stations in Train › Log a workout. We’re looking at a combined HYROX mode.', 5 * H], [false, 'Thanks. Is there a way to merge them into one activity afterwards?', 40 * 60_000]], { assigneeId: 'demo-mod', staffReadAt: now - 5 * H }),
    mk('s-maya', 'gps', 'Route map missing after my trail run', 'open', 2 * H, [[false, 'Recorded a 14 km trail run this morning. Distance and time saved but the map shows no route.', 2 * H], [false, 'It was on iPhone, HYBRD added to Home Screen. I kept the screen on the whole time.', 2 * H - 4 * 60_000]]),
  );
  s.seeded = true;
}
