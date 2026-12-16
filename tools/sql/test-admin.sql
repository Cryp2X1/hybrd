-- LOCAL TESTING ONLY. Staff admin console (v1.8): staff roles enforced by the database, misconduct claims + app issues,
-- case workflow (assign, notes, status, history), warnings (acknowledge), suspensions, terminations (owner-only), lifting /
-- reinstating, appeals on terminations, the verified checkmark (owner-only, frozen for app users) and staff management.
-- Runs from tools/test-social-sql.sh after test-social.sql (t.* helpers). Any failed check stops psql.
\set ON_ERROR_STOP 1
set client_min_messages = notice;
reset role;
-- O = Jose (owner) · M = Mo (moderator) · A = Ann · B = Bob (breaks rules) · C = Cat (terminated, then reinstated)
insert into auth.users (id, email, last_sign_in_at) values
  ('ad000000-0000-0000-0000-00000000000f', 'owner@hybrd.test', now()), ('ad000000-0000-0000-0000-00000000000e', 'Mod@HYBRD.test', now()),
  ('ad000000-0000-0000-0000-00000000000a', 'ann@x.test', now()), ('ad000000-0000-0000-0000-00000000000b', 'bob@x.test', now()),
  ('ad000000-0000-0000-0000-00000000000c', 'cat@x.test', now());
create temp table ax (k text primary key, v uuid);
grant all on ax to authenticated, anon;
set role authenticated;
select t.as('ad000000-0000-0000-0000-00000000000f'); select public.social_create_profile('ad.jose', 'Jose', '1990-01-01');
select t.as('ad000000-0000-0000-0000-00000000000e'); select public.social_create_profile('ad.mo', 'Mo', '1990-01-01');
select t.as('ad000000-0000-0000-0000-00000000000a'); select public.social_create_profile('ad.ann', 'Ann', '1990-01-01');
select t.as('ad000000-0000-0000-0000-00000000000b'); select public.social_create_profile('ad.bob', 'Bob', '1990-01-01');
select t.as('ad000000-0000-0000-0000-00000000000c'); select public.social_create_profile('ad.cat', 'Cat', '1990-01-01');

-- ===== nobody becomes staff, verified or un-banned from the app
select t.as('ad000000-0000-0000-0000-00000000000a');
select t.fails($$insert into public.staff_members (user_id, role) values ('ad000000-0000-0000-0000-00000000000a', 'owner')$$, 'permission denied', 'app users cannot insert themselves into staff_members');
select t.fails($$select public.admin_bootstrap_owner('ann@x.test')$$, 'permission denied', 'bootstrap is SQL-editor only');
select t.fails($$select public.admin_whoami()$$, 'not_staff', 'admin_whoami rejects a normal account');
select t.fails($$select public.admin_dashboard()$$, 'not_staff', 'dashboard is staff-only');
select t.fails($$select public.admin_users()$$, 'not_staff', 'user directory is staff-only');
select t.fails($$select public.admin_enforce('ad000000-0000-0000-0000-00000000000b', 'warn', 'respect', 'Be kind please')$$, 'not_staff', 'enforcement is staff-only');
select t.fails($$select public.admin_set_verified('ad000000-0000-0000-0000-00000000000a', true)$$, 'not_staff', 'verify is staff-only');
select t.fails($q$update public.social_profiles set is_verified = true, verified_at = now() where id = 'ad000000-0000-0000-0000-00000000000a'$q$, 'permission denied', 'a user cannot give themselves the verified checkmark (column not writable)');
select t.ok(not (select is_verified from public.social_profiles where id = 'ad000000-0000-0000-0000-00000000000a'), 'still not verified');
select t.fails($$delete from public.social_bans$$, 'permission denied', 'a user cannot clear bans');
select t.ok(not public.is_staff() and not public.is_owner() and public.staff_role() is null, 'is_staff / is_owner false for normal users');
select t.fails($$select public.staff_require()$$, 'permission denied', 'staff_require is internal');

