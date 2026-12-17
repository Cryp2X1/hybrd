-- LOCAL TESTING ONLY. Bot & scam watch (v2.1): risk signals, review queue, staff actions (clear / restrict / remove),
-- the email re-signup block and its undo, server-side limits for new and high-risk accounts, the "Fake account or bot"
-- report reason, and the privacy rules (categories only, message requests only, never message text to staff).
-- Runs from tools/test-social-sql.sh after test-social.sql (t.* helpers). Any failed check stops psql.
\set ON_ERROR_STOP 1
set client_min_messages = notice;
reset role;
-- O owner · M moderator · S new scam account · Q older normal member · Z older account with scam bio + reports
-- V new but verified · R1..R8 older members who get messaged · F1/F2 friends
insert into auth.users (id, email, last_sign_in_at, created_at) values
  ('b0700000-0000-0000-0000-00000000000f', 'owner@bot.test', now(), now() - interval '200 days'), ('b0700000-0000-0000-0000-00000000000e', 'mod@bot.test', now(), now() - interval '200 days'),
  ('b0700000-0000-0000-0000-000000000005', 'Jay.Scam+1@GoogleMail.com', now(), now()),
  ('b0700000-0000-0000-0000-000000000006', 'quinn@bot.test', now(), now() - interval '90 days'), ('b0700000-0000-0000-0000-000000000007', 'zed@bot.test', now(), now() - interval '90 days'),
  ('b0700000-0000-0000-0000-000000000008', 'vera@bot.test', now(), now()),
  ('b0700000-0000-0000-0000-0000000000a1', 'r1@bot.test', now(), now() - interval '90 days'), ('b0700000-0000-0000-0000-0000000000a2', 'r2@bot.test', now(), now() - interval '90 days'),
  ('b0700000-0000-0000-0000-0000000000a3', 'r3@bot.test', now(), now() - interval '90 days'), ('b0700000-0000-0000-0000-0000000000a4', 'r4@bot.test', now(), now() - interval '90 days'),
  ('b0700000-0000-0000-0000-0000000000a5', 'r5@bot.test', now(), now() - interval '90 days'), ('b0700000-0000-0000-0000-0000000000a6', 'r6@bot.test', now(), now() - interval '90 days'),
  ('b0700000-0000-0000-0000-0000000000a7', 'r7@bot.test', now(), now() - interval '90 days'), ('b0700000-0000-0000-0000-0000000000a8', 'r8@bot.test', now(), now() - interval '90 days'),
  ('b0700000-0000-0000-0000-0000000000f1', 'f1@bot.test', now(), now() - interval '90 days'), ('b0700000-0000-0000-0000-0000000000f2', 'f2@bot.test', now(), now() - interval '90 days');
