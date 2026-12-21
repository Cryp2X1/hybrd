-- Voice messages in HYBRD Messages (DMs + group chats).
-- Idempotent: safe to re-run.
--
-- What this changes:
-- 1. Allows kind = 'audio' on public.messages (messages_kind_chk).
-- 2. Adds audio MIME types to the private message-media Storage bucket (keeping public = false, 50 MB bucket limit,
--    and existing participant-only Storage RLS policies: message_media_insert_member, message_media_select, message_media_delete_own).
-- 3. Updates public.messages_before_insert() to validate audio media paths (<conversation_id>/<sender_id>/%),
--    enforce the 5 MB voice size cap and 120 s duration cap (125 s tolerance for container overhead), and allow empty body.
-- 4. Updates public.messages_before_update() so audio messages cannot be text-edited (unsend still clears media).
-- Note: botguard_messages_scan already fires ONLY WHEN (new.kind = 'text'), so audio messages skip text scam scanning cleanly.
-- Note: dm_can_read_object(p_name) already checks x.media->>'path' = p_name and public.dm_can_read(c, x.created_at),
--       so voice files inherit exact participant-only, clearedAt-aware, unsend-aware access control.

alter table public.messages drop constraint if exists messages_kind_chk;
alter table public.messages add constraint messages_kind_chk
  check (kind in ('text', 'image', 'video', 'audio', 'workout', 'system'));

update storage.buckets
   set allowed_mime_types = array[
     'image/jpeg', 'image/png', 'image/webp',
     'video/mp4', 'video/quicktime', 'video/webm',
     'audio/mp4', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/aac', 'audio/wav'
   ]
 where id = 'message-media';