-- ===== first owner from the SQL editor
reset role;
select public.admin_bootstrap_owner('OWNER@hybrd.test');
set role authenticated;
select t.as('ad000000-0000-0000-0000-00000000000f');
select t.ok(public.is_owner() and public.admin_whoami()->>'role' = 'owner', 'bootstrap made Jose an owner');
select t.fails($$select public.admin_add_staff('nobody@x.test', 'moderator')$$, 'staff_no_account', 'adding staff needs an existing account');
select t.ok(public.admin_add_staff('mod@hybrd.test', 'moderator') = 'ad000000-0000-0000-0000-00000000000e', 'owner adds a moderator by email (case-insensitive)');
select t.fails($$select public.admin_add_staff('mod@hybrd.test', 'moderator')$$, 'staff_exists', 'no duplicate staff');
select t.fails($$select public.admin_remove_staff('ad000000-0000-0000-0000-00000000000f')$$, 'staff_last_owner', 'the last owner cannot be removed');
select t.fails($$select public.admin_set_staff_role('ad000000-0000-0000-0000-00000000000f', 'moderator')$$, 'staff_last_owner', 'the last owner cannot be demoted');

select t.as('ad000000-0000-0000-0000-00000000000e');
select t.ok(public.is_staff() and not public.is_owner() and public.is_moderator(), 'Mo is staff, a moderator, not an owner');
select t.fails($$select public.admin_add_staff('ann@x.test', 'owner')$$, 'owner_only', 'moderators cannot add staff');
select t.fails($$select public.admin_remove_staff('ad000000-0000-0000-0000-00000000000f')$$, 'owner_only', 'moderators cannot remove staff');
select t.ok(jsonb_array_length(public.admin_staff()) = 2, 'staff can see the staff list (for assigning)');
select t.ok((select count(*) from jsonb_array_elements(public.admin_staff()) e where e->>'email' is not null) = 1, 'moderators only see their own email in the staff list');
select t.ok((select count(*) from jsonb_array_elements(public.admin_users()) e where e->>'email' is not null) = 0, 'moderators never see emails in the directory');
select t.ok(public.mod_queue() is not null, 'staff can open the in-app moderation queue too');

-- ===== users file claims and app issues
select t.as('ad000000-0000-0000-0000-00000000000a');
insert into ax values ('claim', public.support_submit('misconduct', 'harassment', 'Bob keeps insulting me', 'He comments insults on every run I post.', 'ad000000-0000-0000-0000-00000000000b'));
insert into ax values ('bug', public.support_submit('app_issue', 'gps', 'GPS drops on runs', 'GPS stops after 10 minutes when the screen locks.', null, null, '{"build":"2026.12.16-admin","platform":"iPhone"}'));
select t.fails($$select public.support_submit('misconduct', 'harassment', 'Me', 'Claim about myself here', 'ad000000-0000-0000-0000-00000000000a')$$, 'support_self', 'no claims about yourself');
select t.fails($$select public.support_submit('misconduct', 'crash', 'Wrong', 'Wrong category for kind')$$, 'support_cases_kind_chk', 'category must match the kind');
select t.fails($$select public.support_submit('app_issue', 'bug', 'x', 'too short')$$, 'support_title', 'title length checked');
select t.ok((select priority from public.support_cases where id = (select v from ax where k = 'claim')) is null, 'reporters cannot read support_cases directly');
select t.ok(jsonb_array_length(public.support_my_cases()) = 2 and public.support_my_cases()::text !~ 'assignee', 'My requests: 2 cases, no staff fields');
do $$ begin for i in 1..3 loop perform public.support_submit('app_issue', 'bug', 'Bug ' || i, 'Something broke number ' || i); end loop; end $$;
select t.fails($$select public.support_submit('app_issue', 'bug', 'Bug 6', 'Something broke number 6')$$, 'rate_limit', 'more than 5 an hour → rate limited');
select t.as('ad000000-0000-0000-0000-00000000000b');
select t.ok(jsonb_array_length(public.support_my_cases()) = 0, 'Bob cannot see the claim about him');

