-- Messages: owner-approved downloads and forwards, download/forward notices and best-effort screenshot notices (Build 2026.12.04-dl).
--
-- * dm_download_requests: one row per (message, requester, purpose). purpose is download | forward. The owner (the
--   message's sender) allows or denies it, or their "Download requests" setting decides automatically (ask | always | never).
-- * All writes go through the dm_download_* RPCs below (SECURITY DEFINER, auth.uid() checked, same pattern as the other
--   dm_* RPCs). Clients may only SELECT their own rows (as requester or owner) in chats they are still in.
-- * Forwarding someone else's photo, video or workout is enforced on INSERT (messages.forward_of + dm_assert_can_forward):
--   Always allow goes through with no request card; Ask requires an allowed forward request; Never is refused. Your own
--   media and plain text do not need approval. After a successful forward, dm_record_forward writes "X forwarded your photo"
--   in the original chat (throttled to one line per 10 minutes).
-- * Chat lines are system messages written by dm_system_message():
--     {type:'dl_request', actor, targets:[owner], request, message, item, purpose}
--     {type:'downloaded', actor, targets:[owner], request, message, item}
--     {type:'forwarded', actor, targets:[owner], request, message, item, purpose:'forward'}
--     {type:'screenshot', actor}
--   dl_request / downloaded / forwarded count as unread for the owner, screenshot for everyone but the actor.
--   These lines can't be edited or unsent.
-- * Honest limit: viewing a photo/video in a chat still loads the file (message-media storage policy is unchanged), so this
--   controls the app's Download and Forward buttons; it can't stop someone saving what is on their screen.
-- Grants: authenticated only. anon gets nothing.

-- ---------- settings ----------
alter table public.dm_settings add column if not exists download_policy text not null default 'ask';   -- ask | always | never
alter table public.dm_settings drop constraint if exists dm_settings_download_chk;
alter table public.dm_settings add constraint dm_settings_download_chk check (download_policy in ('ask', 'always', 'never'));
-- the app saves settings with a PostgREST upsert, so every column in its SET list needs UPDATE (see the reactions fix)
grant update (who_can_message, read_receipts, show_activity, download_policy) on public.dm_settings to authenticated;

create or replace function public.dm_download_policy(u uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.download_policy from public.dm_settings s where s.user_id = u), 'ask')
$$;

-- ---------- messages.forward_of (which original message a forward was copied from) ----------
alter table public.messages add column if not exists forward_of uuid references public.messages (id) on delete set null;

-- ---------- table ----------
create table if not exists public.dm_download_requests (
  id               uuid primary key default gen_random_uuid(),
  message_id       uuid not null references public.messages (id) on delete cascade,
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  requester_id     uuid not null references public.social_profiles (id) on delete cascade,
  owner_id         uuid not null references public.social_profiles (id) on delete cascade,
  item_kind        text not null,                          -- image | video | workout
  purpose          text not null default 'download',       -- download | forward
  status           text not null default 'pending',        -- pending | allowed | denied
  auto             boolean not null default false,         -- decided by the owner's Always / Never setting
  created_at       timestamptz not null default now(),
  decided_at       timestamptz,
  downloaded_at    timestamptz,                            -- last time the requester saved it
  download_count   integer not null default 0,
  forwarded_at     timestamptz,                            -- last time the requester forwarded it
  forward_count    integer not null default 0,
  unique (message_id, requester_id, purpose)
);
alter table public.dm_download_requests add column if not exists purpose text not null default 'download';
alter table public.dm_download_requests add column if not exists forwarded_at timestamptz;
alter table public.dm_download_requests add column if not exists forward_count integer not null default 0;
alter table public.dm_download_requests drop constraint if exists dm_download_requests_kind_chk;
alter table public.dm_download_requests add constraint dm_download_requests_kind_chk check (item_kind in ('image', 'video', 'workout'));
alter table public.dm_download_requests drop constraint if exists dm_download_requests_status_chk;
alter table public.dm_download_requests add constraint dm_download_requests_status_chk check (status in ('pending', 'allowed', 'denied'));
alter table public.dm_download_requests drop constraint if exists dm_download_requests_purpose_chk;
alter table public.dm_download_requests add constraint dm_download_requests_purpose_chk check (purpose in ('download', 'forward'));
alter table public.dm_download_requests drop constraint if exists dm_download_requests_not_self;
alter table public.dm_download_requests add constraint dm_download_requests_not_self check (requester_id <> owner_id);
alter table public.dm_download_requests drop constraint if exists dm_download_requests_message_id_requester_id_key;
alter table public.dm_download_requests drop constraint if exists dm_download_requests_unique;
alter table public.dm_download_requests add constraint dm_download_requests_unique unique (message_id, requester_id, purpose);
create index if not exists dm_download_requests_conv_idx on public.dm_download_requests (conversation_id, created_at desc);
create index if not exists dm_download_requests_requester_idx on public.dm_download_requests (requester_id, created_at desc);
create index if not exists dm_download_requests_owner_idx on public.dm_download_requests (owner_id, status);

