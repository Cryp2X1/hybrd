-- LOCAL TESTING ONLY. Help chat profile pictures (migration 20261217010000_help_chat_avatars.sql, also appended to schema.sql).
-- Runs after test-help.sql. U = Una, S = Sam (owner), D = Dee (moderator). Sam has no Friends & Stories profile.
\set ON_ERROR_STOP 1
set client_min_messages = notice;
reset role;
insert into auth.users (id, email, last_sign_in_at) values ('ae100000-0000-0000-0000-00000000000c', 'cyd@help.test', now()) on conflict do nothing;
-- Una gets a Friends & Stories profile photo copy; make her profile friends-only so ordinary non-friends can't see it.
update public.social_profiles set avatar_path = 'ae100000-0000-0000-0000-00000000000a/avatar.webp', privacy = 'friends' where id = 'ae100000-0000-0000-0000-00000000000a';
insert into storage.objects (bucket_id, name) values ('social-media', 'ae100000-0000-0000-0000-00000000000a/avatar.webp'),
  ('social-media', 'ae100000-0000-0000-0000-00000000000a/posts/22222222-0000-0000-0000-000000000002/0.webp') on conflict do nothing;
set role authenticated;

select t.as('ae100000-0000-0000-0000-00000000000f');
select t.ok((public.admin_help_ticket((select id from public.help_tickets where user_id = 'ae100000-0000-0000-0000-00000000000a' order by created_at limit 1))->'user'->>'avatar_path') = 'ae100000-0000-0000-0000-00000000000a/avatar.webp', 'owner sees the member avatar path on a help ticket');
select t.as('ae100000-0000-0000-0000-00000000000e');
select t.ok((public.admin_help_ticket((select id from public.help_tickets where user_id = 'ae100000-0000-0000-0000-00000000000a' order by created_at limit 1))->'user'->>'avatar_path') = 'ae100000-0000-0000-0000-00000000000a/avatar.webp', 'moderator sees the member avatar path on a help ticket');
select t.ok((select count(*) from storage.objects where name = 'ae100000-0000-0000-0000-00000000000a/avatar.webp') = 1, 'staff without a Friends & Stories profile can read the member avatar file');
select t.ok((select count(*) from storage.objects where name like '%/posts/22222222%') = 0, 'staff avatar access does not extend to post photos');
select t.ok(not (public.admin_help_ticket((select id from public.help_tickets where user_id = 'ae100000-0000-0000-0000-00000000000a' order by created_at limit 1))::text ~ 'avatar_path.*demo-mod'), 'staff authors carry no avatar path (members see the HYBRD mark)');

-- members cannot use the staff ticket function, and a non-staff stranger still cannot read a friends-only avatar
select t.as('ae100000-0000-0000-0000-00000000000a');
select t.fails($$select public.admin_help_ticket(gen_random_uuid())$$, 'not_staff', 'members still cannot open the staff ticket view');
select t.ok(public.help_ticket_thread((select id from public.help_tickets where user_id = 'ae100000-0000-0000-0000-00000000000a' order by created_at limit 1))::text !~ 'avatar', 'member thread unchanged (no avatar paths, no staff details)');
select t.as('ae100000-0000-0000-0000-00000000000c');
select t.ok((select count(*) from storage.objects where name = 'ae100000-0000-0000-0000-00000000000a/avatar.webp') = 0, 'non-staff stranger cannot read the avatar file');
select t.ok(not public.help_staff_can_view_avatar('ae100000-0000-0000-0000-00000000000a/avatar.webp'), 'the staff avatar check is false for non-staff');

-- a member with no profile photo → null avatar path (app shows initials)
reset role;
update public.social_profiles set avatar_path = null where id = 'ae100000-0000-0000-0000-00000000000a';
set role authenticated;
select t.as('ae100000-0000-0000-0000-00000000000f');
select t.ok((public.admin_help_ticket((select id from public.help_tickets where user_id = 'ae100000-0000-0000-0000-00000000000a' order by created_at limit 1))->'user'->'avatar_path') = 'null'::jsonb, 'no profile photo → avatar_path null');
select t.ok((public.admin_help_ticket((select id from public.help_tickets where user_id = 'ae100000-0000-0000-0000-00000000000a' order by created_at limit 1))->'user'->>'name') is not null, 'existing ticket fields unchanged');
do $$ begin raise notice 'help chat avatars: all checks passed'; end $$;
