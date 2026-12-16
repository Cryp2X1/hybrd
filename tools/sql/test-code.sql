-- LOCAL TESTING ONLY. Owner Code section (v1.9): the Code lock (owner-set username + bcrypt password, rate limited,
-- expiring sessions) and code drafts (saved edits that never touch the live site). Runs from tools/test-social-sql.sh
-- after test-admin.sql (t.* helpers from test-social.sql). Any failed check stops psql.
\set ON_ERROR_STOP 1
set client_min_messages = notice;
reset role;
-- O = owner · P = second owner · M = moderator · A = app user
insert into auth.users (id, email, last_sign_in_at) values
  ('c0de0000-0000-0000-0000-00000000000f', 'code-owner@hybrd.test', now()), ('c0de0000-0000-0000-0000-00000000000e', 'code-owner2@hybrd.test', now()),
  ('c0de0000-0000-0000-0000-00000000000d', 'code-mod@hybrd.test', now()), ('c0de0000-0000-0000-0000-00000000000a', 'code-app@hybrd.test', now());
insert into public.staff_members (user_id, role) values ('c0de0000-0000-0000-0000-00000000000f', 'owner'), ('c0de0000-0000-0000-0000-00000000000e', 'owner'),
  ('c0de0000-0000-0000-0000-00000000000d', 'moderator');
select t.ok((select bool_and(rowsecurity) from pg_tables where schemaname = 'public' and tablename in ('code_lock', 'code_lock_attempts', 'code_sessions', 'code_drafts')), 'all code tables have RLS on');
select t.ok(not exists (select 1 from pg_policies where schemaname = 'public' and tablename like 'code\_%'), 'code tables have no API policies');

-- ===== nobody but owners
set role anon;
select t.fails($$select public.code_lock_status()$$, 'permission denied', 'anon cannot call code_lock_status');
select t.fails($$select public.code_unlock('x', 'y')$$, 'permission denied', 'anon cannot call code_unlock');
set role authenticated;
select t.as('c0de0000-0000-0000-0000-00000000000a');
select t.fails($$select public.code_lock_status()$$, 'not_staff', 'app users get not_staff');
select t.fails($$select public.code_lock_setup('jose', 'correct horse battery')$$, 'not_staff', 'app users cannot set the lock up');
select t.as('c0de0000-0000-0000-0000-00000000000d');
select t.fails($$select public.code_lock_status()$$, 'owner_only', 'moderators: status is owner-only');
select t.fails($$select public.code_lock_setup('modlock', 'correct horse battery')$$, 'owner_only', 'moderators cannot set the lock up');
select t.fails($$select public.code_unlock('modlock', 'correct horse battery')$$, 'owner_only', 'moderators cannot unlock');
select t.fails($$select public.code_drafts_list('x')$$, 'owner_only', 'moderators cannot list drafts');
select t.fails($$select public.code_draft_save('x', 'a', 'b', 'src/a.ts', 'x', null, null)$$, 'owner_only', 'moderators cannot save drafts');
select t.fails($$select * from public.code_drafts$$, 'permission denied', 'code_drafts is not readable through the API');
select t.fails($$select * from public.code_lock$$, 'permission denied', 'code_lock is not readable through the API');
select t.fails($$select public.code_lock_verify('c0de0000-0000-0000-0000-00000000000d', 'a', 'b', 'x')$$, 'permission denied', 'internal verify is not callable');
select t.fails($$select public.code_session_new('c0de0000-0000-0000-0000-00000000000d')$$, 'permission denied', 'internal session_new is not callable');
select t.fails($$select public.code_lock_reset()$$, 'permission denied', 'lock reset is SQL-editor only');
select t.fails($$select public.code_drafts_mark_deployed(array[]::uuid[])$$, 'permission denied', 'mark deployed is SQL-editor only');

