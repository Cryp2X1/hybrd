-- LOCAL TESTING ONLY. Help Center chat (v2.0): server-side ticket numbers, users see only their own tickets and
-- non-internal messages, staff (owner + moderator) see all, reply, add internal notes, assign and change status.
-- Runs from tools/test-social-sql.sh after test-social.sql (t.* helpers). Any failed check stops psql.
\set ON_ERROR_STOP 1
set client_min_messages = notice;
reset role;
-- U = Una · V = Vic (members) · S = Sam (owner) · D = Dee (moderator)
insert into auth.users (id, email, last_sign_in_at) values
  ('ae100000-0000-0000-0000-00000000000a', 'una@help.test', now()), ('ae100000-0000-0000-0000-00000000000b', 'vic@help.test', now()), ('ae100000-0000-0000-0000-00000000000f', 'sam@help.test', now()), ('ae100000-0000-0000-0000-00000000000e', 'dee@help.test', now());
insert into public.staff_members (user_id, role) values ('ae100000-0000-0000-0000-00000000000f', 'owner'), ('ae100000-0000-0000-0000-00000000000e', 'moderator') on conflict (user_id) do update set role = excluded.role;
create temp table hx (k text primary key, v uuid, n bigint, c text);
grant all on hx to authenticated, anon;
set role authenticated;
select t.as('ae100000-0000-0000-0000-00000000000a'); select public.social_create_profile('help.una', 'Una', '1990-01-01');
select t.as('ae100000-0000-0000-0000-00000000000b'); select public.social_create_profile('help.vic', 'Vic', '1990-01-01');

-- ===== no direct writes
select t.as('ae100000-0000-0000-0000-00000000000a');
select t.fails($$insert into public.help_tickets (user_id, subject) values ('ae100000-0000-0000-0000-00000000000a', 'Sneaky')$$, 'permission denied', 'members cannot insert tickets directly');
select t.fails($$select nextval('public.help_ticket_seq')$$, 'permission denied', 'members cannot draw ticket numbers themselves');
select t.fails($$select public.admin_help_tickets()$$, 'not_staff', 'staff queue is staff-only');
select t.fails($$select public.admin_help_reply(gen_random_uuid(), 'hi')$$, 'not_staff', 'replying as staff is staff-only');
select t.fails($$select public.help_open('', 'x')$$, 'help_body', 'first message must be 2+ characters');
select t.fails($$select public.help_open('', 'Valid message', 'billing')$$, 'help_invalid', 'topic must be known');

-- ===== members open tickets; numbers come from the server and are unique per chat
with o as (select public.help_open('', E'My GPS stops after 10 minutes\nwhen the screen locks on iPhone.', 'gps', '{"build":"2026.12.16-macfit","platform":"iOS"}') j)
insert into hx select 'u1', (j->>'id')::uuid, (j->>'number')::bigint, j->>'code' from o;
with o as (select public.help_open('Sync question', 'Do my workouts sync to my wife''s phone?', 'account') j)
insert into hx select 'u2', (j->>'id')::uuid, (j->>'number')::bigint, j->>'code' from o;
select t.as('ae100000-0000-0000-0000-00000000000b');
with o as (select public.help_open('', 'Hi', 'other') j)
insert into hx select 'v1', (j->>'id')::uuid, (j->>'number')::bigint, j->>'code' from o;
select t.ok((select count(distinct n) from hx where k in ('u1','u2','v1')) = 3 and (select count(distinct c) from hx where k in ('u1','u2','v1')) = 3, 'three chats → three different ticket numbers');
select t.ok((select bool_and(c ~ '^HYB-[0-9]{6}$') from hx), 'codes look like HYB-000123');
select t.ok((select n from hx where k = 'u2') > (select n from hx where k = 'u1') and (select n from hx where k = 'v1') > (select n from hx where k = 'u2'), 'numbers increase in order');
select t.ok((select c from hx where k = 'u1') = 'HYB-' || lpad((select n from hx where k = 'u1')::text, 6, '0'), 'code matches the number');
select t.ok((select subject from public.help_tickets where id = (select v from hx where k = 'v1')) = 'Help request', 'a very short first message gets a default subject');

