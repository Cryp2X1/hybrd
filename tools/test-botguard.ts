// Bot & scam watch (v2.1): risk rules and validation, the JS pattern mirror vs the SQL one, server-JSON mapping, the demo
// backend end to end (queue, real person, remove, undo, settings), the member "Fake account or bot" report reason, and
// source/privacy wiring (no message text in the staff UI, honest wording, migration grants, tokens-only CSS).
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-botguard.ts
import { readFileSync } from 'node:fs';
import {
  levelOf, mapRiskCase, mapRiskQueue, mapRiskSettings, riskSettingsToServer, riskNoteTemplate, RISK_ACTIONS, RISK_DEFAULTS, SIGNAL_INFO, sumPoints, textFlags,
  validateRiskAct, validateRiskSettings, type RiskSettings,
} from '../src/admin/riskCore.ts';
import { ACTION_LABEL, friendlyAdminError } from '../src/admin/core.ts';
import { DemoAdmin, type AdminDemoState } from '../src/admin/demo.ts';
import { REPORT_REASONS, guidelineForReason } from '../src/lib/safety.ts';

let n = 0, failed = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { n++; if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok', name); };
const rejects = async (name: string, fn: () => Promise<unknown>, re: RegExp) => { try { await fn(); check(name, false, 'no error'); } catch (e) { check(name, re.test((e as Error).message), (e as Error).message); } };
const src = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const MIG = 'supabase/migrations/20261217090000_bot_scam_watch.sql';

(async () => {
  // ---------- levels and points ----------
  check('levels: 0–29 low, 30–59 review, 60+ high', levelOf(29) === 'low' && levelOf(30) === 'review' && levelOf(59) === 'review' && levelOf(60) === 'high');
  check('levels follow custom thresholds', levelOf(45, { queueThreshold: 20, highThreshold: 40 }) === 'high');
  check('score is clamped to 0..100', sumPoints([{ key: 'a', points: 80, label: '' }, { key: 'b', points: 45, label: '' }]) === 100 && sumPoints([{ key: 'v', points: -25, label: '' }]) === 0);

  // ---------- JS mirror of botguard_text_flags (same samples as tools/sql/test-botguard.sql) ----------
  check('WhatsApp → contact', JSON.stringify(textFlags('Hey! add me on WhatsApp')) === '["contact"]');
  check('phone', textFlags('text me 555-123-4567').includes('phone'));
  check('Cash App / $cashtag → payment', textFlags('send it to my cashapp $jay99').includes('payment'));
  check('bitcoin → crypto', textFlags('Invest in bitcoin and double your money').includes('crypto'));
  check('wallet address → crypto', textFlags('wallet 0x52908400098527886E0F7030069857D2E4169EE7').includes('crypto'));
  check('URL → link', textFlags('check https://bit.ly/abc').includes('link'));
  check('normal workout talk → nothing', textFlags('Great run today! 5x5 squats at 100kg, 10:30 start, 3 sets of 10 12 15 20').length === 0);
  check('dates, distances, times → nothing', textFlags('PR on 12/17/2026, 42.2 km in 3:58:21').length === 0);
  check('the SQL test uses the same samples', ['Hey! add me on WhatsApp', 'cashapp $jay99', 'double your money', '0x52908400098527886E0F7030069857D2E4169EE7', '3 sets of 10 12 15 20'].every((s) => src('tools/sql/test-botguard.sql').includes(s)));

  // ---------- action rules (mirror admin_risk_act) ----------
  const ok = { userId: 'u', action: 'warn' as const, note: 'Please stop sending spam.', guideline: 'spam' as const };
  check('moderator can warn / restrict / suspend / clear', validateRiskAct(ok, 'moderator', 'me') === null && validateRiskAct({ ...ok, action: 'restrict_messaging', days: 7 }, 'moderator', 'me') === null && validateRiskAct({ userId: 'u', action: 'clear' }, 'moderator', 'me') === null);
  check('moderator cannot remove; owner can', !!validateRiskAct({ ...ok, action: 'remove' }, 'moderator', 'me') && validateRiskAct({ ...ok, action: 'remove' }, 'owner', 'me') === null);
  check('never yourself', /own account/.test(validateRiskAct({ ...ok, userId: 'me' }, 'owner', 'me') || ''));
  check('never staff', /Staff/.test(validateRiskAct(ok, 'owner', 'me', { staffRole: 'moderator' }) || ''));
  check('person-facing note 5..500 required for decisions', !!validateRiskAct({ ...ok, note: 'hi' }, 'owner', 'me') && !!validateRiskAct({ ...ok, note: 'x'.repeat(501) }, 'owner', 'me'));
  check('clear needs no note', validateRiskAct({ userId: 'u', action: 'clear' }, 'moderator', 'me') === null);
  check('timed actions need 1..365 days', !!validateRiskAct({ ...ok, action: 'suspend', days: 0 }, 'owner', 'me') && !!validateRiskAct({ ...ok, action: 'suspend', days: 366 }, 'owner', 'me'));
  check('templates are valid notes', (['warn', 'restrict_messaging', 'suspend', 'remove'] as const).every((a) => { const t = riskNoteTemplate(a, 7); return t.length >= 5 && t.length <= 500; }));
  check('remove template says terminated', /terminated/.test(riskNoteTemplate('remove')));
  check('every action has label, verb, tone, icon, permission', Object.values(RISK_ACTIONS).every((a) => a.label && a.verb && a.tone && a.icon && a.perm));
  check('remove is the owner-only terminate permission', RISK_ACTIONS.remove.perm === 'terminate');

  // ---------- settings (mirror the check constraint) ----------
  const S = (x: Partial<RiskSettings>) => ({ ...RISK_DEFAULTS, ...x });
  check('defaults are valid', validateRiskSettings(RISK_DEFAULTS) === null);
  check('queue score 10..90', !!validateRiskSettings(S({ queueThreshold: 95 })) && !!validateRiskSettings(S({ queueThreshold: 5 })));
  check('high must be above queue', !!validateRiskSettings(S({ queueThreshold: 50, highThreshold: 50 })));
  check('day limit not below hour limit', !!validateRiskSettings(S({ newRequestsPerHour: 10, newRequestsPerDay: 5 })));
  const rt = mapRiskSettings({ ...riskSettingsToServer(RISK_DEFAULTS), signup_blocks: 0 }) as unknown as Record<string, unknown>;
  check('settings round-trip to server keys', Object.entries(RISK_DEFAULTS).every(([k, v]) => rt[k] === v), rt);
  const mig = src(MIG);
  const def = (k: string) => Number(new RegExp(k + '\\s+smallint not null default (\\d+)').exec(mig)?.[1]);
  check('defaults match the migration', def('queue_threshold') === RISK_DEFAULTS.queueThreshold && def('high_threshold') === RISK_DEFAULTS.highThreshold && def('new_account_days') === RISK_DEFAULTS.newAccountDays
    && def('new_requests_per_hour') === RISK_DEFAULTS.newRequestsPerHour && def('new_requests_per_day') === RISK_DEFAULTS.newRequestsPerDay
    && def('new_friend_requests_per_hour') === RISK_DEFAULTS.newFriendRequestsPerHour && def('new_friend_requests_per_day') === RISK_DEFAULTS.newFriendRequestsPerDay);
  const sqlKeys = [...mig.matchAll(/botguard_sig\('([a-z_]+)'/g)].map((m) => m[1]);
  check('every signal the database raises is explained in the console', sqlKeys.length >= 20 && sqlKeys.every((k) => SIGNAL_INFO[k]), sqlKeys.filter((k) => !SIGNAL_INFO[k]));
  check('signal labels match the database labels', [...mig.matchAll(/botguard_sig\('([a-z_]+)', [^,]+, '((?:[^']|'')+)'/g)].every((m) => SIGNAL_INFO[m[1]].label === m[2].replace(/''/g, '’')));

  // ---------- mapping ----------
  const q = mapRiskQueue({ refreshed: 3, at: '2026-12-17T09:00:00Z', rows: [{ user: { id: 'u1', name: 'Amy', username: 'amy' }, score: 85, level: 'high', status: 'open', signals: [{ key: 'reports', points: 30, label: 'Reported…', detail: '2 people' }], first_flagged_at: '2026-12-17T08:00:00Z', last_scored_at: '2026-12-17T09:00:00Z', user_status: 'active' }] });
  check('queue maps', q.rows[0].user.username === 'amy' && q.rows[0].signals[0].points === 30 && q.refreshed === 3);
  const c = mapRiskCase({ user: { id: 'u1', name: 'Amy' }, user_status: 'restricted', email: null, email_domain: 'tempmail.com', score: 70, level: 'high', signals: [], facts: { age_days: 2, message_requests_24h: 9, pattern_people: { crypto: 4 } }, flag: { status: 'actioned', first_flagged_at: '2026-12-17T08:00:00Z', decision_id: 'd1' }, signup_blocked: true, reports: [{ store: 'messages', id: 'r1', reason: 'fake', target_type: 'conversation', status: 'reviewing', created_at: '2026-12-17T08:30:00Z' }], decisions: [] });
  check('case maps facts, flag, reports', c.facts.messageRequests24h === 9 && c.facts.patternPeople.crypto === 4 && c.flag?.decisionId === 'd1' && c.reports[0].status === 'in_review' && c.signupBlocked && c.emailDomain === 'tempmail.com');
  check('log labels for the new audit actions', ['risk_clear', 'risk_reopen', 'risk_remove', 'risk_settings'].every((a) => ACTION_LABEL[a]));
  check('missing migration → clear message', /v2\.1 migration/.test(friendlyAdminError(new Error('Could not find the function public.admin_risk_queue in the schema cache'))));

  // ---------- member report reason ----------
  check('"Fake account or bot" is a report reason (authentic guideline)', REPORT_REASONS.some((r) => r.v === 'fake' && /bot/i.test(r.label)) && guidelineForReason('fake').id === 'authentic');
  check('the database accepts it on both report tables', /reports_reason_chk[^;]*'fake'/.test(mig) && /message_reports_reason_chk[^;]*'fake'/.test(mig));

  // ---------- demo backend ----------
  let saved: AdminDemoState | null = null;
  const mk = () => new DemoAdmin({ load: () => saved && structuredClone(saved), save: (s) => { saved = structuredClone(s); } });
  let a = mk();
  await a.signIn('moderator@demo.hybrd', 'hybrd-mod', true);
  const queue = await a.riskQueue({ status: 'open' });
  check('demo queue sorted by score, highest first', queue.rows.length >= 4 && queue.rows.every((r, i) => i === 0 || queue.rows[i - 1].score >= r.score));
  check('demo queue has only open rows', queue.rows.every((r) => r.status === 'open'));
  const top = queue.rows[0];
  check('top demo account is High', top.level === 'high');
  const caseA = await a.riskCase(top.user.id);
  check('moderators see the email domain only', caseA.email === null && !!caseA.emailDomain);
  check('demo case has activity facts and signals', caseA.signals.length > 0 && caseA.facts.ageDays >= 0);
  await rejects('moderator cannot remove', () => a.riskAct({ userId: top.user.id, action: 'remove', note: 'Removed for running a scam.' }), /owner_only/);
  await rejects('moderator cannot change settings', () => a.setRiskSettings(RISK_DEFAULTS), /owner_only/);
  await rejects('staff cannot be actioned', () => a.riskAct({ userId: 'demo-owner', action: 'warn', note: 'Please stop.' }), /staff_target/);
  const pace = queue.rows.find((r) => r.user.id === 's-pacebot')!;
  await a.riskAct({ userId: pace.user.id, action: 'clear', internal: 'Logs real workouts; just enthusiastic' });
  check('real person leaves the queue', !(await a.riskQueue({ status: 'open' })).rows.some((r) => r.user.id === 's-pacebot') && (await a.riskQueue({ status: 'cleared' })).rows.some((r) => r.user.id === 's-pacebot'));
  check('clear is in the moderation log', (await a.log()).some((l) => l.action === 'risk_clear'));
  const before = (await a.riskCounts()).open;
  await a.riskAct({ userId: 's-fastgains', action: 'restrict_messaging', note: riskNoteTemplate('restrict_messaging', 7), days: 7 });
  check('restrict → actioned + restricted', (await a.riskCase('s-fastgains')).flag?.status === 'actioned' && (await a.riskCase('s-fastgains')).userStatus === 'restricted' && (await a.riskCounts()).open === before - 1);
  a = mk(); await a.signIn('owner@demo.hybrd', 'hybrd-owner', true);
  check('owners see the email', !!(await a.riskCase('b-amy')).email);
  const res = await a.riskAct({ userId: 'b-amy', action: 'remove', note: riskNoteTemplate('remove'), internal: 'Crypto pitch to 9 strangers', blockEmail: true });
  const amy = await a.riskCase('b-amy');
  check('remove: terminated, email blocked, clean-up counted', amy.userStatus === 'terminated' && amy.signupBlocked && (res.messageRequestsHidden || 0) > 0 && (res.sessionsRevoked || 0) > 0);
  check('remove: logged with the clean-up', (await a.log()).some((l) => l.action === 'risk_remove' && /email blocked/.test(l.internal || '')));
  await a.lift(res.decisionId, 'Appeal accepted: real person');
  const amy2 = await a.riskCase('b-amy');
  check('undo: reinstating clears the row and the email block', amy2.userStatus === 'active' && !amy2.signupBlocked && amy2.flag?.status === 'cleared');
  await rejects('invalid settings refused', () => a.setRiskSettings({ ...RISK_DEFAULTS, queueThreshold: 95 }), /admin_invalid/);
  const off = await a.setRiskSettings({ ...(await a.riskSettings()), dmScan: 'off' });
  check('owner can switch message-request checks off', off.dmScan === 'off');
  check('with checks off, text signals stop counting', (await a.riskCase('b-runclub1')).signals.every((s) => !/^(dm_|same_message)/.test(s.key)));
  check('settings change is logged', (await a.log()).some((l) => l.action === 'risk_settings' && /dmScan requests → off/.test(l.internal || '')));

  // ---------- source + privacy wiring ----------
  const ui = src('src/admin/botwatch.tsx');
  check('staff UI never renders message bodies', !/\.body\b|messages\.map|snapshot/.test(ui));
  check('honest wording: signals, not proof; no AI claims', /not proof/.test(ui) && !/\bAI\b|artificial intelligence|machine learning|100%|guarantee/i.test(ui.replace(/\/\/.*$/gm, '') + JSON.stringify(SIGNAL_INFO) + JSON.stringify(RISK_ACTIONS)));
  check('privacy note shown in the queue', /never the words/.test(ui) && /Chats between friends and accepted chats are never checked/.test(ui));
  check('route + nav wired', /path="\/bots"/.test(src('src/admin/AdminApp.tsx')) && /'\/bots', label: 'Bot & scam watch'/.test(src('src/admin/AdminApp.tsx')));
  check('demo data stays out of production (only demo.ts imports it)', !/riskDemo/.test(src('src/admin/AdminApp.tsx') + src('src/admin/botwatch.tsx') + src('src/admin/api.ts')));
  check('bot css uses tokens only', !/#[0-9a-fA-F]{3,8}\b/.test(src('src/admin-bots.css').replace(/\/\*[\s\S]*?\*\//g, '')));
  check('migration: internal functions not callable by app users', /revoke execute on function public\.botguard_text_flags[\s\S]*?public\.botguard_signup_guard\(\) from public, anon, authenticated;/.test(mig));
  check('migration: staff RPCs not callable by anon', /admin_risk_set_settings\(jsonb\) from public, anon;/.test(mig));
  check('migration: no table grants to app users', /revoke all on public\.botguard_settings, public\.risk_flags, public\.risk_events, public\.signup_blocks, public\.disposable_email_domains from public, anon, authenticated;/.test(mig) && !/grant (select|insert|update|delete|all)[^;]*on (table )?public\.(risk_|botguard|signup_blocks)/.test(mig));
  check('migration: no DROP TABLE / DELETE of member content', !/drop table|truncate|delete from public\.(messages|posts|friend_requests|conversations|social_profiles)/i.test(mig));
  check('migration: risk_events stores categories, not text', /cats\s+text\[\]/.test(mig) && !/risk_events[^;]*\bbody\b/.test(mig.split('create table if not exists public.risk_events')[1].split(';')[0]));
  check('migration also in schema.sql', src('supabase/schema.sql').includes('BOT & SCAM WATCH (v2.1'));
  check('signup block: friendly app message', /signup_blocked/.test(src('src/lib/auth.tsx')));

  console.log(failed ? '\n' + failed + ' FAILED' : '\nALL ' + n + ' BOT & SCAM WATCH CHECKS PASSED');
  if (failed) process.exit(1);
})();