insert into public.staff_members (user_id, role) values ('b0700000-0000-0000-0000-00000000000f', 'owner'), ('b0700000-0000-0000-0000-00000000000e', 'moderator') on conflict (user_id) do update set role = excluded.role;
insert into auth.sessions (user_id) values ('b0700000-0000-0000-0000-000000000005'), ('b0700000-0000-0000-0000-000000000005'), ('b0700000-0000-0000-0000-0000000000a1');
create temp table bx (k text primary key, v uuid, j jsonb);
grant all on bx to authenticated, anon;
set role authenticated;
select t.as('b0700000-0000-0000-0000-00000000000f'); select public.social_create_profile('bg.owner', 'Owner', '1990-01-01');
select t.as('b0700000-0000-0000-0000-00000000000e'); select public.social_create_profile('bg.mod', 'Mod', '1990-01-01');
select t.as('b0700000-0000-0000-0000-000000000005'); select public.social_create_profile('jay.fitcoach', 'Jay', '1990-01-01');
select t.as('b0700000-0000-0000-0000-000000000006'); select public.social_create_profile('bg.quinn', 'Quinn', '1990-01-01');
select t.as('b0700000-0000-0000-0000-000000000007'); select public.social_create_profile('bg.zed', 'Zed', '1990-01-01', 'public', 'DM me on telegram for gains. Cashapp $zedfit');
select t.as('b0700000-0000-0000-0000-000000000008'); select public.social_create_profile('bg.vera', 'Vera', '1990-01-01');
select t.as('b0700000-0000-0000-0000-0000000000a1'); select public.social_create_profile('bg.r1', 'R1', '1990-01-01');
select t.as('b0700000-0000-0000-0000-0000000000a2'); select public.social_create_profile('bg.r2', 'R2', '1990-01-01');
select t.as('b0700000-0000-0000-0000-0000000000a3'); select public.social_create_profile('bg.r3', 'R3', '1990-01-01');
select t.as('b0700000-0000-0000-0000-0000000000a4'); select public.social_create_profile('bg.r4', 'R4', '1990-01-01');
select t.as('b0700000-0000-0000-0000-0000000000a5'); select public.social_create_profile('bg.r5', 'R5', '1990-01-01');
select t.as('b0700000-0000-0000-0000-0000000000a6'); select public.social_create_profile('bg.r6', 'R6', '1990-01-01');
select t.as('b0700000-0000-0000-0000-0000000000a7'); select public.social_create_profile('bg.r7', 'R7', '1990-01-01');
select t.as('b0700000-0000-0000-0000-0000000000a8'); select public.social_create_profile('bg.r8', 'R8', '1990-01-01');
select t.as('b0700000-0000-0000-0000-0000000000f1'); select public.social_create_profile('bg.f1', 'F1', '1990-01-01');
select t.as('b0700000-0000-0000-0000-0000000000f2'); select public.social_create_profile('bg.f2', 'F2', '1990-01-01');

-- ===== pure helpers (internal: not callable by app users, so checked as the database owner)
reset role;
select t.ok(public.botguard_text_flags('Hey! add me on WhatsApp') = array['contact'], 'WhatsApp → contact');
select t.ok('phone' = any(public.botguard_text_flags('text me 555-123-4567')), 'US phone number → phone');
select t.ok('payment' = any(public.botguard_text_flags('send it to my cashapp $jay99')), 'Cash App / $cashtag → payment');
select t.ok('crypto' = any(public.botguard_text_flags('Invest in bitcoin and double your money')), 'bitcoin → crypto');
select t.ok('crypto' = any(public.botguard_text_flags('wallet 0x52908400098527886E0F7030069857D2E4169EE7')), 'wallet address → crypto');
select t.ok('link' = any(public.botguard_text_flags('check https://bit.ly/abc')), 'URL → link');
select t.ok(cardinality(public.botguard_text_flags('Great run today! 5x5 squats at 100kg, 10:30 start, 3 sets of 10 12 15 20')) = 0, 'normal workout talk → no flags');
select t.ok(cardinality(public.botguard_text_flags('PR on 12/17/2026, 42.2 km in 3:58:21')) = 0, 'dates, distances and times are not phone numbers');
select t.ok(public.botguard_email_norm('J.O.Se+bots@GoogleMail.com') = 'jose@gmail.com', 'Gmail dots / +tags / googlemail fold into one address');
select t.ok(public.botguard_email_norm('Ann+x@Example.com') = 'ann@example.com', 'other domains: lowercase, no +tag, dots kept');
select t.ok(public.botguard_email_hash('a@b.co') ~ '^[0-9a-f]{64}$', 'email hash is SHA-256 hex');

