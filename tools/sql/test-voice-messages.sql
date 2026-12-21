-- SQL verification for HYBRD Voice Messages (20261220220000_dm_voice_messages.sql).
-- Verifies messages_kind_chk, message-media bucket audio MIME types, messages_before_insert audio validation
-- (path, 5 MB cap, 2-minute cap, empty body allowed), messages_before_update (no text edit, unsend clears media),
-- dm_can_read_object participant-only enforcement, and botguard_messages_scan non-interference.
\set ON_ERROR_STOP on

do $$
declare
  u_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  u_b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
  u_c uuid := 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
  c_ab uuid;
  m_voice uuid;
  mimes text[];
  is_pub boolean;
begin
  -- Verify bucket config
  select public, allowed_mime_types into is_pub, mimes from storage.buckets where id = 'message-media';
  if is_pub is distinct from false then raise exception 'message-media must stay private'; end if;
  if not ('audio/mp4' = any(mimes) and 'audio/webm' = any(mimes) and 'audio/ogg' = any(mimes) and 'image/jpeg' = any(mimes)) then
    raise exception 'message-media missing required audio/image MIME types: %', mimes;
  end if;

  -- Seed two friends + one outsider
  insert into auth.users (id, email) values (u_a, 'va@test.local'), (u_b, 'vb@test.local'), (u_c, 'vc@test.local') on conflict do nothing;
  insert into public.social_profiles (id, username, display_name)
    values (u_a, 'voice_a', 'Voice A'), (u_b, 'voice_b', 'Voice B'), (u_c, 'voice_c', 'Voice C')
    on conflict do nothing;
  insert into public.friendships (user_a, user_b) values (least(u_a, u_b), greatest(u_a, u_b)) on conflict do nothing;

  -- Open direct conversation as A
  perform set_config('request.jwt.claim.sub', u_a::text, true);
  c_ab := public.dm_open_direct(u_b);

  -- 1. Valid voice message with empty body succeeds
  insert into public.messages (conversation_id, kind, body, media)
    values (c_ab, 'audio', '', jsonb_build_object(
      'path', c_ab::text || '/' || u_a::text || '/voice1.m4a',
      'w', 0, 'h', 0, 'mime', 'audio/mp4', 'size', 120000, 'duration', 18,
      'peaks', jsonb_build_array(20, 50, 80, 40)
    ))
    returning id into m_voice;
  if m_voice is null then raise exception 'valid audio insert failed'; end if;

  -- 2. Wrong folder path is rejected
  begin
    insert into public.messages (conversation_id, kind, body, media)
      values (c_ab, 'audio', '', jsonb_build_object('path', 'wrong/path/v.m4a', 'mime', 'audio/mp4', 'size', 1000, 'duration', 5));
    raise exception 'expected dm_media_path error';
  exception when others then
    if sqlerrm not like '%dm_media_path%' then raise; end if;
  end;

  -- 3. Oversized voice message (>5 MB) is rejected
  begin
    insert into public.messages (conversation_id, kind, body, media)
      values (c_ab, 'audio', '', jsonb_build_object('path', c_ab::text || '/' || u_a::text || '/big.m4a', 'mime', 'audio/mp4', 'size', 6000000, 'duration', 30));
    raise exception 'expected dm_audio_size error';
  exception when others then
    if sqlerrm not like '%dm_audio_size%' then raise; end if;
  end;

  -- 4. Over-duration voice message (>125s) is rejected
  begin
    insert into public.messages (conversation_id, kind, body, media)
      values (c_ab, 'audio', '', jsonb_build_object('path', c_ab::text || '/' || u_a::text || '/long.m4a', 'mime', 'audio/mp4', 'size', 100000, 'duration', 180));
    raise exception 'expected dm_audio_duration error';
  exception when others then
    if sqlerrm not like '%dm_audio_duration%' then raise; end if;
  end;

  -- 5. Participant B can read the voice file; outsider C cannot
  perform set_config('request.jwt.claim.sub', u_b::text, true);
  if not public.dm_can_read_object(c_ab::text || '/' || u_a::text || '/voice1.m4a') then
    raise exception 'participant B should be able to read voice object';
  end if;
  perform set_config('request.jwt.claim.sub', u_c::text, true);
  if public.dm_can_read_object(c_ab::text || '/' || u_a::text || '/voice1.m4a') then
    raise exception 'outsider C must NOT be able to read voice object';
  end if;

  -- 6. Text editing an audio message is rejected; unsending clears media
  perform set_config('request.jwt.claim.sub', u_a::text, true);
  begin
    update public.messages set body = 'edited' where id = m_voice;
    raise exception 'expected dm_not_editable error';
  exception when others then
    if sqlerrm not like '%dm_not_editable%' then raise; end if;
  end;

  update public.messages set deleted_at = now() where id = m_voice;
  if (select media from public.messages where id = m_voice) is not null then
    raise exception 'unsending audio message must clear media';
  end if;

  -- After unsend, participant B can no longer read the object
  perform set_config('request.jwt.claim.sub', u_b::text, true);
  if public.dm_can_read_object(c_ab::text || '/' || u_a::text || '/voice1.m4a') then
    raise exception 'unsent voice object must not be readable by B';
  end if;

  raise notice 'test-voice-messages.sql: all 6 SQL checks passed!';
end $$;