alter table public.dm_download_requests enable row level security;
drop policy if exists "dm_download_requests_select_party" on public.dm_download_requests;
create policy "dm_download_requests_select_party" on public.dm_download_requests for select to authenticated
  using ((requester_id = (select auth.uid()) or owner_id = (select auth.uid())) and public.dm_is_participant(conversation_id));

revoke all on public.dm_download_requests from anon;
revoke all on public.dm_download_requests from authenticated;
grant select on public.dm_download_requests to authenticated;

-- ---------- RPCs ----------
-- Ask to download or forward someone else's photo, video or workout. Returns {id, status, purpose}.
drop function if exists public.dm_download_request(uuid);
create or replace function public.dm_download_request(p_message uuid, p_purpose text default 'download') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); m record; r public.dm_download_requests; pol text; st text; purp text;
begin
  if me is null then raise exception 'dm_not_member: sign in first' using errcode = 'P0001'; end if;
  purp := case when p_purpose = 'forward' then 'forward' else 'download' end;
  select x.id, x.conversation_id, x.sender_id, x.kind, x.deleted_at, x.removed_at, x.created_at into m from public.messages x where x.id = p_message;
  if not found or not public.dm_can_read(m.conversation_id, m.created_at) then raise exception 'dm_not_found: this message isn''t available' using errcode = 'P0001'; end if;
  if not public.dm_is_active(m.conversation_id) then raise exception 'dm_not_member: you are not in this chat' using errcode = 'P0001'; end if;
  if m.deleted_at is not null or m.removed_at is not null or m.sender_id is null or m.kind not in ('image', 'video', 'workout') then
    raise exception 'dm_dl_unavailable: this can''t be %ed', purp using errcode = 'P0001';
  end if;
  if m.sender_id = me then raise exception 'dm_dl_own: this is yours, % it directly', purp using errcode = 'P0001'; end if;
  if public.social_is_blocked(me, m.sender_id) then raise exception 'dm_unavailable: you can''t % this', purp using errcode = 'P0001'; end if;

  select * into r from public.dm_download_requests d where d.message_id = p_message and d.requester_id = me and d.purpose = purp for update;
  if found then
    if r.status in ('pending', 'allowed') then return jsonb_build_object('id', r.id, 'status', r.status, 'purpose', r.purpose); end if;
    -- denied: you can ask again after 24 hours
    if r.decided_at > now() - interval '24 hours' then return jsonb_build_object('id', r.id, 'status', r.status, 'purpose', r.purpose); end if;
  end if;
  perform public.social_rate_check((select count(*) from public.dm_download_requests d where d.requester_id = me and d.created_at > now() - interval '1 hour'), 30, 'download or forward requests an hour');

  pol := public.dm_download_policy(m.sender_id);
  st := case pol when 'always' then 'allowed' when 'never' then 'denied' else 'pending' end;
  if r.id is null then
    insert into public.dm_download_requests (message_id, conversation_id, requester_id, owner_id, item_kind, purpose, status, auto, decided_at)
    values (p_message, m.conversation_id, me, m.sender_id, m.kind, purp, st, pol <> 'ask', case when pol <> 'ask' then now() end)
    returning * into r;
  else
    update public.dm_download_requests d set status = st, auto = pol <> 'ask', decided_at = case when pol <> 'ask' then now() end, created_at = now()
     where d.id = r.id returning * into r;
  end if;
  if st = 'pending' then
    perform public.dm_system_message(m.conversation_id, jsonb_build_object('type', 'dl_request', 'actor', me, 'targets', jsonb_build_array(m.sender_id),
      'request', r.id, 'message', p_message, 'item', m.kind, 'purpose', purp));
  end if;
  return jsonb_build_object('id', r.id, 'status', r.status, 'purpose', r.purpose);
end $$;