set role authenticated;
-- ===== locked down for members
select t.as('b0700000-0000-0000-0000-000000000006');
select t.fails($$select public.admin_risk_queue()$$, 'not_staff', 'queue is staff-only');
select t.fails($$select public.admin_risk_case('b0700000-0000-0000-0000-000000000005')$$, 'not_staff', 'case is staff-only');
select t.fails($$select public.admin_risk_act('b0700000-0000-0000-0000-000000000005', 'clear')$$, 'not_staff', 'actions are staff-only');
select t.fails($$select public.admin_risk_set_settings('{"queue_threshold": 10}')$$, 'not_staff', 'settings are staff-only');
select t.fails($$select * from public.risk_flags$$, 'permission denied', 'members cannot read the queue table');
select t.fails($$select * from public.risk_events$$, 'permission denied', 'members cannot read pattern events');
select t.fails($$select * from public.signup_blocks$$, 'permission denied', 'members cannot read email blocks');
select t.fails($$insert into public.risk_flags (user_id, status) values ('b0700000-0000-0000-0000-000000000006', 'cleared')$$, 'permission denied', 'members cannot clear themselves');
select t.fails($$select public.botguard_rescore('b0700000-0000-0000-0000-000000000006')$$, 'permission denied', 'internal scorer is not callable');
select t.fails($$select public.botguard_score('b0700000-0000-0000-0000-000000000006')$$, 'permission denied', 'internal score is not callable');
select t.ok(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'risk_events' and data_type in ('text', 'character varying') and column_name <> 'kind'), 'risk_events has no column that could hold message text');

-- ===== settings: owner only, validated, logged
select t.as('b0700000-0000-0000-0000-00000000000e');
select t.fails($$select public.admin_risk_set_settings('{"new_friend_requests_per_hour": 3}')$$, 'owner_only', 'moderators cannot change thresholds');
select t.ok((public.admin_risk_settings()->>'dm_scan') = 'requests', 'moderators can read settings; text checks default to message requests only');
select t.as('b0700000-0000-0000-0000-00000000000f');
select t.fails($$select public.admin_risk_set_settings('{"queue_threshold": 95}')$$, 'admin_invalid', 'out-of-range threshold refused');
select t.fails($$select public.admin_risk_set_settings('{"new_requests_per_hour": "lots"}')$$, 'admin_invalid', 'non-numbers refused');
select t.ok((public.admin_risk_set_settings('{"new_friend_requests_per_hour": 3, "new_friend_requests_per_day": 5}')->>'new_friend_requests_per_hour')::int = 3, 'owner lowers the friend-request limit');
select t.ok(exists (select 1 from public.moderation_actions a where a.action = 'risk_settings' and a.internal_note like '%new_friend_requests_per_hour 10 → 3%'), 'settings change is in the moderation log with before → after');

-- ===== limits for new accounts (server-side)
select t.as('b0700000-0000-0000-0000-000000000005');
select public.social_send_request('b0700000-0000-0000-0000-0000000000a1'); select public.social_send_request('b0700000-0000-0000-0000-0000000000a2'); select public.social_send_request('b0700000-0000-0000-0000-0000000000a3');
select t.fails($$select public.social_send_request('b0700000-0000-0000-0000-0000000000a4')$$, 'rate_limit: max 3 friend requests an hour for new accounts', 'new account: 4th friend request in an hour refused');
insert into bx (k, v) select 'c' || n, public.dm_open_direct(('b0700000-0000-0000-0000-0000000000a' || n)::uuid) from generate_series(1, 5) n;
select t.fails($$select public.dm_open_direct('b0700000-0000-0000-0000-0000000000a6')$$, 'rate_limit: max 5 message requests an hour for new accounts', 'new account: 6th message request in an hour refused');
select t.as('b0700000-0000-0000-0000-000000000008');
select public.social_send_request('b0700000-0000-0000-0000-0000000000a1'); select public.social_send_request('b0700000-0000-0000-0000-0000000000a2'); select public.social_send_request('b0700000-0000-0000-0000-0000000000a3');
select t.fails($$select public.social_send_request('b0700000-0000-0000-0000-0000000000a4')$$, 'rate_limit.*new accounts', 'new unverified account limited too');
select t.as('b0700000-0000-0000-0000-00000000000f'); select public.admin_set_verified('b0700000-0000-0000-0000-000000000008', true);
select t.as('b0700000-0000-0000-0000-000000000008');
select t.ok(public.social_send_request('b0700000-0000-0000-0000-0000000000a4') = 'sent', 'verified accounts skip the new-account limits');
select t.as('b0700000-0000-0000-0000-000000000006');
select public.social_send_request('b0700000-0000-0000-0000-0000000000a1'); select public.social_send_request('b0700000-0000-0000-0000-0000000000a2'); select public.social_send_request('b0700000-0000-0000-0000-0000000000a3');
select t.ok(public.social_send_request('b0700000-0000-0000-0000-0000000000a4') = 'sent', 'older accounts are not limited');