-- ===== first-time setup by an owner
select t.as('c0de0000-0000-0000-0000-00000000000f');
select t.ok((public.code_lock_status()->>'configured')::boolean = false, 'not configured yet');
select t.ok(public.code_unlock('jose', 'whatever-whatever')->>'error' = 'code_lock_not_set', 'unlock before setup says not set');
select t.fails($$select public.code_lock_setup('j', 'correct horse battery')$$, 'code_lock_username', 'username too short');
select t.fails($$select public.code_lock_setup('jose code', 'correct horse battery')$$, 'code_lock_username', 'username with a space');
select t.fails($$select public.code_lock_setup('jose', 'short')$$, 'code_lock_password', 'password under 12 characters');
select t.fails($$select public.code_lock_setup('josecode', 'my-josecode-2026')$$, 'code_lock_password', 'password containing the username');
select (public.code_lock_setup('  JoseCode ', 'Correct Horse Battery 9')) ->> 'token' as tok0 \gset
select t.ok(length(:'tok0') = 64, 'setup returns a 64-hex session token');
select t.fails($$select public.code_lock_setup('newlock', 'another long password')$$, 'code_lock_exists', 'setup only works once');
select t.as('c0de0000-0000-0000-0000-00000000000e');
select t.fails($$select public.code_lock_setup('newlock', 'another long password')$$, 'code_lock_exists', 'a second owner cannot overwrite the lock');
reset role;
select t.ok((select username from public.code_lock) = 'josecode', 'username stored trimmed + lowercase');
select t.ok((select pw_hash like '$2a$10$%' and pw_hash not like '%Correct%' from public.code_lock), 'only a bcrypt hash is stored');
select t.ok((select count(*) from public.code_sessions where token_hash = encode(extensions.digest(:'tok0', 'sha256'), 'hex')) = 1, 'only the token hash is stored');
select t.ok((select count(*) from public.code_sessions where token_hash = :'tok0') = 0, 'the raw token is not stored');
set role authenticated;

-- ===== unlock
select t.as('c0de0000-0000-0000-0000-00000000000f');
select t.ok((public.code_lock_status(:'tok0')->>'unlocked')::boolean, 'setup session is unlocked');
select t.ok(public.code_unlock('josecode', 'wrong password!!')->>'error' = 'code_lock_bad', 'wrong password rejected');
select t.ok((public.code_unlock('josecode', 'wrong password!!')->>'attempts_left')::int = 3, 'wrong tries are counted (3 left)');
select t.ok(public.code_unlock('notjose', 'Correct Horse Battery 9')->>'error' = 'code_lock_bad', 'wrong username rejected');
select (public.code_unlock('JOSECODE', 'Correct Horse Battery 9')) ->> 'token' as tok \gset
select t.ok(length(:'tok') = 64, 'right username (any case) + password unlocks');
select t.ok(not (public.code_lock_status(:'tok0')->>'unlocked')::boolean, 'unlocking again ends the previous session');
select t.fails(format('select public.code_drafts_list(%L)', :'tok0'), 'code_locked', 'old token no longer works');
select t.fails($$select public.code_drafts_list('nope')$$, 'code_locked', 'made-up token rejected');
select t.ok(jsonb_array_length(public.code_drafts_list(:'tok')) = 0, 'no drafts yet');
select t.as('c0de0000-0000-0000-0000-00000000000e');
select t.fails(format('select public.code_drafts_list(%L)', :'tok'), 'code_locked', 'another owner cannot use my token');
select t.as('c0de0000-0000-0000-0000-00000000000d');
select t.fails(format('select public.code_drafts_list(%L)', :'tok'), 'owner_only', 'a moderator holding an owner token is still refused');