-- The owner allows or denies (and can change their mind later). Returns the new status.
create or replace function public.dm_download_decide(p_request uuid, p_allow boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r public.dm_download_requests;
begin
  select * into r from public.dm_download_requests d where d.id = p_request for update;
  if not found or me is null or r.owner_id <> me then raise exception 'dm_dl_not_found: request not found' using errcode = 'P0001'; end if;
  if not public.dm_is_participant(r.conversation_id) then raise exception 'dm_not_member: you are not in this chat' using errcode = 'P0001'; end if;
  update public.dm_download_requests d set status = case when p_allow then 'allowed' else 'denied' end, auto = false, decided_at = now()
   where d.id = p_request returning * into r;
  return r.status;
end $$;

-- The requester's approved file: {kind, media, workout}. The app then signs a download URL for media.path.
create or replace function public.dm_download_grant(p_request uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); r public.dm_download_requests; m record;
begin
  select * into r from public.dm_download_requests d where d.id = p_request;
  if not found or me is null or r.requester_id <> me then raise exception 'dm_dl_not_found: request not found' using errcode = 'P0001'; end if;
  if r.purpose <> 'download' then raise exception 'dm_dl_not_allowed: this request is not a download' using errcode = 'P0001'; end if;
  if r.status <> 'allowed' then raise exception 'dm_dl_not_allowed: the owner hasn''t allowed this download' using errcode = 'P0001'; end if;
  select x.kind, x.media, x.workout, x.deleted_at, x.removed_at, x.created_at, x.conversation_id into m from public.messages x where x.id = r.message_id;
  if not found or m.deleted_at is not null or m.removed_at is not null or not public.dm_can_read(m.conversation_id, m.created_at) or public.social_is_blocked(me, r.owner_id) then
    raise exception 'dm_dl_unavailable: this can''t be downloaded any more' using errcode = 'P0001';
  end if;
  return jsonb_build_object('kind', m.kind, 'media', m.media, 'workout', m.workout);
end $$;

-- The requester saved the file: record it and tell the owner in the chat (at most one line per item every 10 minutes).
create or replace function public.dm_download_done(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r public.dm_download_requests; prev timestamptz;
begin
  select * into r from public.dm_download_requests d where d.id = p_request for update;
  if not found or me is null or r.requester_id <> me then raise exception 'dm_dl_not_found: request not found' using errcode = 'P0001'; end if;
  if r.purpose <> 'download' or r.status <> 'allowed' then raise exception 'dm_dl_not_allowed: the owner hasn''t allowed this download' using errcode = 'P0001'; end if;
  if not public.dm_is_participant(r.conversation_id) then raise exception 'dm_not_member: you are not in this chat' using errcode = 'P0001'; end if;
  prev := r.downloaded_at;
  update public.dm_download_requests d set downloaded_at = now(), download_count = d.download_count + 1 where d.id = p_request;
  if prev is null or prev < now() - interval '10 minutes' then
    perform public.dm_system_message(r.conversation_id, jsonb_build_object('type', 'downloaded', 'actor', me, 'targets', jsonb_build_array(r.owner_id),
      'request', r.id, 'message', r.message_id, 'item', r.item_kind, 'purpose', 'download'));
  end if;
end $$;

-- May the signed-in user forward this photo, video or workout? Own items always; others need an allowed request or Always.
create or replace function public.dm_assert_can_forward(p_message uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); m record; r public.dm_download_requests; pol text;
begin
  if p_message is null then raise exception 'dm_fwd_origin: say which message you''re forwarding' using errcode = 'P0001'; end if;
  if me is null then raise exception 'dm_not_member: sign in first' using errcode = 'P0001'; end if;
  select x.id, x.conversation_id, x.sender_id, x.kind, x.deleted_at, x.removed_at, x.created_at into m from public.messages x where x.id = p_message;
  if not found or not public.dm_can_read(m.conversation_id, m.created_at) then raise exception 'dm_not_found: this message isn''t available' using errcode = 'P0001'; end if;
  if m.deleted_at is not null or m.removed_at is not null or m.kind not in ('image', 'video', 'workout') then
    raise exception 'dm_dl_unavailable: this can''t be forwarded' using errcode = 'P0001';
  end if;
  if m.sender_id = me then return; end if;
  if public.social_is_blocked(me, m.sender_id) then raise exception 'dm_unavailable: you can''t forward this' using errcode = 'P0001'; end if;
  select * into r from public.dm_download_requests d where d.message_id = p_message and d.requester_id = me and d.purpose = 'forward';
  if found and r.status = 'allowed' then return; end if;
  pol := public.dm_download_policy(m.sender_id);
  if pol = 'always' then return; end if;
  if pol = 'never' or (found and r.status = 'denied') then raise exception 'dm_fwd_denied: the owner doesn''t allow forwards of this' using errcode = 'P0001'; end if;
  raise exception 'dm_fwd_not_allowed: the owner hasn''t allowed this forward' using errcode = 'P0001';
end $$;

-- After a forward lands: record it and tell the owner in the original chat (at most one line per item every 10 minutes).
create or replace function public.dm_record_forward(p_origin uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); src record; r public.dm_download_requests; prev timestamptz;
begin
  if me is null or p_origin is null then return; end if;
  select x.id, x.conversation_id, x.sender_id, x.kind into src from public.messages x where x.id = p_origin;
  if not found or src.sender_id is null or src.sender_id = me or src.kind not in ('image', 'video', 'workout') then return; end if;
  select * into r from public.dm_download_requests d where d.message_id = p_origin and d.requester_id = me and d.purpose = 'forward' for update;
  if not found then
    insert into public.dm_download_requests (message_id, conversation_id, requester_id, owner_id, item_kind, purpose, status, auto, decided_at, forwarded_at, forward_count)
    values (p_origin, src.conversation_id, me, src.sender_id, src.kind, 'forward', 'allowed', true, now(), now(), 1)
    returning * into r;
    prev := null;
  else
    prev := r.forwarded_at;
    update public.dm_download_requests d set forwarded_at = now(), forward_count = d.forward_count + 1 where d.id = r.id returning * into r;
  end if;
  if prev is null or prev < now() - interval '10 minutes' then
    perform public.dm_system_message(src.conversation_id, jsonb_build_object('type', 'forwarded', 'actor', me, 'targets', jsonb_build_array(src.sender_id),
      'request', r.id, 'message', p_origin, 'item', src.kind, 'purpose', 'forward'));
  end if;
end $$;

-- Best effort: the app calls this when it sees a desktop screenshot shortcut. Phones can't report screenshots to a web app.
-- Returns false when throttled (one line per person per chat every 30 seconds, 20 an hour).
create or replace function public.dm_screenshot_notice(p_conv uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or not public.dm_is_active(p_conv) then raise exception 'dm_not_member: you are not in this chat' using errcode = 'P0001'; end if;
  if exists (select 1 from public.messages x where x.sender_id = me and x.conversation_id = p_conv and x.kind = 'system' and x.meta->>'type' = 'screenshot' and x.created_at > now() - interval '30 seconds') then return false; end if;
  if (select count(*) from public.messages x where x.sender_id = me and x.kind = 'system' and x.meta->>'type' = 'screenshot' and x.created_at > now() - interval '1 hour') >= 20 then return false; end if;
  perform public.dm_system_message(p_conv, jsonb_build_object('type', 'screenshot', 'actor', me));
  return true;
end $$;

-- Forward of someone else's photo, video or workout must name the original and pass dm_assert_can_forward.
create or replace function public.messages_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text; other uuid; ostate text; n bigint;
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
  if new.kind in ('image', 'video') then
    if new.media is null or coalesce(new.media->>'path', '') not like new.conversation_id::text || '/' || new.sender_id::text || '/%'
       or (new.media ? 'poster_path' and coalesce(new.media->>'poster_path', '') not like new.conversation_id::text || '/' || new.sender_id::text || '/%') then
      raise exception 'dm_media_path: media must be uploaded to this chat''s folder' using errcode = 'P0001';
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
drop trigger if exists messages_before_insert on public.messages;
create trigger messages_before_insert before insert on public.messages for each row execute function public.messages_before_insert();

create or replace function public.messages_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.conversations set last_message_at = new.created_at where id = new.conversation_id and (last_message_at is null or last_message_at < new.created_at);
  update public.conversation_members set last_read_at = new.created_at, last_delivered_at = new.created_at, archived = false
   where conversation_id = new.conversation_id and user_id = new.sender_id;
  if new.forwarded and new.forward_of is not null and new.kind in ('image', 'video', 'workout') then
    perform public.dm_record_forward(new.forward_of);
  end if;
  return new;
end $$;
drop trigger if exists messages_after_insert on public.messages;
create trigger messages_after_insert after insert on public.messages for each row execute function public.messages_after_insert();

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
    if old.kind in ('system', 'workout') then raise exception 'dm_not_editable: this message can''t be edited' using errcode = 'P0001'; end if;
    if now() - old.created_at > interval '15 minutes' then raise exception 'dm_edit_window: messages can only be edited for 15 minutes' using errcode = 'P0001'; end if;
    if old.kind = 'text' and btrim(new.body) = '' then raise exception 'dm_empty: write something first' using errcode = 'P0001'; end if;
    new.edited_at := now();
  else
    new.edited_at := old.edited_at;
  end if;
  return new;
end $$;
drop trigger if exists messages_before_update on public.messages;
create trigger messages_before_update before update on public.messages for each row execute function public.messages_before_update();

-- Download / forward / screenshot lines are a record for the other person: they can't be edited or unsent (Delete for me still works).
create or replace function public.messages_system_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and old.kind = 'system' and coalesce(old.meta->>'type', '') in ('dl_request', 'downloaded', 'forwarded', 'screenshot') then
    raise exception 'dm_not_editable: this notice can''t be changed' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists messages_system_guard on public.messages;
create trigger messages_system_guard before update on public.messages for each row execute function public.messages_system_guard();

-- Inbox: download/forward requests and notices count as unread for the owner, screenshots for everyone but the person who took it.
create or replace function public.dm_inbox() returns table (
  conversation_id uuid, kind text, title text, created_by uuid, created_at timestamptz, last_message_at timestamptz,
  role text, state text, last_read_at timestamptz, muted_until timestamptz, archived boolean, pinned_at timestamptz, cleared_at timestamptz,
  unread bigint, requests_sent bigint, members jsonb, last_message jsonb)
language sql stable security definer set search_path = '' as $$
  select c.id, c.kind, c.title, c.created_by, c.created_at, c.last_message_at,
         me.role, me.state, me.last_read_at, me.muted_until, me.archived, me.pinned_at, me.cleared_at,
         (select count(*) from public.messages x where x.conversation_id = c.id and x.sender_id is distinct from me.user_id and x.deleted_at is null and x.removed_at is null
            and (x.kind <> 'system'
                 or x.meta->>'type' = 'screenshot'
                 or (x.meta->>'type' in ('dl_request', 'downloaded', 'forwarded') and coalesce(x.meta->'targets', '[]'::jsonb) ? me.user_id::text))
            and x.created_at > greatest(coalesce(me.last_read_at, '-infinity'), coalesce(me.cleared_at, '-infinity'))
            and not exists (select 1 from public.message_hidden h where h.message_id = x.id and h.user_id = me.user_id)),
         (select count(*) from public.messages x where x.conversation_id = c.id and x.sender_id = me.user_id and x.kind <> 'system'),
         (select coalesce(jsonb_agg(to_jsonb(dm) order by dm.joined_at), '[]'::jsonb) from public.dm_members(c.id) dm),
         (select to_jsonb(l) from (select x.id, x.sender_id, x.kind, x.body, x.media, x.workout, x.meta, x.created_at, x.edited_at, x.deleted_at
            from public.messages x where x.conversation_id = c.id and x.created_at > coalesce(me.cleared_at, '-infinity')
              and (x.removed_at is null or x.sender_id = me.user_id)
              and not exists (select 1 from public.message_hidden h where h.message_id = x.id and h.user_id = me.user_id)
            order by x.created_at desc limit 1) l)
  from public.conversation_members me join public.conversations c on c.id = me.conversation_id
  where me.user_id = auth.uid() and me.state in ('active', 'request')
  order by c.last_message_at desc nulls last
$$;

-- ---------- function grants (authenticated only) ----------
revoke execute on function public.dm_download_request(uuid, text), public.dm_download_decide(uuid, boolean), public.dm_download_grant(uuid),
  public.dm_download_done(uuid), public.dm_screenshot_notice(uuid) from public, anon;
grant execute on function public.dm_download_request(uuid, text), public.dm_download_decide(uuid, boolean), public.dm_download_grant(uuid),
  public.dm_download_done(uuid), public.dm_screenshot_notice(uuid) to authenticated;
revoke execute on function public.dm_download_policy(uuid), public.messages_system_guard(), public.dm_assert_can_forward(uuid), public.dm_record_forward(uuid) from public, anon, authenticated;
revoke execute on function public.dm_inbox() from public, anon;
grant execute on function public.dm_inbox() to authenticated;

-- ---------- Realtime: decisions reach the requester live (Realtime applies the RLS above) ----------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'dm_download_requests') then
    execute 'alter publication supabase_realtime add table public.dm_download_requests';
  end if;
end $$;
