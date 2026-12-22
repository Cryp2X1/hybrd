-- =====================================================================================================================
-- SOCIAL GO LIVE (Friends-scale P2P WebRTC live video + Supabase Realtime Broadcast)
-- Safe to re-run (idempotent). Video/audio go peer-to-peer (DTLS-SRTP); this table stores only active session
-- metadata, enforces visibility/blocks/bans/stale-stream rules via RLS, and authorizes private channel live:<streamId>.
-- =====================================================================================================================

create table if not exists public.live_streams (
  id                uuid primary key default gen_random_uuid(),
  host_id           uuid not null default auth.uid() references public.social_profiles (id) on delete cascade,
  title             text not null default '',
  visibility        text not null default 'friends',
  status            text not null default 'live',
  max_viewers       smallint not null default 8,
  viewer_count      smallint not null default 0,
  started_at        timestamptz not null default now(),
  ended_at          timestamptz,
  last_heartbeat_at timestamptz not null default now()
);

alter table public.live_streams drop constraint if exists live_streams_title_len;
alter table public.live_streams add constraint live_streams_title_len check (char_length(title) <= 80);
alter table public.live_streams drop constraint if exists live_streams_visibility_chk;
alter table public.live_streams add constraint live_streams_visibility_chk check (visibility in ('friends', 'public'));
alter table public.live_streams drop constraint if exists live_streams_status_chk;
alter table public.live_streams add constraint live_streams_status_chk check (status in ('live', 'ended'));
alter table public.live_streams drop constraint if exists live_streams_max_viewers_chk;
alter table public.live_streams add constraint live_streams_max_viewers_chk check (max_viewers between 1 and 20);
alter table public.live_streams drop constraint if exists live_streams_viewer_count_chk;
alter table public.live_streams add constraint live_streams_viewer_count_chk check (viewer_count >= 0);

create index if not exists live_streams_active_idx
  on public.live_streams (last_heartbeat_at desc) where status = 'live';
create index if not exists live_streams_host_idx
  on public.live_streams (host_id, started_at desc);

-- Trigger: validate host, enforce minor privacy (friends-only), rate-limit, auto-end host's previous live stream
create or replace function public.live_streams_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.social_profiles;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  new.host_id := auth.uid();
  if public.acct_hidden(new.host_id) then
    raise exception 'account_restricted: your account cannot go live right now' using errcode = '42501';
  end if;
  select * into p from public.social_profiles where id = new.host_id;
  if not found then
    raise exception 'social_profile_required' using errcode = 'P0001';
  end if;
  if p.is_minor or p.privacy = 'friends' then
    new.visibility := 'friends';
  elsif new.visibility not in ('friends', 'public') then
    new.visibility := 'friends';
  end if;
  new.title := left(btrim(regexp_replace(coalesce(new.title, ''), '[\x00-\x1f\x7f]', '', 'g')), 80);
  new.status := 'live';
  new.max_viewers := greatest(1, least(coalesce(new.max_viewers, 8), 20));
  new.viewer_count := 0;
  new.started_at := now();
  new.ended_at := null;
  new.last_heartbeat_at := now();
  perform public.social_rate_check(
    (select count(*) from public.live_streams where host_id = new.host_id and started_at > now() - interval '1 day'),
    10,
    'live streams per day'
  );
  update public.live_streams
     set status = 'ended', ended_at = now(), viewer_count = 0
   where host_id = new.host_id and status = 'live';
  return new;
end $$;

drop trigger if exists live_streams_before_insert on public.live_streams;
create trigger live_streams_before_insert
  before insert on public.live_streams
  for each row execute function public.live_streams_before_insert();

-- RPCs: heartbeat (host only) & end stream (host or staff)
create or replace function public.live_heartbeat(p_stream uuid, p_viewers integer default 0) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return; end if;
  update public.live_streams
     set last_heartbeat_at = now(),
         viewer_count = greatest(0, least(coalesce(p_viewers, 0), max_viewers))
   where id = p_stream and host_id = auth.uid() and status = 'live';
end $$;