-- ===== message requests: categories only; friend chats never checked
select t.as('b0700000-0000-0000-0000-000000000005');
insert into public.messages (conversation_id, body) values ((select v from bx where k = 'c1'), 'Hey! add me on WhatsApp +1 555 123 4567');
insert into public.messages (conversation_id, body) select v, 'Earn with bitcoin and double your money fast!' from bx where k in ('c2', 'c3', 'c4');
insert into public.messages (conversation_id, body) values ((select v from bx where k = 'c5'), 'hi, nice running pics');
reset role;
select t.ok((select count(*) from public.risk_events where user_id = 'b0700000-0000-0000-0000-000000000005') = 4, 'four pattern hits recorded for the scam account');
select t.ok((select cats from public.risk_events where user_id = 'b0700000-0000-0000-0000-000000000005' and other_id = 'b0700000-0000-0000-0000-0000000000a1') @> array['contact', 'phone'], 'WhatsApp + phone stored as categories');
select t.ok(not exists (select 1 from public.risk_events where other_id = 'b0700000-0000-0000-0000-0000000000a5'), 'a harmless message request stores nothing');
set role authenticated;
select t.as('b0700000-0000-0000-0000-0000000000f1'); select public.social_send_request('b0700000-0000-0000-0000-0000000000f2');
select t.as('b0700000-0000-0000-0000-0000000000f2'); select public.social_respond_request('b0700000-0000-0000-0000-0000000000f1', true);
select t.as('b0700000-0000-0000-0000-0000000000f1');
insert into bx (k, v) values ('ff', public.dm_open_direct('b0700000-0000-0000-0000-0000000000f2'));
insert into public.messages (conversation_id, body) values ((select v from bx where k = 'ff'), 'my whatsapp is +1 555 987 6543, cashapp $f1 for the race fee');
reset role;
select t.ok(not exists (select 1 from public.risk_events where user_id = 'b0700000-0000-0000-0000-0000000000f1'), 'messages between friends are never pattern-checked');
set role authenticated;

-- ===== reports (incl. the new "fake" reason) re-score right away
select t.as('b0700000-0000-0000-0000-0000000000a1');
insert into public.message_reports (target_type, conversation_id, reason) values ('conversation', (select v from bx where k = 'c1'), 'scam');
select t.as('b0700000-0000-0000-0000-0000000000a2');
insert into public.reports (target_type, target_id, reason) values ('user', 'b0700000-0000-0000-0000-000000000005', 'fake');
select t.as('b0700000-0000-0000-0000-0000000000a3');
insert into public.reports (target_type, target_id, reason, details) values ('user', 'b0700000-0000-0000-0000-000000000005', 'spam', 'same crypto message to everyone');
reset role;
select t.ok((select status from public.risk_flags where user_id = 'b0700000-0000-0000-0000-000000000005') = 'open', 'reported scam account is in the queue without anyone opening it');
set role authenticated;

