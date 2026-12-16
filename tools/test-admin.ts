// Staff console (v1.8): role permissions, enforcement validation, the demo backend's rules (which mirror the database),
// server-JSON mapping, user-side warning/terminated status, support validation, the staff-invite Edge Function, and
// source wiring (verified badge sites, routes, no service key in client code, demo login only in Local mode).
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-admin.ts
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { can, canActOn, validateEnforce, noteTemplate, liftable, userStatusFrom, filterCases, normStatus, rawStatus, statusMatches, mapCaseRow, mapUserRow, mapDashboard, mapLog, friendlyAdminError, ENFORCE, DURATIONS, MAX_DAYS, type CaseRow } from '../src/admin/core.ts';
import { DemoAdmin, DEMO_ACCOUNTS, DEMO_ME_ID, type AdminDemoState } from '../src/admin/demo.ts';
import { effectiveStatus, pendingWarnings, canAppeal, decisionActive, type Decision } from '../src/lib/safety.ts';
import { validateSupport, supportRateCheck, supportPriority, MISCONDUCT_CATEGORIES, APP_ISSUE_CATEGORIES, DemoSupport, readDemoCases, type KV } from '../src/lib/support.ts';
import { handle as inviteHandle } from '../supabase/functions/staff-invite/index.ts';

