-- SQL RLS & safety tests for Social Go Live (public.live_streams + live_topic_ok + live_end + reports)
do $$
declare
  u_host    uuid := '11111111-1111-1111-1111-111111110001';
  u_friend  uuid := '11111111-1111-1111-1111-111111110002';
  u_other   uuid := '11111111-1111-1111-1111-111111110003';
  u_blocked uuid := '11111111-1111-1111-1111-111111110004';
  sid       uuid;
  cnt       integer;
begin
  -- Ensure users exist in auth.users & social_profiles
  insert into auth.users (id, email) values
    (u_host, 'live_host@test.local'),
    (u_friend, 'live_friend@test.local'),
    (u_other, 'live_other@test.local'),
    (u_blocked, 'live_blocked@test.local')
  on conflict (id) do nothing;

  insert into public.social_profiles (id, username, display_name, privacy, birth_date, is_minor) values
    (u_host, 'livehost', 'Live Host', 'public', '1994-05-10', false),
    (u_friend, 'livefriend', 'Live Friend', 'public', '1995-05-10', false),
    (u_other, 'liveother', 'Live Other', 'public', '1996-05-10', false),
    (u_blocked, 'liveblocked', 'Live Blocked', 'public', '1997-05-10', false)
  on conflict (id) do nothing;

  insert into public.friendships (user_a, user_b) values
    (least(u_host, u_friend), greatest(u_host, u_friend))
  on conflict do nothing;

  insert into public.blocks (blocker_id, blocked_id) values (u_host, u_blocked)
  on conflict do nothing;

  -- 1. Host creates a friends-only live stream
  perform set_config('request.jwt.claim.sub', u_host::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;
  insert into public.live_streams (title, visibility, max_viewers)
    values ('Morning HYROX sleds', 'friends', 8)
    returning id into sid;
  assert sid is not null, 'host should create live stream';

  -- 2. Friend can see active stream and passes live_topic_ok
  perform set_config('request.jwt.claim.sub', u_friend::text, true);
  select count(*) into cnt from public.live_streams where id = sid;
  assert cnt = 1, 'friend should see friends-only live stream';
  assert public.live_topic_ok('live:' || sid::text) = true, 'friend should pass live_topic_ok';

  -- 3. Non-friend cannot see friends-only stream
  perform set_config('request.jwt.claim.sub', u_other::text, true);
  select count(*) into cnt from public.live_streams where id = sid;
  assert cnt = 0, 'stranger must not see friends-only live stream';
  assert public.live_topic_ok('live:' || sid::text) = false, 'stranger must fail live_topic_ok';

  -- 4. Blocked user cannot see even public stream
  reset role;
  update public.live_streams set visibility = 'public' where id = sid;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', u_blocked::text, true);
  select count(*) into cnt from public.live_streams where id = sid;
  assert cnt = 0, 'blocked user must not see public live stream';
  assert public.live_topic_ok('live:' || sid::text) = false, 'blocked user must fail live_topic_ok';

  -- 5. Non-friend CAN see public stream
  perform set_config('request.jwt.claim.sub', u_other::text, true);
  select count(*) into cnt from public.live_streams where id = sid;
  assert cnt = 1, 'non-friend should see public live stream';

  -- 6. Friend can report a live_stream
  perform set_config('request.jwt.claim.sub', u_friend::text, true);
  insert into public.reports (target_type, target_id, reason, details)
    values ('live_stream', sid, 'spam', 'test live report');

  -- 7. Stale stream (>90s without heartbeat) is hidden from viewers
  reset role;
  update public.live_streams set last_heartbeat_at = now() - interval '120 seconds' where id = sid;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', u_friend::text, true);
  select count(*) into cnt from public.live_streams where id = sid;
  assert cnt = 0, 'stale stream must not be visible to viewers';
  assert public.live_topic_ok('live:' || sid::text) = false, 'stale stream must fail live_topic_ok';

  -- 8. Host heartbeat refreshes stream; host can end it
  perform set_config('request.jwt.claim.sub', u_host::text, true);
  perform public.live_heartbeat(sid, 4);
  perform set_config('request.jwt.claim.sub', u_friend::text, true);
  select count(*) into cnt from public.live_streams where id = sid;
  assert cnt = 1, 'freshly heartbeated stream should be visible again';

  perform set_config('request.jwt.claim.sub', u_host::text, true);
  perform public.live_end(sid);
  perform set_config('request.jwt.claim.sub', u_friend::text, true);
  select count(*) into cnt from public.live_streams where id = sid;
  assert cnt = 0, 'ended stream must not be visible to viewers';

  reset role;
  raise notice 'OK: social live streams RLS, heartbeat, staleness, topic auth, and reporting passed';
end $$;