-- older account with scam bio + 3 spam reports → High → limited "right now"
select t.as('b0700000-0000-0000-0000-0000000000a4'); insert into public.reports (target_type, target_id, reason) values ('user', 'b0700000-0000-0000-0000-000000000007', 'scam');
select t.as('b0700000-0000-0000-0000-0000000000a5'); insert into public.reports (target_type, target_id, reason) values ('user', 'b0700000-0000-0000-0000-000000000007', 'spam');
select t.as('b0700000-0000-0000-0000-0000000000a6'); insert into public.reports (target_type, target_id, reason) values ('user', 'b0700000-0000-0000-0000-000000000007', 'fake');
reset role;
select t.ok((select level from public.risk_flags where user_id = 'b0700000-0000-0000-0000-000000000007') = 'high' and (select score from public.risk_flags where user_id = 'b0700000-0000-0000-0000-000000000007') >= 60, 'reports + scam bio → High');
select t.ok((select signals::text from public.risk_flags where user_id = 'b0700000-0000-0000-0000-000000000007') like '%profile_text%', 'public bio signal listed');
set role authenticated;
select t.as('b0700000-0000-0000-0000-000000000007');
select public.social_send_request('b0700000-0000-0000-0000-0000000000a1'); select public.social_send_request('b0700000-0000-0000-0000-0000000000a2'); select public.social_send_request('b0700000-0000-0000-0000-0000000000a3');
select t.fails($$select public.social_send_request('b0700000-0000-0000-0000-0000000000a8')$$, 'rate_limit: max 3 friend requests an hour right now', 'open High score → limited (wording doesn''t reveal the flag)');
select t.as('b0700000-0000-0000-0000-00000000000f'); select public.admin_risk_set_settings('{"throttle_high_risk": false}');
select t.as('b0700000-0000-0000-0000-000000000007');
select t.ok(public.social_send_request('b0700000-0000-0000-0000-0000000000a8') = 'sent', 'owner can switch off limits for High accounts');
select t.as('b0700000-0000-0000-0000-00000000000f'); select public.admin_risk_set_settings('{"throttle_high_risk": true}');

-- ===== the queue (moderator)
select t.as('b0700000-0000-0000-0000-00000000000e');
insert into bx (k, j) values ('q', public.admin_risk_queue());
select t.ok(((select j from bx where k = 'q')->'rows'->0->'user'->>'id') = 'b0700000-0000-0000-0000-000000000005'::text, 'highest score first: the scam account tops the queue');
insert into bx (k, j) values ('s', public.admin_risk_case('b0700000-0000-0000-0000-000000000005'));
select t.ok(((select j from bx where k = 's')->>'score')::int >= 60 and (select j from bx where k = 's')->>'level' = 'high', 'scam account scores High');
select t.ok((select j from bx where k = 's')->'signals' @> '[{"key":"reports"},{"key":"dm_contact"},{"key":"dm_crypto"},{"key":"same_message"},{"key":"hit_limits"},{"key":"new_and_fast"}]', 'signals: reports, off-app contact, crypto, same message, hit limits, new + fast');
select t.ok((select j from bx where k = 's')::text !~* 'double your money|whatsapp \+1|555 123', 'case JSON never contains the private message text');
select t.ok((select j from bx where k = 's')->>'email' is null and (select j from bx where k = 's')->>'email_domain' = 'googlemail.com', 'moderators see the email domain only');
select t.ok(jsonb_array_length((select j from bx where k = 's')->'reports') = 3, 'case links the 3 reports (open them for the reported content)');
reset role;
select t.ok(not exists (select 1 from public.risk_flags f where f.user_id in ('b0700000-0000-0000-0000-00000000000f', 'b0700000-0000-0000-0000-00000000000e')), 'staff are never queued');
set role authenticated;
select t.ok(not exists (select 1 from jsonb_array_elements((select j from bx where k = 'q')->'rows') r where r->'user'->>'id' in ('b0700000-0000-0000-0000-0000000000a1'::text, 'b0700000-0000-0000-0000-0000000000f1'::text, 'b0700000-0000-0000-0000-0000000000f2'::text)), 'ordinary members are not in the queue');
select t.as('b0700000-0000-0000-0000-00000000000f');
select t.ok(public.admin_risk_case('b0700000-0000-0000-0000-000000000005')->>'email' = 'Jay.Scam+1@GoogleMail.com', 'owners see the email');