-- ===== drafts: saving needs the session AND the credentials again
select t.as('c0de0000-0000-0000-0000-00000000000f');
reset role; delete from public.code_lock_attempts; set role authenticated;
select t.ok(public.code_draft_save(:'tok', 'josecode', 'wrong password!!', 'src/App.tsx', 'export {}', 'abc', '2026.12.16-x', 'try')->>'error' = 'code_lock_bad', 'save with the wrong password is refused');
reset role; select t.ok((select count(*) from public.code_drafts) = 0, 'refused save wrote nothing'); select t.ok((select count(*) from public.code_lock_attempts where not ok and purpose = 'save') = 1, 'refused save is still counted'); set role authenticated;
select t.fails(format('select public.code_draft_save(%L, %L, %L, %L, %L, null, null)', :'tok', 'josecode', 'Correct Horse Battery 9', '../etc/passwd', 'x'), 'code_path', 'path traversal refused');
select t.fails(format('select public.code_draft_save(%L, %L, %L, %L, %L, null, null)', :'tok', 'josecode', 'Correct Horse Battery 9', '.env', 'X=1'), 'code_path', '.env refused');
select t.fails(format('select public.code_draft_save(%L, %L, %L, %L, %L, null, null)', :'tok', 'josecode', 'Correct Horse Battery 9', 'src/.env.local', 'X=1'), 'code_path', 'nested .env refused');
select t.fails(format('select public.code_draft_save(%L, %L, %L, %L, %L, null, null)', :'tok', 'josecode', 'Correct Horse Battery 9', 'node_modules/x/index.js', 'x'), 'code_path', 'node_modules refused');
select t.fails($$select public.code_draft_save('nope', 'josecode', 'Correct Horse Battery 9', 'src/App.tsx', 'x', null, null)$$, 'code_locked', 'save without an unlocked session refused');
select (public.code_draft_save(:'tok', 'josecode', 'Correct Horse Battery 9', 'src/App.tsx', 'export const héllo = 1;', 'basesha1', '2026.12.16-profilebadge', 'Rename hello')->'draft') ->> 'id' as d1 \gset
select (public.code_draft_save(:'tok', 'josecode', 'Correct Horse Battery 9', 'src/App.tsx', 'export const hello = 2;', 'basesha1', '2026.12.16-profilebadge', null)->'draft') ->> 'id' as d2 \gset
select t.ok(jsonb_array_length(public.code_drafts_list(:'tok')) = 2, 'two revisions in the history');
select t.ok(public.code_drafts_list(:'tok')->0->>'id' = :'d2', 'newest first');
select t.ok(public.code_drafts_list(:'tok')->0->'author'->>'id' = 'c0de0000-0000-0000-0000-00000000000f', 'history shows who saved');
select t.ok(not (public.code_drafts_list(:'tok')->0 ? 'content'), 'list does not include file contents');
select t.ok(public.code_draft_get(:'tok', :'d1')->>'content' = 'export const héllo = 1;', 'get returns the content');
select t.ok(public.code_draft_get(:'tok', :'d1')->>'content_sha' = encode(sha256(convert_to('export const héllo = 1;', 'UTF8')), 'hex'), 'content_sha is SHA-256 of the UTF-8 text');
select t.ok(public.code_draft_get(:'tok', :'d1')->>'base_build' = '2026.12.16-profilebadge', 'records the build it was based on');
-- revert
select t.ok(public.code_draft_revert(:'tok', 'josecode', 'nope nope nope', :'d2')->>'error' = 'code_lock_bad', 'revert needs the password');
select t.ok(public.code_draft_revert(:'tok', 'josecode', 'Correct Horse Battery 9', :'d2')->'draft'->>'status' = 'reverted', 'revert marks the revision reverted');
select t.ok(public.code_draft_get(:'tok', :'d2')->'reverted_by'->>'id' = 'c0de0000-0000-0000-0000-00000000000f', 'records who reverted');
select t.fails(format('select public.code_draft_revert(%L, %L, %L, %L)', :'tok', 'josecode', 'Correct Horse Battery 9', :'d2'), 'code_not_draft', 'cannot revert twice');

-- ===== expiry and relock
reset role; update public.code_sessions set last_seen_at = now() - interval '11 minutes' where token_hash = encode(extensions.digest(:'tok', 'sha256'), 'hex'); set role authenticated;
select t.fails(format('select public.code_drafts_list(%L)', :'tok'), 'code_locked', 'session ends after 10 idle minutes');
select (public.code_unlock('josecode', 'Correct Horse Battery 9')) ->> 'token' as tok \gset
reset role; update public.code_sessions set expires_at = now() - interval '1 second' where token_hash = encode(extensions.digest(:'tok', 'sha256'), 'hex'); set role authenticated;
select t.fails(format('select public.code_drafts_list(%L)', :'tok'), 'code_locked', 'session ends after 60 minutes even when active');
select (public.code_unlock('josecode', 'Correct Horse Battery 9')) ->> 'token' as tok \gset
select public.code_relock(:'tok');
select t.fails(format('select public.code_drafts_list(%L)', :'tok'), 'code_locked', 'relock ends the session');
reset role; update public.staff_members set role = 'moderator' where user_id = 'c0de0000-0000-0000-0000-00000000000e'; set role authenticated;
select t.as('c0de0000-0000-0000-0000-00000000000f');
select (public.code_unlock('josecode', 'Correct Horse Battery 9')) ->> 'token' as tok \gset
reset role; update public.staff_members set role = 'moderator' where user_id = 'c0de0000-0000-0000-0000-00000000000f'; set role authenticated;
select t.fails(format('select public.code_drafts_list(%L)', :'tok'), 'owner_only', 'losing the owner role kills access immediately');
reset role; update public.staff_members set role = 'owner' where user_id in ('c0de0000-0000-0000-0000-00000000000f', 'c0de0000-0000-0000-0000-00000000000e'); set role authenticated;