create or replace function public.messages_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text; other uuid; ostate text; n bigint; asize bigint; adur numeric;
begin
  new.sender_id := auth.uid(); new.created_at := now(); new.edited_at := null; new.deleted_at := null; new.removed_at := null;
  if new.kind = 'system' then
    if coalesce(current_setting('hybrd.dm_system', true), '') <> '1' then raise exception 'dm_system: not allowed' using errcode = 'P0001'; end if;
    return new;
  end if;
  if new.sender_id is null or public.dm_member_state(new.conversation_id, new.sender_id) is distinct from 'active' then
    raise exception 'dm_not_member: you are not in this chat' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.social_bans b where b.user_id = new.sender_id) then raise exception 'banned' using errcode = 'P0001'; end if;
  if public.acct_suspended(new.sender_id) then raise exception 'acct_suspended: your account is suspended' using errcode = 'P0001'; end if;
  if public.acct_paused(new.sender_id) then raise exception 'acct_paused: resume your account to send messages' using errcode = 'P0001'; end if;
  if public.acct_msg_restricted(new.sender_id) then raise exception 'acct_msg_restricted: sending messages is restricted on your account for now' using errcode = 'P0001'; end if;
  select c.kind into k from public.conversations c where c.id = new.conversation_id;
  if k = 'direct' then
    select m.user_id, m.state into other, ostate from public.conversation_members m where m.conversation_id = new.conversation_id and m.user_id <> new.sender_id limit 1;
    if other is not null and public.acct_hidden(other) then raise exception 'dm_unavailable: you can''t message this account right now' using errcode = 'P0001'; end if;
    if other is not null and public.social_is_blocked(new.sender_id, other) then raise exception 'dm_blocked: you can''t message this account' using errcode = 'P0001'; end if;
    if other is not null and public.dm_minor_block(new.sender_id, other) then raise exception 'dm_minor: under-18s and adults can only chat while they are friends' using errcode = 'P0001'; end if;
    if ostate in ('request', 'declined') then
      select count(*) into n from public.messages x where x.conversation_id = new.conversation_id and x.sender_id = new.sender_id and x.kind <> 'system';
      if n >= 3 then raise exception 'dm_request_limit: wait for them to accept your request' using errcode = 'P0001'; end if;
    end if;
  end if;
  perform public.social_rate_check((select count(*) from public.messages x where x.sender_id = new.sender_id and x.created_at > now() - interval '1 minute'), 30, 'messages a minute');
  perform public.social_rate_check((select count(*) from public.messages x where x.sender_id = new.sender_id and x.created_at > now() - interval '1 hour'), 400, 'messages an hour');
  if new.kind = 'text' and btrim(new.body) = '' then raise exception 'dm_empty: write something first' using errcode = 'P0001'; end if;
  if new.kind = 'workout' and new.workout is null then raise exception 'dm_invalid: workout missing' using errcode = 'P0001'; end if;
  if new.kind in ('image', 'video', 'audio') then
    if new.media is null or coalesce(new.media->>'path', '') not like new.conversation_id::text || '/' || new.sender_id::text || '/%'
       or (new.media ? 'poster_path' and coalesce(new.media->>'poster_path', '') not like new.conversation_id::text || '/' || new.sender_id::text || '/%') then
      raise exception 'dm_media_path: media must be uploaded to this chat''s folder' using errcode = 'P0001';
    end if;
    if new.kind = 'audio' then
      begin
        asize := nullif(new.media->>'size', '')::bigint;
        adur := nullif(new.media->>'duration', '')::numeric;
      exception when others then
        raise exception 'dm_audio_meta: invalid voice message metadata' using errcode = 'P0001';
      end;
      if asize is not null and (asize <= 0 or asize > 5242880) then
        raise exception 'dm_audio_size: voice messages can be up to 5 MB' using errcode = 'P0001';
      end if;
      if adur is not null and (adur <= 0 or adur > 125) then
        raise exception 'dm_audio_duration: voice messages can be up to 2 minutes' using errcode = 'P0001';
      end if;
    end if;
  else
    new.media := null;
  end if;
  if new.reply_to is not null and not exists (select 1 from public.messages x where x.id = new.reply_to and x.conversation_id = new.conversation_id) then new.reply_to := null; end if;
  if not coalesce(new.forwarded, false) then
    new.forward_of := null;
  elsif new.kind in ('image', 'video', 'workout') then
    perform public.dm_assert_can_forward(new.forward_of);
  end if;
  new.meta := null;
  return new;
end $$;

create or replace function public.messages_before_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;   -- service role / maintenance
  if old.deleted_at is not null then raise exception 'dm_deleted: this message was unsent' using errcode = 'P0001'; end if;
  new.conversation_id := old.conversation_id; new.sender_id := old.sender_id; new.kind := old.kind; new.created_at := old.created_at;
  new.reply_to := old.reply_to; new.forwarded := old.forwarded; new.forward_of := old.forward_of; new.meta := old.meta;
  if coalesce(current_setting('hybrd.mod', true), '') <> '1' then new.removed_at := old.removed_at; end if;
  if new.deleted_at is not null then
    if now() - old.created_at > interval '24 hours' then raise exception 'dm_unsend_window: messages can be unsent for 24 hours. Use Delete for me instead.' using errcode = 'P0001'; end if;
    new.deleted_at := now(); new.body := ''; new.media := null; new.workout := null; new.edited_at := old.edited_at;
    return new;
  end if;
  new.media := old.media; new.workout := old.workout;
  if new.body is distinct from old.body then
    if old.kind in ('system', 'workout', 'audio') then raise exception 'dm_not_editable: this message can''t be edited' using errcode = 'P0001'; end if;
    if now() - old.created_at > interval '15 minutes' then raise exception 'dm_edit_window: messages can only be edited for 15 minutes' using errcode = 'P0001'; end if;
    if old.kind = 'text' and btrim(new.body) = '' then raise exception 'dm_empty: write something first' using errcode = 'P0001'; end if;
    new.edited_at := now();
  else
    new.edited_at := old.edited_at;
  end if;
  return new;
end $$;