-- ===== case workflow
select t.as('ad000000-0000-0000-0000-00000000000e');
select t.ok(jsonb_array_length(public.admin_cases('misconduct')) = 1 and public.admin_cases('misconduct')->0->>'priority' = '1', 'misconduct queue: 1 claim, harassment = high priority');
select t.ok(jsonb_array_length(public.admin_cases('app_issue')) = 4, 'app issue queue: 4');
select t.ok(jsonb_array_length(public.admin_cases('all', 'active', null, 'insult')) = 1, 'search finds the claim by text');
select public.admin_case_update('case', (select v from ax where k = 'claim'), 'in_review', 'ad000000-0000-0000-0000-00000000000e');
select public.admin_case_note('case', (select v from ax where k = 'claim'), 'Checked 3 comments, all insults.');
select t.ok(public.admin_case('case', (select v from ax where k = 'claim'))->>'status' = 'in_review', 'status → in review');
select t.ok(public.admin_case('case', (select v from ax where k = 'claim'))->'assignee'->>'name' = 'Mo', 'assigned to Mo');
select t.ok(jsonb_array_length(public.admin_case('case', (select v from ax where k = 'claim'))->'events') = 4, 'history: created, assign, status, note');
select t.ok(jsonb_array_length(public.admin_cases('all', 'active', 'me')) = 1, 'assigned-to-me filter');
select t.fails($$select public.admin_case_update('case', (select v from ax where k = 'claim'), null, 'ad000000-0000-0000-0000-00000000000a')$$, 'only be assigned to staff', 'cases only go to staff');

-- ===== warn (linked to the case), acknowledge
select t.ok(public.admin_enforce('ad000000-0000-0000-0000-00000000000b', 'warn', 'respect', 'Insulting other athletes breaks our Respect people guideline.', 'claim 1', null, 'case', (select v from ax where k = 'claim')) is not null, 'Mo warns Bob');
select t.ok(public.admin_case('case', (select v from ax where k = 'claim'))->>'status' = 'resolved', 'warning resolved the case');
select t.fails($$select public.admin_enforce('ad000000-0000-0000-0000-00000000000b', 'warn', null, 'Missing guideline here')$$, 'mod_guideline', 'guideline required');
select t.fails($$select public.admin_enforce('ad000000-0000-0000-0000-00000000000b', 'warn', 'respect', 'x')$$, 'admin_note', 'message to the person required');
select t.as('ad000000-0000-0000-0000-00000000000b');
select t.ok(public.account_status()->'decisions'->0->>'kind' = 'warn' and public.account_status()->'decisions'->0->>'acknowledged_at' is null, 'Bob sees the warning, not yet acknowledged');
select t.ok(public.account_status()->'decisions'->0->>'guideline' = 'respect', 'the warning cites the guideline');
select public.account_ack_warning((public.account_status()->'decisions'->0->>'id')::uuid);
select t.ok(public.account_status()->'decisions'->0->>'acknowledged_at' is not null, 'Bob acknowledged it');
select t.fails($$select public.appeal_submit((public.account_status()->'decisions'->0->>'id')::uuid, 'I did nothing wrong at all')$$, 'appeal_not_found', 'warnings are not appealable');