-- ===== members only see their own
select t.ok(jsonb_array_length(public.help_my_tickets()) = 1, 'Vic sees only his own ticket');
select t.ok((select count(*) from public.help_tickets) = 1, 'RLS: Vic selects only his own ticket row');
select t.ok((select count(*) from public.help_messages) = 1, 'RLS: Vic selects only messages on his own ticket');
select t.fails($$select public.help_ticket_thread((select v from hx where k = 'u1'))$$, 'help_not_found', 'Vic cannot open Una''s ticket');
select t.fails($$select public.help_send((select v from hx where k = 'u1'), 'butting in')$$, 'help_not_found', 'Vic cannot write on Una''s ticket');
select t.fails($$select assignee_id from public.help_tickets$$, 'permission denied', 'members cannot read the assignee column');
select t.fails($$select author_id from public.help_messages$$, 'permission denied', 'members cannot read message authors');

select t.as('ae100000-0000-0000-0000-00000000000a');
select t.ok(jsonb_array_length(public.help_my_tickets()) = 2, 'Una sees her two tickets');
select t.ok((select subject from public.help_tickets where id = (select v from hx where k = 'u1')) = 'My GPS stops after 10 minutes', 'subject defaults to the first line');
select t.ok((public.help_open('', 'My route map is empty after this morning''s 10K run. Distance and time saved, but no line.', 'gps')->>'code') ~ '^HYB-', 'long message opens a ticket');
select t.ok((select subject from public.help_tickets where user_id = 'ae100000-0000-0000-0000-00000000000a' order by number desc limit 1) = 'My route map is empty after this morning''s 10K run.', 'subject stops at the first sentence');
insert into hx select 'u3', (j->>'id')::uuid, (j->>'number')::bigint, j->>'code' from (select public.help_open('', repeat('word ', 30), 'other') j) o;
select t.ok(right((select subject from public.help_tickets x where x.id = (select v from hx where k = 'u3')), 1) = '…', 'long first line without a full stop is cut at a word with …');
select public.help_send((select v from hx where k = 'u1'), 'It happens on every run.');
select t.ok(jsonb_array_length(public.help_ticket_thread((select v from hx where k = 'u1'))->'messages') = 2, 'thread has both messages');

-- ===== staff: queue, search by number, reply, internal note, status
select t.as('ae100000-0000-0000-0000-00000000000e');
select t.ok(jsonb_array_length(public.admin_help_tickets('all')) >= 3, 'moderator sees every ticket');
select t.ok((select count(*) from public.help_tickets) >= 3, 'RLS: staff select all ticket rows');
select t.ok(jsonb_array_length(public.admin_help_tickets('all', (select c from hx where k = 'u2'))) = 1, 'search by full code finds one ticket');
select t.ok((public.admin_help_tickets('all', '#' || (select n from hx where k = 'u2'))->0->>'id')::uuid = (select v from hx where k = 'u2'), 'search by #number');
select t.ok((public.admin_help_tickets('all', 'hyb' || (select n from hx where k = 'v1'))->0->>'id')::uuid = (select v from hx where k = 'v1'), 'search by hybNNN');
select t.ok(jsonb_array_length(public.admin_help_tickets('all', 'screen locks')) >= 1, 'search by message text');
select t.ok((public.admin_help_counts()->>'unread')::int >= 3, 'unread count for staff');
select t.ok((select (x->>'unread')::boolean from jsonb_array_elements(public.admin_help_tickets('all')) x where (x->>'id')::uuid = (select v from hx where k = 'u1')), 'Una''s ticket is unread for staff');
select t.ok(public.admin_help_ticket((select v from hx where k = 'u1'))->>'code' = (select c from hx where k = 'u1'), 'staff open the full ticket');
select t.ok(not (select (x->>'unread')::boolean from jsonb_array_elements(public.admin_help_tickets('all')) x where (x->>'id')::uuid = (select v from hx where k = 'u1')), 'opening marks it read for staff');
select public.admin_help_reply((select v from hx where k = 'u1'), 'Thanks Una, does it happen with Low Power Mode off?');
select public.admin_help_reply((select v from hx where k = 'u1'), 'Internal: likely iOS background GPS limit.', true);
select t.ok((select status from public.help_tickets where id = (select v from hx where k = 'u1')) = 'in_progress', 'first staff reply moves open → in progress');
select t.ok((public.admin_help_ticket((select v from hx where k = 'u1'))->'assignee'->>'id')::uuid = 'ae100000-0000-0000-0000-00000000000e', 'and assigns it to whoever replied');
select t.fails($$select public.admin_help_update((select v from hx where k = 'u1'), 'pending')$$, 'help_invalid', 'unknown status rejected');
select t.fails($$select public.admin_help_update((select v from hx where k = 'u1'), null, 'ae100000-0000-0000-0000-00000000000b')$$, 'help_invalid', 'only staff can be assigned');
select public.admin_help_update((select v from hx where k = 'u1'), null, 'ae100000-0000-0000-0000-00000000000f');
select t.ok((public.admin_help_ticket((select v from hx where k = 'u1'))->'assignee'->>'id')::uuid = 'ae100000-0000-0000-0000-00000000000f', 'reassigned to the owner');
select public.admin_help_update((select v from hx where k = 'u1'), 'resolved');
select t.ok((select status from public.help_tickets where id = (select v from hx where k = 'u1')) = 'resolved' and (select resolved_at from public.help_tickets where id = (select v from hx where k = 'u1')) is not null, 'resolved with a timestamp');