-- ===== actions: role checks
select t.as('b0700000-0000-0000-0000-00000000000e');
select t.fails($$select public.admin_risk_act('b0700000-0000-0000-0000-00000000000e', 'warn', 'Please stop spamming')$$, 'mod_self', 'not on yourself');
select t.fails($$select public.admin_risk_act('b0700000-0000-0000-0000-00000000000f', 'warn', 'Please stop spamming')$$, 'staff_target', 'never on staff');
select t.fails($$select public.admin_risk_act('b0700000-0000-0000-0000-000000000005', 'remove', 'Removed for running a scam')$$, 'owner_only', 'moderators cannot remove accounts');
select t.fails($$select public.admin_risk_act('b0700000-0000-0000-0000-000000000005', 'suspend', 'x')$$, 'admin_note', 'person-facing note required (5+ chars)');
select t.fails($$select public.admin_risk_act('b0700000-0000-0000-0000-000000000005', 'explode', 'Nope nope')$$, 'admin_invalid', 'unknown action refused');

-- clear = real person; re-opens only on a new spam report
select t.ok(public.admin_risk_act('b0700000-0000-0000-0000-000000000007', 'clear', null, 'Talked to them: real coach, bio fixed') ? 'decision_id', 'moderator marks Zed as a real person');
reset role;
select t.ok((select status from public.risk_flags where user_id = 'b0700000-0000-0000-0000-000000000007') = 'cleared', 'cleared');
select t.ok(exists (select 1 from public.moderation_actions where action = 'risk_clear' and target_user_id = 'b0700000-0000-0000-0000-000000000007' and internal_note like 'Talked to them%'), 'clear is logged with the note');
select public.botguard_refresh();
select t.ok((select status from public.risk_flags where user_id = 'b0700000-0000-0000-0000-000000000007') = 'cleared', 'stays cleared when nothing new happens');
set role authenticated;
select t.as('b0700000-0000-0000-0000-0000000000a7'); insert into public.reports (target_type, target_id, reason) values ('user', 'b0700000-0000-0000-0000-000000000007', 'scam');
reset role;
select t.ok((select status from public.risk_flags where user_id = 'b0700000-0000-0000-0000-000000000007') = 'open' and (select reopen_reason from public.risk_flags where user_id = 'b0700000-0000-0000-0000-000000000007') like 'New spam or scam report%', 'a new scam report re-opens it, with the reason');
set role authenticated;

-- restrict messaging through the existing decision system
select t.as('b0700000-0000-0000-0000-00000000000e');
select t.ok(public.admin_risk_act('b0700000-0000-0000-0000-000000000007', 'restrict_messaging', 'Messages you sent broke our spam guideline, so messaging is off for 7 days.', null, 7) ? 'decision_id', 'moderator restricts messaging');
reset role;
select t.ok(public.acct_msg_restricted('b0700000-0000-0000-0000-000000000007') and (select status from public.risk_flags where user_id = 'b0700000-0000-0000-0000-000000000007') = 'actioned', 'restriction active + queue row actioned');
set role authenticated;
select t.as('b0700000-0000-0000-0000-00000000000e');
select public.admin_lift((select (public.admin_risk_case('b0700000-0000-0000-0000-000000000007')->'flag'->>'decision_id')::uuid), 'Appeal: they were a real coach');
reset role;
select t.ok(not public.acct_msg_restricted('b0700000-0000-0000-0000-000000000007') and (select status from public.risk_flags where user_id = 'b0700000-0000-0000-0000-000000000007') = 'cleared', 'lifting the decision clears the queue row (undo)');
set role authenticated;