-- ===== suspend (moderator), enforced server-side, lift
select t.as('ad000000-0000-0000-0000-00000000000e');
insert into ax values ('sus', public.admin_enforce('ad000000-0000-0000-0000-00000000000b', 'suspend', 'respect', 'Repeated insults after a warning.', null, 3));
select t.fails($$select public.admin_enforce('ad000000-0000-0000-0000-00000000000b', 'suspend', 'respect', 'No days given here', null, 0)$$, 'mod_days', 'suspension needs 1-365 days');
select t.as('ad000000-0000-0000-0000-00000000000b');
select t.fails($$insert into public.posts (body, audience) values ('Suspended post', 'public')$$, 'acct_suspended', 'a suspended user cannot post');
select t.ok(public.account_status()->'decisions'->0->>'kind' = 'suspend' and (public.account_status()->'decisions'->0->>'ends_at')::timestamptz > now() + interval '2 days', 'Bob sees the suspension with its end date');
select t.as('ad000000-0000-0000-0000-00000000000a');
select t.ok((select count(*) from public.social_profiles where id = 'ad000000-0000-0000-0000-00000000000b') = 0, 'a suspended profile is hidden');
select t.as('ad000000-0000-0000-0000-00000000000e');
select t.ok(public.admin_user('ad000000-0000-0000-0000-00000000000b')->>'status' = 'suspended', 'directory: Bob suspended');
select t.fails($$select public.admin_lift((select v from ax where k = 'sus'), 'no')$$, 'admin_note', 'lifting needs a reason');
select public.admin_lift((select v from ax where k = 'sus'), 'Apologised and deleted the comments.');
select t.fails($$select public.admin_lift((select v from ax where k = 'sus'), 'Second time lifting')$$, 'admin_already', 'cannot lift twice');
select t.as('ad000000-0000-0000-0000-00000000000b');
insert into public.posts (body, audience) values ('Back again', 'public');
select t.ok(true, 'after the lift Bob can post again');

-- ===== terminate (owner only), ban enforced, appeal, reinstate
select t.as('ad000000-0000-0000-0000-00000000000e');
select t.fails($$select public.admin_enforce('ad000000-0000-0000-0000-00000000000c', 'terminate', 'spam', 'Scam messages to many members.')$$, 'owner_only', 'moderators cannot terminate');
select t.fails($$select public.admin_enforce('ad000000-0000-0000-0000-00000000000f', 'warn', 'respect', 'Trying to warn the owner')$$, 'staff_target', 'moderators cannot act on staff');
select t.fails($$select public.admin_enforce('ad000000-0000-0000-0000-00000000000e', 'warn', 'respect', 'Trying to warn myself')$$, 'mod_self', 'nobody acts on their own account');
select t.as('ad000000-0000-0000-0000-00000000000f');
insert into ax values ('term', public.admin_enforce('ad000000-0000-0000-0000-00000000000c', 'terminate', 'spam', 'Scam messages to many members.'));
select t.fails($$select public.admin_enforce('ad000000-0000-0000-0000-00000000000c', 'terminate', 'spam', 'Terminate twice please')$$, 'admin_already', 'cannot terminate twice');
select t.ok(public.admin_user('ad000000-0000-0000-0000-00000000000c')->>'status' = 'terminated', 'directory: Cat terminated');
select t.fails($$select public.admin_set_verified('ad000000-0000-0000-0000-00000000000c', true)$$, 'reinstate the account', 'a terminated account cannot be verified');
reset role;
select t.ok(exists (select 1 from public.social_bans where user_id = 'ad000000-0000-0000-0000-00000000000c'), 'termination adds a social ban');
set role authenticated;
select t.as('ad000000-0000-0000-0000-00000000000c');
select t.fails($$insert into public.posts (body, audience) values ('Banned post', 'public')$$, 'acct_suspended', 'a terminated user cannot post');
select t.ok(public.account_status()->'decisions'->0->>'kind' = 'terminate', 'Cat sees the termination');
insert into ax values ('appeal', public.appeal_submit((select v from ax where k = 'term'), 'Those were not scams, I sell coaching.'));
select t.as('ad000000-0000-0000-0000-00000000000e');
select t.fails($$select public.mod_decide_appeal((select v from ax where k = 'appeal'), 'reversed', 'ok')$$, 'owner_only', 'only an owner reverses a termination on appeal');
select t.fails($$select public.admin_lift((select v from ax where k = 'term'), 'Moderator reinstates')$$, 'owner_only', 'only an owner reinstates');
select t.as('ad000000-0000-0000-0000-00000000000f');
select public.mod_decide_appeal((select v from ax where k = 'appeal'), 'reversed', 'Checked again: legitimate coaching offers.');
reset role;
select t.ok(not exists (select 1 from public.social_bans where user_id = 'ad000000-0000-0000-0000-00000000000c'), 'reversing the termination lifts the ban');
set role authenticated;
select t.as('ad000000-0000-0000-0000-00000000000c');
insert into public.posts (body, audience) values ('Reinstated', 'public');
select t.ok(true, 'reinstated user can post');
-- terminate + reinstate directly
select t.as('ad000000-0000-0000-0000-00000000000f');
insert into ax values ('term2', public.admin_enforce('ad000000-0000-0000-0000-00000000000c', 'terminate', 'spam', 'Scam messages again.'));
select public.admin_lift((select v from ax where k = 'term2'), 'Owner reinstates after review.');
select t.ok(public.admin_user('ad000000-0000-0000-0000-00000000000c')->>'status' = 'active', 'owner reinstate → active');