-- ===== member sees the staff reply, not the internal note or staff names; replying reopens a resolved ticket
select t.as('ae100000-0000-0000-0000-00000000000a');
select t.ok((select (x->>'unread')::boolean from jsonb_array_elements(public.help_my_tickets()) x where (x->>'id')::uuid = (select v from hx where k = 'u1')), 'Una has an unread staff reply');
select t.ok(public.help_ticket_thread((select v from hx where k = 'u1'))::text !~ 'Internal: likely', 'internal note hidden from the member');
select t.ok(public.help_ticket_thread((select v from hx where k = 'u1'))::text !~ 'author', 'no staff names or ids in the member thread');
select t.ok((select count(*) from public.help_messages where ticket_id = (select v from hx where k = 'u1')) = jsonb_array_length(public.help_ticket_thread((select v from hx where k = 'u1'))->'messages'), 'RLS: the member selects exactly the non-internal messages');
select t.fails($$select internal from public.help_messages$$, 'permission denied', 'members cannot read the internal flag');
select t.ok(public.help_ticket_thread((select v from hx where k = 'u1'))::text ~ 'Low Power Mode', 'member sees the staff reply');
select t.ok(public.help_ticket_thread((select v from hx where k = 'u1'))::text ~ 'Marked resolved', 'member sees the status line');
select public.help_mark_read((select v from hx where k = 'u1'));
select t.ok(not (select (x->>'unread')::boolean from jsonb_array_elements(public.help_my_tickets()) x where (x->>'id')::uuid = (select v from hx where k = 'u1')), 'mark read clears the dot');
select t.ok((public.help_send((select v from hx where k = 'u1'), 'Still happening, sorry!')->>'reopened')::boolean, 'reply on a resolved ticket reopens it');
select t.ok((select status from public.help_tickets where id = (select v from hx where k = 'u1')) = 'open', 'status back to open');

-- ===== closed tickets ask for a new chat
select t.as('ae100000-0000-0000-0000-00000000000f');
select public.admin_help_update((select v from hx where k = 'u2'), 'closed');
select t.ok(jsonb_array_length(public.admin_help_tickets('closed')) = 1 and jsonb_array_length(public.admin_help_tickets('active')) = 4, 'status filters');
select t.ok(jsonb_array_length(public.admin_help_tickets('active', null, 'me')) = 1, 'assigned-to-me filter');
select t.as('ae100000-0000-0000-0000-00000000000a');
select t.fails($$select public.help_send((select v from hx where k = 'u2'), 'one more thing')$$, 'help_closed', 'closed tickets cannot be written on');

-- ===== rate limit: 5 new chats an hour
select t.as('ae100000-0000-0000-0000-00000000000b');
do $$ begin for i in 1..4 loop perform public.help_open('', 'Question number ' || i, 'other'); end loop; end $$;
select t.fails($$select public.help_open('', 'Question number 5', 'other')$$, 'rate_limit', 'more than 5 new chats an hour → rate limited');

-- ===== account deletion removes their tickets
reset role;
delete from auth.users where id = 'ae100000-0000-0000-0000-00000000000b';
select t.ok(not exists (select 1 from public.help_tickets where user_id = 'ae100000-0000-0000-0000-00000000000b'), 'tickets are deleted with the account');
select t.ok(not exists (select 1 from public.help_messages m where not exists (select 1 from public.help_tickets t2 where t2.id = m.ticket_id)), 'no orphan messages');
do $$ begin raise notice 'help center: all checks passed'; end $$;
