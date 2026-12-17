// Help Center chat (v2.0): ticket numbers + search parsing, validation, the on-device demo (user side) and the staff
// console demo (list, filters, search by number, reply, internal notes, status, assign), server-JSON mapping, and source
// wiring (entry on every screen, staff routes, migration with a server-side sequence and RLS).
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-help.ts
import { readFileSync } from 'node:fs';
import { DemoHelp, HELP_TOPICS, parseTicketNumber, readHelpDemo, subjectFrom, ticketCode, validateHelpBody, helpRateCheck, friendlyHelpError, helpUnavailable, mapMyTicket, mapMyThread, DEVICE_USER_ID, type KV } from '../src/lib/help.ts';
import { mapHelpRow, mapHelpDetail, mapHelpCounts, helpStatusMatches, friendlyAdminError } from '../src/admin/core.ts';
import { DemoAdmin, type AdminDemoState } from '../src/admin/demo.ts';

let n = 0, failed = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { n++; if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok', name); };
const rejects = async (name: string, fn: () => Promise<unknown>, re: RegExp) => { try { await fn(); check(name, false, 'no error'); } catch (e) { check(name, re.test((e as Error).message), (e as Error).message); } };
const src = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const mem = (): KV => { const m = new Map<string, string>(); return { get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, v); } }; };