-- ===== rate limit
reset role; delete from public.code_lock_attempts; set role authenticated;
select t.as('c0de0000-0000-0000-0000-00000000000f');
select public.code_unlock('josecode', 'bad bad bad ' || g) from generate_series(1, 4) g;
select t.ok(public.code_unlock('josecode', 'bad bad bad 5')->>'error' = 'code_lock_blocked', '5th wrong try locks it');
select t.ok(public.code_unlock('josecode', 'Correct Horse Battery 9')->>'error' = 'code_lock_blocked', 'even the right password is refused while locked out');
select t.ok((public.code_lock_status()->>'locked_until')::timestamptz > now() + interval '14 minutes', 'status shows when it opens again');
reset role; select t.ok((select count(*) from public.code_lock_attempts) = 5, 'tries while locked out are not even checked'); set role authenticated;
select t.as('c0de0000-0000-0000-0000-00000000000e');
select t.ok(public.code_unlock('josecode', 'Correct Horse Battery 9') ? 'token', 'another owner is not locked out by 5 tries');
select public.code_unlock('josecode', 'bad bad bad ' || g) from generate_series(1, 5) g;
select t.ok(public.code_unlock('josecode', 'Correct Horse Battery 9')->>'error' = 'code_lock_blocked', '10 wrong tries from anyone lock everyone out');
reset role; update public.code_lock_attempts set created_at = created_at - interval '16 minutes'; set role authenticated;
select t.as('c0de0000-0000-0000-0000-00000000000f');
select (public.code_unlock('josecode', 'Correct Horse Battery 9')) ->> 'token' as tok \gset
select t.ok(length(:'tok') = 64, 'lock opens again after 15 minutes');
reset role; delete from public.code_lock_attempts;
insert into public.code_lock_attempts (user_id, purpose, ok, created_at) select 'c0de0000-0000-0000-0000-00000000000f', 'unlock', false, now() - interval '2 hours' - g * interval '1 minute' from generate_series(1, 15) g;
set role authenticated;
select t.ok(coalesce(public.code_unlock('josecode', 'Correct Horse Battery 9')->>'error', '') <> 'code_lock_blocked', '15 tries spread over the day, last over an hour ago: allowed');
reset role; update public.code_lock_attempts set created_at = now() - interval '30 minutes' where id = (select max(id) from public.code_lock_attempts where not ok); set role authenticated;
select t.ok(public.code_unlock('josecode', 'Correct Horse Battery 9')->>'error' = 'code_lock_blocked', '15 wrong tries in 24 hours: locked for an hour');
reset role; delete from public.code_lock_attempts; set role authenticated;

-- ===== change credentials
select (public.code_unlock('josecode', 'Correct Horse Battery 9')) ->> 'token' as tok \gset
select t.fails(format('select public.code_lock_change(%L, %L, %L, %L, %L)', :'tok', 'josecode', 'Correct Horse Battery 9', 'jm', 'new long password 1'), 'code_lock_username', 'new username validated');
select t.ok(public.code_lock_change(:'tok', 'josecode', 'wrong password!!', 'jmcode', 'new long password 1')->>'error' = 'code_lock_bad', 'change needs the current password');
select t.ok((public.code_lock_change(:'tok', 'josecode', 'Correct Horse Battery 9', 'jmcode', 'new long password 1')->>'ok')::boolean, 'credentials changed');
select t.ok(public.code_unlock('josecode', 'Correct Horse Battery 9')->>'error' = 'code_lock_bad', 'old credentials stop working');
select t.ok(public.code_unlock('jmcode', 'new long password 1') ? 'token', 'new credentials work');

-- ===== SQL editor: mark deployed, reset
reset role;
select t.ok(public.code_drafts_mark_deployed(array[:'d1']::uuid[]) = 1, 'deploy marks drafts deployed');
select t.ok((select status from public.code_drafts where id = :'d1') = 'deployed', 'draft is marked deployed');
select public.code_lock_reset();
select t.ok(not exists (select 1 from public.code_lock), 'reset removes the lock');
select t.ok(not exists (select 1 from public.code_sessions where ended_at is null), 'reset ends every session');
select t.ok((select count(*) from public.code_drafts) = 2, 'reset keeps the drafts');
set role authenticated; select t.as('c0de0000-0000-0000-0000-00000000000f');
select t.ok((public.code_lock_status()->>'configured')::boolean = false, 'after reset the owner sets a new lock in the console');
reset role;