create or replace function public.live_end(p_stream uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return; end if;
  update public.live_streams
     set status = 'ended', ended_at = now(), viewer_count = 0
   where id = p_stream
     and status = 'live'
     and (host_id = auth.uid() or public.is_staff());
end $$;

-- Realtime Broadcast channel authorization: live:<streamId>
create or replace function public.live_topic_ok(topic text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  sid uuid;
begin
  if auth.uid() is null or topic is null or topic not like 'live:%' then return false; end if;
  begin
    sid := substr(topic, 6)::uuid;
  exception when others then
    return false;
  end;
  return exists (
    select 1 from public.live_streams s
     where s.id = sid
       and s.status = 'live'
       and s.last_heartbeat_at > now() - interval '90 seconds'
       and (
         s.host_id = auth.uid()
         or public.is_staff()
         or public.social_can_view(s.host_id, s.visibility)
       )
  );
end $$;

-- Row Level Security on public.live_streams
alter table public.live_streams enable row level security;

drop policy if exists "live_streams_select" on public.live_streams;
create policy "live_streams_select" on public.live_streams
  for select to authenticated
  using (
    host_id = (select auth.uid())
    or public.is_staff()
    or (
      status = 'live'
      and last_heartbeat_at > now() - interval '90 seconds'
      and public.social_can_view(host_id, visibility)
    )
  );

drop policy if exists "live_streams_insert" on public.live_streams;
create policy "live_streams_insert" on public.live_streams
  for insert to authenticated
  with check (
    host_id = (select auth.uid())
    and public.social_is_member((select auth.uid()))
    and not public.acct_hidden((select auth.uid()))
  );

drop policy if exists "live_streams_update" on public.live_streams;
create policy "live_streams_update" on public.live_streams
  for update to authenticated
  using (host_id = (select auth.uid()) or public.is_staff())
  with check (host_id = (select auth.uid()) or public.is_staff());

drop policy if exists "live_streams_delete" on public.live_streams;
create policy "live_streams_delete" on public.live_streams
  for delete to authenticated
  using (host_id = (select auth.uid()) or public.is_staff());

revoke all on public.live_streams from public, anon;
grant select, insert, update, delete on public.live_streams to authenticated;

revoke execute on function public.live_heartbeat(uuid, integer), public.live_end(uuid), public.live_topic_ok(text) from public, anon;
grant execute on function public.live_heartbeat(uuid, integer), public.live_end(uuid), public.live_topic_ok(text) to authenticated;

-- Realtime Broadcast policies on realtime.messages for live:<streamId>
do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists "live_broadcast_read" on realtime.messages';
    execute 'drop policy if exists "live_broadcast_write" on realtime.messages';
    execute $p$create policy "live_broadcast_read" on realtime.messages for select to authenticated using (public.live_topic_ok(realtime.topic()))$p$;
    execute $p$create policy "live_broadcast_write" on realtime.messages for insert to authenticated with check (public.live_topic_ok(realtime.topic()))$p$;
  end if;
end $$;

-- Add live_streams to supabase_realtime publication if present
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'live_streams') then
    execute 'alter publication supabase_realtime add table public.live_streams';
  end if;
end $$;

-- Moderation & Reports integration: allow target_type = 'live_stream' and snapshot stream metadata
alter table public.reports drop constraint if exists reports_target_chk;
alter table public.reports add constraint reports_target_chk
  check (target_type in ('post', 'comment', 'user', 'story', 'activity', 'media', 'live_stream'));

create or replace function public.reports_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.reporter_id := auth.uid(); new.status := 'open'; new.created_at := now(); new.reviewed_at := null; new.moderator_note := null;
  new.priority := public.report_priority(new.reason);
  perform public.social_rate_check((select count(*) from public.reports where reporter_id = new.reporter_id and created_at > now() - interval '1 hour'), 10, 'reports an hour');
  perform public.social_rate_check((select count(*) from public.reports where reporter_id = new.reporter_id and created_at > now() - interval '1 day'), 30, 'reports per day');
  if exists (select 1 from public.reports r where r.reporter_id = new.reporter_id and r.target_type = new.target_type and r.target_id = new.target_id and r.created_at > now() - interval '1 day') then
    raise exception 'report_duplicate: you already reported this' using errcode = 'P0001';
  end if;
  if new.target_type in ('post', 'media') then
    select author_id, jsonb_build_object('body', body, 'audience', audience) into new.target_user_id, new.snapshot from public.posts where id = new.target_id;
  elsif new.target_type = 'comment' then
    select author_id, jsonb_build_object('body', body, 'post_id', post_id) into new.target_user_id, new.snapshot from public.comments where id = new.target_id;
  elsif new.target_type = 'story' then
    select author_id, jsonb_build_object('body', body, 'media_path', media_path) into new.target_user_id, new.snapshot from public.stories where id = new.target_id;
  elsif new.target_type = 'activity' then
    select user_id, jsonb_build_object('title', data->>'title', 'type', data->>'type', 'visibility', visibility, 'image_path', image_path) into new.target_user_id, new.snapshot from public.shared_activities where id = new.target_id;
  elsif new.target_type = 'live_stream' then
    select host_id, jsonb_build_object('title', title, 'visibility', visibility, 'status', status, 'started_at', started_at) into new.target_user_id, new.snapshot from public.live_streams where id = new.target_id;
  else
    select id, jsonb_build_object('username', username, 'display_name', display_name, 'public_bio', public_bio) into new.target_user_id, new.snapshot from public.social_profiles where id = new.target_id;
  end if;
  return new;
end $$;