let n = 0, failed = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { n++; if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok', name); };
const errText = (e: unknown) => ((e as { code?: string }).code || '') + ' ' + (e as Error).message;
const rejects = async (name: string, fn: () => Promise<unknown>, re: RegExp) => { try { await fn(); check(name, false, 'no error'); } catch (e) { check(name, re.test(errText(e)), errText(e)); } };
const src = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const DAY = 86_400_000;

(async () => {
  // ---------- roles ----------
  check('owner can do everything', (['cases', 'warn', 'suspend', 'terminate', 'reinstate', 'verify', 'staff', 'emails'] as const).every((p) => can('owner', p)));
  check('moderator: cases, warn, suspend, lift, remove content', (['cases', 'notes', 'appeals', 'warn', 'restrict_messaging', 'suspend', 'lift', 'remove_content'] as const).every((p) => can('moderator', p)));
  check('moderator cannot terminate, reinstate, verify, manage staff or see emails', (['terminate', 'reinstate', 'verify', 'staff', 'emails'] as const).every((p) => !can('moderator', p)));
  check('no role → nothing', !can(null, 'cases') && !can(undefined, 'warn'));
  check('no action on yourself', !canActOn({ userId: 'a', role: 'owner' }, { id: 'a' }).ok);
  check('moderators cannot act on staff', !canActOn({ userId: 'm', role: 'moderator' }, { id: 'x', staffRole: 'moderator' }).ok);
  check('nobody acts on an owner', !canActOn({ userId: 'o', role: 'owner' }, { id: 'o2', staffRole: 'owner' }).ok);
  check('owner can act on a moderator', canActOn({ userId: 'o', role: 'owner' }, { id: 'm', staffRole: 'moderator' }).ok);

  // ---------- enforcement validation ----------
  const base = { userId: 'u', guideline: 'respect' as const, note: 'You broke the rules here.' };
  check('durations 1/3/7/30, max 365', JSON.stringify(DURATIONS) === '[1,3,7,30]' && MAX_DAYS === 365);
  check('warn is valid without days', validateEnforce({ ...base, action: 'warn' }, 'moderator') === null);
  check('a guideline is required', !!validateEnforce({ ...base, guideline: '', action: 'warn' }, 'owner'));
  check('a message of 5+ chars is required', !!validateEnforce({ ...base, note: 'hi', action: 'warn' }, 'owner'));
  check('suspend needs 1..365 whole days', !!validateEnforce({ ...base, action: 'suspend', days: 0 }, 'owner') && !!validateEnforce({ ...base, action: 'suspend', days: 400 }, 'owner') && !!validateEnforce({ ...base, action: 'suspend', days: 2.5 }, 'owner') && validateEnforce({ ...base, action: 'suspend', days: 14 }, 'owner') === null);
  check('moderator cannot terminate', !!validateEnforce({ ...base, action: 'terminate' }, 'moderator') && validateEnforce({ ...base, action: 'terminate' }, 'owner') === null);
  check('templates cite the guideline and duration', /Respect people/.test(noteTemplate('suspend', 'respect', 7)) && /7 days/.test(noteTemplate('suspend', 'respect', 7)) && /terminated/i.test(noteTemplate('terminate', 'respect')));
  check('every action has a label, verb, tone and permission', Object.values(ENFORCE).every((e) => e.label && e.verb && e.tone && e.perm));
  const now = Date.now();
  check('liftable: active suspension yes, expired no, reversed no, warn/terminate yes', liftable({ action: 'suspend', endsAt: now + DAY }, now) && !liftable({ action: 'suspend', endsAt: now - 1 }, now) && !liftable({ action: 'warn', reversedAt: now }, now) && liftable({ action: 'warn' }, now) && liftable({ action: 'terminate' }, now));
  check('user status: terminate beats suspend beats restrict', userStatusFrom([{ action: 'suspend', endsAt: now + DAY }, { action: 'terminate' }], now) === 'terminated' && userStatusFrom([{ action: 'restrict_messaging', endsAt: now + DAY }, { action: 'suspend', endsAt: now + DAY }], now) === 'suspended' && userStatusFrom([{ action: 'warn' }], now) === 'active');

  // ---------- case helpers + mapping ----------
  check('report statuses map to case statuses and back', normStatus('social', 'reviewing') === 'in_review' && normStatus('social', 'actioned') === 'resolved' && rawStatus('messages', 'in_review') === 'reviewing' && rawStatus('case', 'in_review') === 'in_review');
  check('active filter = open + in review', statusMatches('active', 'open') && statusMatches('active', 'in_review') && !statusMatches('active', 'resolved'));
  const rows: CaseRow[] = [
    { store: 'case', id: '1', kind: 'misconduct', category: 'harassment', title: 'Insults on runs', status: 'open', priority: 1, createdAt: 1, reportCount: 1, assignee: { id: 'me', name: 'Me' }, targetUser: { id: 't', name: 'Rival', username: 'rival' } },
    { store: 'social', id: '2', kind: 'report', category: 'spam', title: 'Spam', status: 'resolved', priority: 2, createdAt: 2, reportCount: 3 },
  ];
  check('filterCases: kind, status, assignee, search', filterCases(rows, { kind: 'misconduct', status: 'active', assignee: 'me' }, 'me').length === 1 && filterCases(rows, { kind: 'all', status: 'all', q: 'rival' }).length === 1 && filterCases(rows, { kind: 'all', status: 'active', assignee: 'none' }).length === 0);
  const mc = mapCaseRow({ store: 'case', id: 'x', kind: 'misconduct', category: 'threats', title: 'T', status: 'in_review', priority: 0, created_at: '2026-12-16T10:00:00Z', report_count: 1, target_user: { id: 'u1', name: 'A', username: 'a', verified: true } });
  check('mapCaseRow maps target + timestamps', mc.targetUser?.verified === true && mc.createdAt === Date.parse('2026-12-16T10:00:00Z') && mc.status === 'in_review');
  const mu = mapUserRow({ id: 'u', username: 'a', display_name: 'A', verified: true, status: 'suspended', staff_role: null, has_profile: true, created_at: '2026-12-01T00:00:00Z', warnings: 2, open_reports: 1 });
  check('mapUserRow', mu.verified && mu.status === 'suspended' && mu.warnings === 2 && mu.hasProfile);
  const md = mapDashboard({ misconduct_open: 3, app_issues_open: 1, reports_open: 2, appeals_open: 0, urgent_open: 1, unassigned_open: 2, suspended_users: 1, terminated_users: 0, verified_users: 4, warnings_30d: 2, total_users: 9, staff: 2, recent: [{ id: 'l', action: 'warn', created_at: '2026-12-16T00:00:00Z' }] });
  check('mapDashboard', md.misconductOpen === 3 && md.verifiedUsers === 4 && md.recent.length === 1 && mapLog({ id: 'l', action: 'verify', created_at: '2026-12-16T00:00:00Z' }).action === 'verify');
  check('friendly errors: not staff, owner only, no account', /staff/i.test(friendlyAdminError(new Error('not_staff: x'))) && /owner/i.test(friendlyAdminError(new Error('owner_only: only an owner can terminate accounts'))) && /account/i.test(friendlyAdminError(new Error('staff_no_account: x'))));

  // ---------- demo backend (same rules as the database) ----------
  let saved: AdminDemoState | null = null;
  const device: Parameters<DemoAdmin['enforce']>[0][] = [];
  const mirrored: string[] = [];
  const mk = () => new DemoAdmin({ load: () => saved && structuredClone(saved), save: (s) => { saved = structuredClone(s); }, onDeviceDecision: async (d) => { mirrored.push(d.kind); } });
  let a = mk();
  check('three labelled demo accounts', DEMO_ACCOUNTS.length === 3 && DEMO_ACCOUNTS.some((x) => x.role === null));
  check('signed out at start', (await a.restore()) === null);
  await rejects('wrong password rejected', () => a.signIn('owner@demo.hybrd', 'nope', true), /Invalid login/);
  await rejects('non-staff account rejected', () => a.signIn('athlete@demo.hybrd', 'hybrd-athlete', true), /not_staff/);
  const mod = await a.signIn('moderator@demo.hybrd', 'hybrd-mod', true);
  check('moderator signs in', mod.role === 'moderator');
  check('session persists across reloads', (await mk().restore())?.role === 'moderator');
  await rejects('moderator cannot terminate', () => a.enforce({ ...base, userId: 's-rival', action: 'terminate' }), /owner|terminate/i);
  await rejects('moderator cannot verify', () => a.setVerified('s-maya', true), /owner/i);
  await rejects('moderator cannot add staff', () => a.addStaff('maya@sample.test', 'moderator'), /owner/i);
  await rejects('moderator cannot act on staff', () => a.enforce({ ...base, userId: 'demo-owner', action: 'warn' }), /staff|owner/i);
  await rejects('moderator cannot act on themselves', () => a.enforce({ ...base, userId: 'demo-mod', action: 'warn' }), /self|yourself/i);
  await a.enforce({ ...base, userId: 's-rival', action: 'warn', store: 'case', caseId: 'mc-1' });
  const mc1 = await a.caseDetail('case', 'mc-1');
  check('enforcing from a case resolves it and logs the action', mc1.status === 'resolved' && mc1.actions.some((x) => x.action === 'warn') && mc1.events.some((e) => e.kind === 'action'));
  const sid = await a.enforce({ ...base, userId: 's-maya', action: 'suspend', days: 3 });
  let maya = await a.user('s-maya');
  check('suspend → user suspended with an end date', maya.status === 'suspended' && !!maya.decisions.find((d) => d.id === sid)?.endsAt);
  await rejects('lift needs a reason', () => a.lift(sid, ''), /reason/i);
  await a.lift(sid, 'Appeal accepted after review');
  maya = await a.user('s-maya');
  check('lift → active again, decision reversed, logged', maya.status === 'active' && !!maya.decisions.find((d) => d.id === sid)?.reversedAt && (await a.log()).some((l) => l.action === 'lift'));
  await a.addNote('case', 'mc-1', 'Escalating to an owner for termination');
  await a.updateCase('case', 'mc-1', { assignee: 'demo-owner' });
  check('notes + assignment land in the timeline', (await a.caseDetail('case', 'mc-1')).events.filter((e) => e.kind === 'note' || e.kind === 'assign').length >= 2);
  await rejects('cases can only be assigned to staff', () => a.updateCase('case', 'mc-1', { assignee: 's-maya' }), /staff/i);
  await a.signOut();
  check('sign out clears the session', (await mk().restore()) === null);

  a = mk();
  await a.signIn('owner@demo.hybrd', 'hybrd-owner', false);
  const tid = await a.enforce({ ...base, userId: 's-rival', action: 'terminate' });
  check('owner terminates → terminated', (await a.user('s-rival')).status === 'terminated');
  await rejects('terminated accounts cannot be verified', () => a.setVerified('s-rival', true), /terminated|reinstate/i);
  await a.lift(tid, 'Reinstated after appeal review');
  check('owner reinstates', (await a.user('s-rival')).status !== 'terminated' && (await a.log()).some((l) => l.action === 'reinstate'));
  await a.setVerified('s-maya', true);
  check('owner verifies → badge on + logged', (await a.user('s-maya')).verified && (await a.log()).some((l) => l.action === 'verify'));
  await a.setVerified('s-maya', false);
  check('owner removes the badge', !(await a.user('s-maya')).verified && (await a.log()).some((l) => l.action === 'unverify'));
  await rejects('verify needs a social profile', () => a.setVerified('s-newbie', true), /profile/i);
  check('verified filter lists verified people', (await a.users('', 'verified')).every((u) => u.verified) && (await a.users('', 'verified')).length >= 2);
  check('owners see emails in the directory', (await a.users('maya', 'all'))[0]?.email === 'maya@sample.test');
  await rejects('add staff needs an existing account', () => a.addStaff('nobody@nowhere.test', 'moderator'), /staff_no_account/);
  await a.addStaff('maya@sample.test', 'moderator');
  check('owner adds a moderator', (await a.staff()).some((s) => s.userId === 's-maya' && s.role === 'moderator'));
  await a.setStaffRole('s-maya', 'owner'); await a.setStaffRole('s-maya', 'moderator');
  await a.removeStaff('s-maya');
  check('owner changes role and removes staff', !(await a.staff()).some((s) => s.userId === 's-maya'));
  await rejects('cannot remove the last owner', () => a.removeStaff('demo-owner'), /owner/i);
  await rejects('cannot demote the last owner', () => a.setStaffRole('demo-owner', 'moderator'), /owner/i);
  await a.enforce({ ...base, userId: DEMO_ME_ID, action: 'warn' });
  check('decisions on “You (this device)” are mirrored into the app demo', mirrored.includes('warn'));
  const dash = await a.dashboard();
  check('dashboard counts are numbers and recent actions exist', [dash.misconductOpen, dash.reportsOpen, dash.appIssuesOpen, dash.totalUsers].every((x) => Number.isInteger(x)) && dash.recent.length > 0);

  // device-filed support cases appear in the console queue
  const kv: KV & { m: Record<string, string> } = { m: {}, get(k) { return this.m[k] ?? null; }, set(k, v) { this.m[k] = v; } };
  const sup = new DemoSupport(kv);
  await sup.submit({ kind: 'app_issue', category: 'gps', title: 'GPS drops', details: 'Distance stops when the screen locks on my phone.' });
  const withDevice = new DemoAdmin({ load: () => null, save: () => undefined, deviceCases: () => readDemoCases(kv) });
  await withDevice.signIn('owner@demo.hybrd', 'hybrd-owner', true);
  check('a case filed in the app shows up in the console', (await withDevice.cases({ kind: 'app_issue', status: 'active' })).some((c) => c.title === 'GPS drops'));
  check('the person sees it in My requests', (await sup.mine()).length === 1);

  // ---------- user side: warnings + termination ----------
  const dec = (x: Partial<Decision>): Decision => ({ id: 'd' + Math.random(), kind: 'warn', guideline: 'respect', note: 'n', createdAt: now - DAY, appeal: null, ...x } as Decision);
  check('pending warnings = unacknowledged, unreversed warns', pendingWarnings([dec({}), dec({ acknowledgedAt: now }), dec({ reversedAt: now }), dec({ kind: 'suspend', endsAt: now + DAY })]).length === 1);
  check('terminated wins over suspended', effectiveStatus(null, [dec({ kind: 'suspend', endsAt: now + DAY }), dec({ kind: 'terminate' })], now).kind === 'terminated');
  check('terminate stays active until reversed', decisionActive(dec({ kind: 'terminate' }), now) && !decisionActive(dec({ kind: 'terminate', reversedAt: now }), now));
  check('warnings cannot be appealed; terminations can', !canAppeal({ ...dec({}), kind: 'warn' }, now).ok && canAppeal({ ...dec({ kind: 'terminate' }), kind: 'terminate' }, now).ok);

  // ---------- support validation ----------
  check('support: category must match the kind', !!validateSupport({ kind: 'misconduct', category: 'gps', title: 'Title', details: 'Long enough details here' }) && validateSupport({ kind: 'app_issue', category: 'gps', title: 'Title', details: 'Long enough details here' }) === null);
  check('support: title + details length', !!validateSupport({ kind: 'app_issue', category: 'gps', title: 'x', details: 'Long enough details here' }) && !!validateSupport({ kind: 'app_issue', category: 'gps', title: 'Title', details: 'short' }));
  check('support: 5 per hour', supportRateCheck([now - 1, now - 2, now - 3, now - 4, now - 5], now) !== null && supportRateCheck([now - 1], now) === null);
  check('support: minor safety + threats urgent', supportPriority('misconduct', 'minor_safety') === 0 && supportPriority('app_issue', 'gps') === 2);
  const sqlMig = src('supabase/migrations/20261216120000_staff_admin_console.sql');
  check('SQL categories match the app (misconduct + app issues)', MISCONDUCT_CATEGORIES.every((c) => sqlMig.includes("'" + c.v + "'")) && APP_ISSUE_CATEGORIES.every((c) => sqlMig.includes("'" + c.v + "'")));

  // ---------- staff-invite Edge Function (not deployed) ----------
  const env = (k: string) => ({ ALLOWED_ORIGINS: 'https://cryp2x1.github.io', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' } as Record<string, string>)[k] || '';
  const calls: string[] = [];
  const fake = (role: string) => (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url); calls.push(u + ' ' + (init?.headers as Record<string, string>)?.Authorization);
    if (u.endsWith('/rpc/admin_whoami')) return new Response(JSON.stringify({ role }), { status: 200 });
    if (u.endsWith('/auth/v1/invite')) return new Response('{}', { status: 200 });
    if (u.endsWith('/rpc/admin_add_staff')) return new Response('null', { status: 200 });
    return new Response('nope', { status: 404 });
  }) as typeof fetch;
  const req = (body: unknown, origin = 'https://cryp2x1.github.io') => new Request('https://f/staff-invite', { method: 'POST', headers: { Origin: origin, Authorization: 'Bearer ' + 'a'.repeat(40), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  check('invite fn: wrong origin refused', (await inviteHandle(req({ email: 'a@b.co', role: 'moderator' }, 'https://evil.test'), env, fake('owner'))).status === 403);
  check('invite fn: moderators refused', (await inviteHandle(req({ email: 'a@b.co', role: 'moderator' }), env, fake('moderator'))).status === 403);
  check('invite fn: bad email refused', (await inviteHandle(req({ email: 'nope', role: 'moderator' }), env, fake('owner'))).status === 400);
  calls.length = 0;
  const okRes = await inviteHandle(req({ email: 'New@Coach.co', role: 'moderator' }), env, fake('owner'));
  check('invite fn: owner invites + adds as the caller', okRes.status === 200 && (await okRes.json()).invited === true && calls.some((c) => c.includes('/auth/v1/invite') && c.endsWith('Bearer service')) && calls.some((c) => c.includes('admin_add_staff') && !c.endsWith('Bearer service')));

  // ---------- wiring ----------
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const clientFiles = walk(new URL('../src', import.meta.url).pathname).filter((f) => /\.(ts|tsx)$/.test(f));
  check('no service-role key or secret in client code', clientFiles.every((f) => !/service_role|SERVICE_ROLE|sb_secret_/.test(readFileSync(f, 'utf8'))));
  const appSrc = src('src/admin/AdminApp.tsx');
  check('demo login only in preview builds AND only when no backend is configured; demo code is a lazy chunk', /demoAllowed = \(\) => ADMIN_DEMO && !isBackendConfigured\(\)/.test(appSrc) && /__ADMIN_DEMO__/.test(appSrc) && /VITE_ADMIN_DEMO === '1'/.test(src('vite.config.ts')) && /await import\('\.\/demo'\)/.test(appSrc) && !/from '\.\/demo'/.test(appSrc));
  check('live sign-in signs out non-staff immediately', /not staff → never keep the session/.test(src('src/admin/api.ts')));
  check('console has its own session key', /STAFF_SESSION_KEY = 'hybrd-staff-auth'/.test(src('src/admin/api.ts')));
  check('main.tsx routes /admin to the console (no beta gate / tab bar)', /isAdmin/.test(src('src/main.tsx')) && /basename \+ '\/admin'/.test(src('src/main.tsx')));
  check('postbuild copies admin + help routes', /'admin'/.test(src('tools/postbuild.mjs')) && /'help\/misconduct'/.test(src('tools/postbuild.mjs')));
  const badgeSites = ['src/components/Social.tsx', 'src/pages/Social.tsx', 'src/components/Messages.tsx', 'src/pages/Messages.tsx', 'src/components/Reactions.tsx', 'src/components/Call.tsx'];
  check('verified badge rendered in social, comments, messages, reactions and calls', badgeSites.every((f) => /<Verified\b/.test(src(f))));
  check('WarningNotice mounted in the app', /<WarningNotice \/>/.test(src('src/App.tsx')));
  check('Help has the three support entry points', ['help-report-problem', 'help-misconduct', 'help-requests'].every((t) => src('src/pages/Help.tsx').includes(t)));
  check('profile menu + chat details link to a misconduct claim', /claim-user/.test(src('src/pages/Social.tsx')) && /dm-info-claim/.test(src('src/pages/Messages.tsx')));
  check('schema.sql carries the v1.8 block', src('supabase/schema.sql').includes('STAFF ADMIN CONSOLE (v1.8'));
  check('migration: verified flag protected + staff-only RLS + owner bootstrap is service-only', /social_profiles_protect_verified/.test(sqlMig) && /admin_bootstrap_owner/.test(sqlMig) && /admin_bootstrap_owner\(text\), public\.social_profiles_protect_verified\(\) from public, anon, authenticated/.test(sqlMig) && /grant execute on function public\.admin_bootstrap_owner\(text\) to service_role/.test(sqlMig));
  check('build label (admin build or a later dated build)', /APP_BUILD = '2026\.12\.(16-admin|\d\d-[a-z]+)'/.test(src('src/lib/version.ts')));
  check('admin css uses tokens only (no raw hex colors)', !/#[0-9a-fA-F]{3,8}\b/.test(src('src/admin.css').replace(/\/\*[\s\S]*?\*\//g, '')));

  console.log(failed ? '\n' + failed + ' FAILED' : '\nALL ' + n + ' ADMIN CHECKS PASSED');
  if (failed) process.exit(1);
})();