-- ===== verified checkmark
select t.as('ad000000-0000-0000-0000-00000000000e');
select t.fails($$select public.admin_set_verified('ad000000-0000-0000-0000-00000000000a', true)$$, 'owner_only', 'moderators cannot verify');
select t.as('ad000000-0000-0000-0000-00000000000f');
select public.admin_set_verified('ad000000-0000-0000-0000-00000000000a', true, 'Pro athlete');
select t.as('ad000000-0000-0000-0000-00000000000b');
select t.ok((select is_verified from public.social_profiles where id = 'ad000000-0000-0000-0000-00000000000a'), 'everyone sees Ann verified');
select t.as('ad000000-0000-0000-0000-00000000000a');
select t.fails($q$update public.social_profiles set is_verified = false where id = 'ad000000-0000-0000-0000-00000000000a'$q$, 'permission denied', 'Ann cannot remove or change her checkmark');
update public.social_profiles set public_bio = 'Runner' where id = 'ad000000-0000-0000-0000-00000000000a';
select t.ok((select is_verified and public_bio = 'Runner' from public.social_profiles where id = 'ad000000-0000-0000-0000-00000000000a'), 'Ann can edit her bio but not her checkmark');
select t.as('ad000000-0000-0000-0000-00000000000f');
select t.ok(jsonb_array_length(public.admin_users(null, 'verified')) = 1, 'directory filter: verified');
select t.ok((public.admin_dashboard()->>'verified_users')::int = 1 and (public.admin_dashboard()->>'misconduct_open')::int = 0 and (public.admin_dashboard()->>'app_issues_open')::int = 4, 'dashboard counts');
select t.ok((select count(*) from jsonb_array_elements(public.admin_users('ann')) e where e->>'email' = 'ann@x.test') = 1, 'owners see emails and can search by them');
select t.ok((select count(*) from jsonb_array_elements(public.admin_log(500)) e where e->>'action' in ('warn', 'suspend', 'lift', 'terminate', 'reinstate', 'verify', 'staff_add')) >= 8, 'moderation log has every action');
select t.ok((select count(*) from jsonb_array_elements(public.admin_log(500)) e where e->'moderator'->>'name' = 'Mo') >= 2, 'the log names who did it');

-- ===== staff changes
select public.admin_set_staff_role('ad000000-0000-0000-0000-00000000000e', 'owner');
select public.admin_set_staff_role('ad000000-0000-0000-0000-00000000000f', 'moderator');
select t.ok(not public.is_owner(), 'an owner can hand over ownership when there is another owner');
select t.as('ad000000-0000-0000-0000-00000000000e');
select public.admin_set_staff_role('ad000000-0000-0000-0000-00000000000f', 'owner');
select public.admin_remove_staff('ad000000-0000-0000-0000-00000000000e');
select t.ok(not public.is_staff(), 'a removed staff member loses access immediately');
select t.fails($$select public.admin_dashboard()$$, 'not_staff', 'removed staff → not_staff');
reset role;
select t.ok((select count(*) from public.staff_members) = 1, 'one owner left');
\echo 'admin console: all checks passed'