-- ===== remove (owner): terminate + clean-up + email block
select t.as('b0700000-0000-0000-0000-00000000000f');
insert into bx (k, j) values ('rm', public.admin_risk_act('b0700000-0000-0000-0000-000000000005', 'remove', 'Your account was removed for running a scam on HYBRD.', 'Crypto DMs to 4 strangers, 3 reports'));
reset role;
select t.ok(public.acct_terminated('b0700000-0000-0000-0000-000000000005'), 'account terminated (hidden everywhere, existing guards apply)');
select t.ok(((select j from bx where k = 'rm')->>'friend_requests_cancelled')::int = 3 and not exists (select 1 from public.friend_requests where sender_id = 'b0700000-0000-0000-0000-000000000005' and status = 'pending'), 'pending friend requests cancelled');
select t.ok(((select j from bx where k = 'rm')->>'message_requests_hidden')::int = 5 and not exists (select 1 from public.conversation_members where added_by = 'b0700000-0000-0000-0000-000000000005' and state = 'request'), 'unanswered message requests hidden from inboxes');
select t.ok(((select j from bx where k = 'rm')->>'sessions_revoked')::int = 2 and not exists (select 1 from auth.sessions where user_id = 'b0700000-0000-0000-0000-000000000005') and exists (select 1 from auth.sessions where user_id = 'b0700000-0000-0000-0000-0000000000a1'), 'their sessions signed out (nobody else''s)');
select t.ok(exists (select 1 from public.signup_blocks where email_hash = public.botguard_email_hash('jayscam@gmail.com')), 'email blocked as a hash');
select t.ok(not exists (select 1 from public.signup_blocks where email_hash ilike '%jay%' or reason ilike '%gmail%'), 'the address itself is not stored');
select t.ok(exists (select 1 from public.moderation_actions where action = 'risk_remove' and target_user_id = 'b0700000-0000-0000-0000-000000000005' and internal_note like '%3 pending friend requests cancelled, 5 message requests hidden, 2 sessions signed out, email blocked%'), 'clean-up logged');
select t.ok((select status from public.risk_flags where user_id = 'b0700000-0000-0000-0000-000000000005') = 'actioned', 'queue row actioned');
select t.fails($$insert into auth.users (id, email) values ('b0700000-0000-0000-0000-0000000000b1', 'jay.scam+again@gmail.com')$$, 'signup_blocked', 'same Gmail with dots / +tag cannot sign up again');
select t.fails($$update auth.users set email = 'JAYSCAM@gmail.com' where id = 'b0700000-0000-0000-0000-0000000000a8'$$, 'signup_blocked', 'nobody can switch an account to the blocked email');
insert into auth.users (id, email) values ('b0700000-0000-0000-0000-0000000000b2', 'someone.new@gmail.com');
select t.ok(true, 'other emails still sign up');

-- undo: owner reinstates → email block gone, row cleared, can sign up again
set role authenticated;
select t.as('b0700000-0000-0000-0000-00000000000f');
select public.admin_lift(((select j from bx where k = 'rm')->>'decision_id')::uuid, 'Appeal accepted: real person, account was hacked');
reset role;
select t.ok(not public.acct_terminated('b0700000-0000-0000-0000-000000000005') and not exists (select 1 from public.signup_blocks where user_id = 'b0700000-0000-0000-0000-000000000005'), 'reinstating removes the email block');
select t.ok((select status from public.risk_flags where user_id = 'b0700000-0000-0000-0000-000000000005') = 'cleared', 'and marks the queue row cleared');
insert into auth.users (id, email) values ('b0700000-0000-0000-0000-0000000000b3', 'jay.scam+back@gmail.com');
select t.ok(true, 'the email can sign up again after reinstating');

-- ===== privacy switch: text checks off deletes events and stops new ones
set role authenticated;
select t.as('b0700000-0000-0000-0000-00000000000f');
select public.admin_risk_set_settings('{"dm_scan": "off"}');
reset role;
select t.ok(not exists (select 1 from public.risk_events), 'turning text checks off deletes stored pattern events');
set role authenticated;
select t.as('b0700000-0000-0000-0000-000000000006');
insert into bx (k, v) values ('qr', public.dm_open_direct('b0700000-0000-0000-0000-0000000000a6'));
insert into public.messages (conversation_id, body) values ((select v from bx where k = 'qr'), 'add me on telegram');
reset role;
select t.ok(not exists (select 1 from public.risk_events), 'no new events while off');
set role authenticated;
select t.as('b0700000-0000-0000-0000-00000000000f');
select public.admin_risk_set_settings('{"dm_scan": "requests", "new_friend_requests_per_hour": 10, "new_friend_requests_per_day": 30}');
select t.ok((public.admin_risk_counts() ? 'open'), 'counts for the nav badge');
reset role;