(async () => {
  // ---------- numbers ----------
  check('HYB-000001', ticketCode(1) === 'HYB-000001');
  check('HYB-000123', ticketCode(123) === 'HYB-000123');
  check('7 digits are not cut off', ticketCode(1234567) === 'HYB-1234567');
  check('parse HYB-000123', parseTicketNumber('HYB-000123') === 123);
  check('parse hyb123 / #123 / 123 / " 000123 "', parseTicketNumber('hyb123') === 123 && parseTicketNumber('#123') === 123 && parseTicketNumber('123') === 123 && parseTicketNumber(' 000123 ') === 123);
  check('words are not ticket numbers', parseTicketNumber('gps 12') === null && parseTicketNumber('') === null && parseTicketNumber('HYB-') === null);
  // ---------- rules ----------
  check('subject from first line', subjectFrom('', 'GPS stops\nwhen locked') === 'GPS stops');
  check('short message → Help request', subjectFrom('', 'Hi') === 'Help request');
  check('subject stops at the first sentence', subjectFrom('', 'My route map is empty after this morning’s 10K run. Distance and time saved, but no line.') === 'My route map is empty after this morning’s 10K run.');
  check('long line without a full stop is cut at a word with …', /\S…$/.test(subjectFrom('', 'word '.repeat(30))) && subjectFrom('', 'word '.repeat(30)).length <= 81);
  check('typed subject wins', subjectFrom('Sync', 'Long message here') === 'Sync');
  check('first message needs 2+ chars', !!validateHelpBody('x', true) && !validateHelpBody('ok', true));
  check('replies need 1+ char, max 2000', !validateHelpBody('k', false) && !!validateHelpBody(' ', false) && !!validateHelpBody('x'.repeat(2001), false));
  check('8 topics, all labelled', HELP_TOPICS.length === 8 && HELP_TOPICS.every((t) => t.label && t.icon));
  const now0 = Date.now();
  check('rate: 5 an hour', !!helpRateCheck([1, 2, 3, 4, 5].map((i) => now0 - i * 1000), now0) && !helpRateCheck([1, 2, 3, 4].map((i) => now0 - i * 1000), now0));
  check('missing RPC → unavailable', helpUnavailable(new Error('Could not find the function public.help_my_tickets without parameters in the schema cache')) && /switched on/.test(friendlyHelpError(new Error('function public.help_open(text) does not exist'))));
  check('friendly closed error', /closed/.test(friendlyHelpError(new Error('help_closed: this ticket is closed, start a new chat'))));
  check('admin: missing help RPCs explained', /Help Center migration/.test(friendlyAdminError(new Error('Could not find the function public.admin_help_tickets in the schema cache'))));

  // ---------- user demo ----------
  let clock = Date.parse('2026-12-16T18:00:00Z');
  const kv = mem();
  const me = new DemoHelp(kv, () => clock);
  const a = await me.open({ topic: 'gps', body: 'My route map is empty after a run.', context: { build: 'x', platform: 'iOS' } });
  clock += 60_000;
  const b = await me.open({ topic: 'account', body: 'How do I change my email?' });
  check('each chat gets its own number', a.number !== b.number && a.code !== b.code && /^HYB-\d{6}$/.test(a.code));
  check('numbers go up', b.number === a.number + 1);
  let mine = await me.mine();
  check('my tickets: 2, newest first', mine.length === 2 && mine[0].id === b.id);
  check('new tickets are open, not unread', mine.every((t) => t.status === 'open' && !t.unread));
  await rejects('unknown topic', () => me.open({ topic: 'billing' as never, body: 'Valid message' }), /help_invalid/);
  await rejects('empty first message', () => me.open({ topic: 'other', body: ' ' }), /help_body/);
  await me.send(a.id, 'It was on iPhone.');
  check('thread keeps both messages', (await me.thread(a.id)).messages.length === 2);
  const other = new DemoHelp(kv, () => clock, 'someone-else');
  check('another person sees none of my tickets', (await other.mine()).length === 0);
  await rejects('another person cannot open my ticket', () => other.thread(a.id), /help_not_found/);

  // ---------- staff demo (same device store) ----------
  let st: AdminDemoState | null = null;
  const admin = new DemoAdmin({ load: () => st, save: (s) => { st = JSON.parse(JSON.stringify(s)); }, now: () => clock, helpKV: kv });
  await admin.signIn('moderator@demo.hybrd', 'hybrd-mod', true);
  const all = await admin.helpTickets({ status: 'all' });
  check('staff see device tickets + samples', all.length >= 6 && all.some((t) => t.id === a.id));
  check('device person is "You (this device)"', all.find((t) => t.id === a.id)?.user?.id === DEVICE_USER_ID);
  check('numbers are unique across samples and device', new Set(all.map((t) => t.number)).size === all.length);
  check('search by code', (await admin.helpTickets({ status: 'all', q: a.code })).map((t) => t.id).join() === a.id);
  check('search by #number', (await admin.helpTickets({ status: 'all', q: '#' + b.number }))[0]?.id === b.id);
  check('search by words in messages', (await admin.helpTickets({ status: 'all', q: 'on iphone' })).some((t) => t.id === a.id));
  check('device ticket unread for staff', !!all.find((t) => t.id === a.id)?.unread);
  const d = await admin.helpTicket(a.id);
  check('detail has the conversation + device context', d.messages.length === 2 && d.context?.platform === 'iOS' && d.code === a.code);
  check('opening marks it read', !(await admin.helpTickets({ status: 'all' })).find((t) => t.id === a.id)?.unread);
  clock += 60_000;
  await admin.helpReply(a.id, 'Thanks! Was Low Power Mode on?');
  await admin.helpReply(a.id, 'Internal: probably iOS background limit', true);
  const d2 = await admin.helpTicket(a.id);
  check('first reply → in progress + assigned to me', d2.status === 'in_progress' && d2.assignee?.id === 'demo-mod');
  check('internal note kept for staff', d2.messages.some((m) => m.internal && /Internal/.test(m.body)));
  const th = await me.thread(a.id);
  check('member sees the staff reply', th.messages.some((m) => m.fromStaff && /Low Power/.test(m.body)));
  check('member never sees internal notes', !th.messages.some((m) => /Internal/.test(m.body)));
  check('member gets an unread dot', (await me.mine()).find((t) => t.id === a.id)?.unread === true);
  await me.markRead(a.id);
  check('mark read clears it', (await me.mine()).find((t) => t.id === a.id)?.unread === false);
  await rejects('only staff can be assigned', () => admin.helpUpdate(a.id, { assignee: 's-maya' }), /help_invalid/);
  await admin.helpUpdate(a.id, { assignee: 'demo-owner' });
  check('reassigned', (await admin.helpTicket(a.id)).assignee?.id === 'demo-owner');
  await admin.helpUpdate(a.id, { status: 'resolved' });
  check('member sees "Marked resolved"', (await me.thread(a.id)).messages.some((m) => m.kind === 'status' && m.body === 'Marked resolved'));
  const r = await me.send(a.id, 'Still happening.');
  check('member reply reopens a resolved ticket', r.reopened && (await me.thread(a.id)).status === 'open');
  await admin.helpUpdate(b.id, { status: 'closed' });
  await rejects('closed ticket asks for a new chat', () => me.send(b.id, 'one more'), /help_closed/);
  check('filters: closed', (await admin.helpTickets({ status: 'closed' })).some((t) => t.id === b.id) && !(await admin.helpTickets({ status: 'active' })).some((t) => t.id === b.id));
  check('filter: assigned to me', (await admin.helpTickets({ status: 'all', assignee: 'me' })).every((t) => t.assignee?.id === 'demo-mod'));
  const c = await admin.helpCounts();
  check('counts', c.open >= 1 && c.inProgress >= 1 && typeof c.unread === 'number');
  admin.reset();
  check('reset demo keeps this device’s own chats', readHelpDemo(kv).tickets.filter((t) => t.userId === DEVICE_USER_ID).length === 2);
  await admin.signOut();
  await rejects('signed out → not staff', () => admin.helpTickets({ status: 'all' }), /not_staff/);
  check('status filter helper', helpStatusMatches('active', 'in_progress') && !helpStatusMatches('active', 'closed') && helpStatusMatches('all', 'closed'));

  // ---------- server JSON ----------
  const row = mapHelpRow({ id: 'x', number: 42, code: 'HYB-000042', user: { id: 'u', name: 'Una' }, topic: 'gps', subject: 'S', status: 'open', priority: 1, assignee: null, created_at: '2026-12-16T18:00:00Z', last_message_at: '2026-12-16T18:05:00Z', unread: true, last_from: 'user', preview: 'p', messages: 2 });
  check('mapHelpRow', row.code === 'HYB-000042' && row.user?.name === 'Una' && row.unread && row.messages === 2 && row.lastMessageAt > row.createdAt);
  const det = mapHelpDetail({ id: 'x', number: 42, user: null, topic: 'gps', subject: 'S', status: 'in_progress', created_at: '2026-12-16T18:00:00Z', last_message_at: '2026-12-16T18:05:00Z', messages: [{ id: 'm', from_staff: true, internal: true, kind: 'message', body: 'n', author: { id: 's', name: 'Sam' }, created_at: '2026-12-16T18:01:00Z' }], other_tickets: [{ id: 'o', code: 'HYB-000041', subject: 'Old', status: 'closed', last_message_at: '2026-12-15T18:00:00Z' }] });
  check('mapHelpDetail', det.code === 'HYB-000042' && det.messages[0].internal && det.messages[0].author?.name === 'Sam' && det.otherTickets[0].code === 'HYB-000041');
  check('mapHelpCounts', mapHelpCounts({ open: 2, in_progress: 1, unread: 1, mine: 0 }).inProgress === 1);
  const mt = mapMyTicket({ id: 't', number: 7, topic: 'idea', subject: 'Rowing', status: 'resolved', created_at: '2026-12-16T18:00:00Z', last_message_at: '2026-12-16T18:00:00Z', unread: true, last: { from_staff: true, body: 'Thanks' } });
  check('mapMyTicket builds the code when missing', mt.code === 'HYB-000007' && mt.unread && mt.last?.fromStaff === true);
  check('mapMyThread has no staff fields', JSON.stringify(mapMyThread({ id: 't', number: 7, topic: 'idea', subject: 'R', status: 'open', created_at: 'x', last_message_at: 'x', messages: [{ id: 'm', from_staff: true, kind: 'message', body: 'b', created_at: 'x' }] })).indexOf('author') < 0);

  // ---------- source wiring ----------
  const app = src('src/App.tsx');
  check('Help button in the phone top bar', /<HelpButton variant="top" \/>/.test(app.slice(app.indexOf('className="topbar"'))));
  check('Help button in the desktop top-right bar', /className="desk-bar"><HelpButton variant="desk" \/>/.test(app));
  check('Help button in the sidebar footer (no extra row)', /side-foot-row"><ModeChip \/><HelpButton variant="side" \/>/.test(app));
  check('Help Center mounted once in the shell', (app.match(/<HelpHost \/>/g) || []).length === 1);
  check('Settings › Help links to the chat', /openHelp\(\)/.test(src('src/pages/Help.tsx')));
  const adm = src('src/admin/AdminApp.tsx');
  check('staff routes /help and /help/:id', /path="\/help" element={<HelpTickets \/>}/.test(adm) && /path="\/help\/:id" element={<HelpTicket \/>}/.test(adm));
  check('staff nav item with badge', /to: '\/help', label: 'Help tickets'/.test(adm));
  const mig = src('supabase/migrations/20261216180000_help_center.sql');
  check('migration: ticket numbers from a sequence', /create sequence if not exists public\.help_ticket_seq/.test(mig) && /default nextval\('public\.help_ticket_seq'\)/.test(mig) && /help_tickets_number_key/.test(mig));
  check('migration: RLS on both tables', /help_tickets enable row level security/.test(mig) && /help_messages enable row level security/.test(mig));
  check('migration: no direct writes for app users', /revoke all on public\.help_tickets, public\.help_messages from public, anon, authenticated/.test(mig) && !/grant (insert|update|delete)/i.test(mig));
  check('schema.sql carries the same section', src('supabase/schema.sql').includes(mig.trim().slice(0, 400)));
  const panel = src('src/components/HelpPanel.tsx') + src('src/components/HelpCenter.tsx') + src('src/lib/help.ts');
  check('no service key or secrets in client code', !/service_role|sb_secret|SUPABASE_SERVICE/i.test(panel));
  check('panel sits below calls (z-index < 940)', /\.hc-wrap \{[^}]*z-index: 930/.test(src('src/help.css')));

  console.log((failed ? 'FAILED ' + failed + ' of ' : 'all passed: ') + n + ' checks');
  if (failed) process.exit(1);
})();
