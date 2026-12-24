-- HYBRD — Supabase schema with Row Level Security.
-- Run once in Supabase: Dashboard → SQL Editor → New query → paste this file → Run.
-- Every table is locked down so a signed-in user can only read and write their own rows.
-- Records are stored as JSON (data) next to a few indexed columns; the app is local-first and syncs changed rows.

-- ---------- profiles (one row per user) ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

-- Profile photo: storage path of the avatar in the private user-media bucket (e.g. <uid>/avatar.webp). Not a public URL.
alter table public.profiles add column if not exists avatar_url text;

-- Me › Bio: free-form text, private (RLS on this table). Length check matches the in-app 1,000 character cap.
alter table public.profiles add column if not exists bio text;
alter table public.profiles drop constraint if exists profiles_bio_len;
alter table public.profiles add constraint profiles_bio_len check (bio is null or char_length(bio) <= 1000);

-- ---------- shared shape for the log tables ----------
-- id is generated on the device (UUID string) so offline records can sync later.
do $$
declare t text;
begin
  foreach t in array array['workouts', 'gps_routes', 'food_logs', 'water_logs', 'body_logs', 'templates', 'step_logs', 'burn_logs', 'wl_plans', 'coach_plans', 'mind_checkins', 'journal_entries', 'mind_sessions', 'mind_screens', 'sleep_logs', 'caffeine_logs', 'fasting_logs', 'gallery_items'] loop
    execute format($f$
      create table if not exists public.%1$I (
        id          text not null,
        user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
        day         date,
        data        jsonb not null,
        deleted     boolean not null default false,
        updated_at  timestamptz not null default now(),
        primary key (user_id, id)
      );
      create index if not exists %1$I_user_day_idx on public.%1$I (user_id, day);
      create index if not exists %1$I_user_updated_idx on public.%1$I (user_id, updated_at);
    $f$, t);
  end loop;
end $$;

-- Gallery videos: read-only columns derived from the row JSON (the app only writes `data`), so they can never disagree
-- with it and re-running this file is safe. media_type = 'photo' | 'video'; duration_s = video length in seconds;
-- poster_path = storage path of the video's poster frame; local_only = the video file itself is kept on the device only
-- (bigger than the per-file storage limit), only its poster + thumbnail are in the bucket.
alter table public.gallery_items add column if not exists media_type text
  generated always as (case when data->>'kind' = 'video' then 'video' else 'photo' end) stored;
alter table public.gallery_items add column if not exists duration_s numeric
  generated always as (case when jsonb_typeof(data->'duration') = 'number' then (data->>'duration')::numeric end) stored;
alter table public.gallery_items add column if not exists poster_path text
  generated always as (case when data->>'kind' = 'video' then data->'remote'->>'disp' end) stored;
alter table public.gallery_items add column if not exists local_only boolean
  generated always as (coalesce(data->>'localOnly' = 'true', false)) stored;
create index if not exists gallery_items_user_type_idx on public.gallery_items (user_id, media_type);

-- ---------- Row Level Security ----------
alter table public.profiles   enable row level security;
alter table public.workouts   enable row level security;
alter table public.gps_routes enable row level security;
alter table public.food_logs  enable row level security;
alter table public.water_logs enable row level security;
alter table public.body_logs  enable row level security;
alter table public.templates  enable row level security;
alter table public.step_logs  enable row level security;
alter table public.burn_logs  enable row level security; -- manual calories-burned entries (Burn tracker)
alter table public.wl_plans   enable row level security; -- weight-loss programs: quiz answers, targets, 7-day meal plan, adjustments (weigh-ins live in body_logs)
alter table public.coach_plans enable row level security; -- HYBRD Coach: intake answers, weekly schedule, check-ins, changelog, nutrition targets + meal plan
alter table public.gallery_items enable row level security; -- Me › Gallery: photo metadata (date, tag, caption, size, storage paths in the private user-media bucket); day = photo date
alter table public.sleep_logs enable row level security; -- Fuel › Sleep log: one row per night (hours, quality 1–5, late caffeine / alcohol / late meal flags, snack); day = morning woke
alter table public.caffeine_logs enable row level security; -- Fuel › Sleep caffeine tracker: one row per drink (time, mg, drink); day = local date
alter table public.fasting_logs enable row level security; -- Fasting timer: one row per fast (start, end, target hours, protocol) or low-calorie day; day = local start date
alter table public.mind_checkins enable row level security; -- Mind & Recovery daily check-in: mood/stress/energy/motivation/soreness/sleep 1–5, optional HRV + resting HR, readiness score; day = local date
alter table public.journal_entries enable row level security; -- Mind & Recovery journal (gratitude / wins / reflection). Private: owner-only, never shared
alter table public.mind_sessions enable row level security; -- Mind & Recovery: completed breathing sessions, program days and recovery routines; day = local date
alter table public.mind_screens enable row level security; -- Mind & Recovery HYBRD Pulse weekly check-ins (+ optional PHQ-2/GAD-2; no diagnosis; older retired-format rows kept as-is); day = local date

-- Defence in depth: entries the user marked "keep on this device" must never be stored server-side (the app never sends them).
alter table public.journal_entries drop constraint if exists journal_entries_not_local_only;
alter table public.journal_entries add constraint journal_entries_not_local_only check (coalesce(data->>'localOnly', 'false') <> 'true');
alter table public.mind_screens drop constraint if exists mind_screens_not_local_only;
alter table public.mind_screens add constraint mind_screens_not_local_only check (coalesce(data->>'localOnly', 'false') <> 'true');

-- profiles: you can only see / change your own row
drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "profiles_insert_own" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "profiles_update_own" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "profiles_delete_own" on public.profiles for delete to authenticated using ((select auth.uid()) = id);

-- log tables: same four policies on each
do $$
declare t text;
begin
  foreach t in array array['workouts', 'gps_routes', 'food_logs', 'water_logs', 'body_logs', 'templates', 'step_logs', 'burn_logs', 'wl_plans', 'coach_plans', 'mind_checkins', 'journal_entries', 'mind_sessions', 'mind_screens', 'sleep_logs', 'caffeine_logs', 'fasting_logs', 'gallery_items'] loop
    execute format('drop policy if exists "%1$s_select_own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s_insert_own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s_update_own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s_delete_own" on public.%1$I', t);
    execute format('create policy "%1$s_select_own" on public.%1$I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "%1$s_insert_own" on public.%1$I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "%1$s_update_own" on public.%1$I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "%1$s_delete_own" on public.%1$I for delete to authenticated using ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

-- Anonymous (signed-out) visitors get nothing: no policies exist for the anon role.
revoke all on public.profiles, public.workouts, public.gps_routes, public.food_logs, public.water_logs, public.body_logs, public.templates, public.step_logs, public.burn_logs, public.wl_plans, public.coach_plans, public.mind_checkins, public.journal_entries, public.mind_sessions, public.mind_screens, public.sleep_logs, public.caffeine_logs, public.fasting_logs, public.gallery_items from anon;
grant select, insert, update, delete on public.profiles, public.workouts, public.gps_routes, public.food_logs, public.water_logs, public.body_logs, public.templates, public.step_logs, public.burn_logs, public.wl_plans, public.coach_plans, public.mind_checkins, public.journal_entries, public.mind_sessions, public.mind_screens, public.sleep_logs, public.caffeine_logs, public.fasting_logs, public.gallery_items to authenticated;

-- Create an empty profile row automatically when someone signs up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Check: every HYBRD table should show rowsecurity = true
select tablename, rowsecurity from pg_tables where schemaname = 'public'
  and tablename in ('profiles','workouts','gps_routes','food_logs','water_logs','body_logs','templates','step_logs','burn_logs','wl_plans','coach_plans','mind_checkins','journal_entries','mind_sessions','mind_screens','sleep_logs','caffeine_logs','fasting_logs','gallery_items');

-- ---------- Storage: private bucket for profile photos + gallery images and videos ----------
-- Files live under a folder named after the user's id:  <auth.uid()>/avatar.webp,  <auth.uid()>/gallery/<item id>/orig.jpg …
-- Videos: <auth.uid()>/gallery/<item id>/orig.mp4|mov|webm (original bytes) + disp.webp (poster) + thumb.webp.
-- The bucket is PRIVATE (no public URLs); the app downloads files with the signed-in user's session.
-- Size limit: 50 MB per file = the Supabase FREE plan's global maximum (a bucket can't go above the project limit).
-- On Pro you can raise the global limit (Storage settings) and this number — then also raise CLOUD_FILE_CAP in
-- src/lib/media.ts so bigger videos upload instead of staying on the device.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('user-media', 'user-media', false, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "user_media_select_own" on storage.objects;
drop policy if exists "user_media_insert_own" on storage.objects;
drop policy if exists "user_media_update_own" on storage.objects;
drop policy if exists "user_media_delete_own" on storage.objects;
create policy "user_media_select_own" on storage.objects for select to authenticated
  using (bucket_id = 'user-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "user_media_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'user-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "user_media_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'user-media' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'user-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "user_media_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'user-media' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Check: the bucket must be private (public = false)
select id, public, file_size_limit from storage.buckets where id = 'user-media';

-- =====================================================================================================================
-- Social: Friends & Stories  (added 16 Nov 2026 — safe to re-run; see SETUP.md §11 for setup + moderation)
-- =====================================================================================================================
-- Model: a separate PUBLIC profile layer (social_profiles) that each person creates on purpose — the private
-- profiles row (Bio, body data, avatar) is never exposed. Everything below is RLS-protected:
--   * only members (13+) can see anything; signed-out visitors (anon) get nothing
--   * blocked people (either direction) never see each other's profile, posts, stories, comments, likes or reactions
--   * posts / stories are 'friends' or 'public'; friends-only profiles and under-18s can only publish to friends
--   * friend requests, blocks and profile creation go through SECURITY DEFINER functions (no direct writes)
--   * counters and notifications are maintained by triggers, so clients can't fake them
--   * rate limits are enforced by triggers (friend requests, posts, stories, comments, reactions, reports)

-- ---------- public profiles ----------
create table if not exists public.social_profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  username      text not null,
  display_name  text not null,
  avatar_path   text,                       -- social-media bucket: <uid>/avatar.webp (opt-in copy of the profile photo)
  public_bio    text,
  privacy       text not null default 'public',
  show_stats    boolean not null default false,
  stats         jsonb,                      -- only kept while show_stats = true (trigger clears it)
  is_minor      boolean not null default false,  -- 13–17: friends-only, maintained from social_private.birth_date
  friend_count  integer not null default 0,
  post_count    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.social_profiles drop constraint if exists social_profiles_username_format;
alter table public.social_profiles add constraint social_profiles_username_format
  check (username ~ '^[a-z0-9_.]{3,20}$' and username ~ '[a-z]' and username !~ '(^[.]|[.]$|[.][.])' and username !~ '^sample[._]');
alter table public.social_profiles drop constraint if exists social_profiles_name_len;
alter table public.social_profiles add constraint social_profiles_name_len check (char_length(btrim(display_name)) between 1 and 40);
alter table public.social_profiles drop constraint if exists social_profiles_bio_len;
alter table public.social_profiles add constraint social_profiles_bio_len check (public_bio is null or char_length(public_bio) <= 160);
alter table public.social_profiles drop constraint if exists social_profiles_privacy_chk;
alter table public.social_profiles add constraint social_profiles_privacy_chk check (privacy in ('public', 'friends'));
create unique index if not exists social_profiles_username_key on public.social_profiles (username);
create index if not exists social_profiles_username_prefix_idx on public.social_profiles (username text_pattern_ops);

-- Private: birth date for the 13+ gate (only the owner can read it; never shown to others).
create table if not exists public.social_private (
  id          uuid primary key references public.social_profiles (id) on delete cascade,
  birth_date  date not null,
  created_at  timestamptz not null default now()
);
-- Moderation: banned accounts can't (re)create a public profile.
create table if not exists public.social_bans (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  reason      text,
  created_at  timestamptz not null default now()
);

-- ---------- safety core (v1.6) — self-pause / deletion state, moderator decisions, appeals ----------
-- Defined here because the visibility helpers below use them; RLS, RPCs and the moderation queue are in the
-- SAFETY section at the end of this file (SETUP.md §15).
-- Moderators: set profiles.is_moderator = true for an account in the SQL editor (the app can never set it).
alter table public.profiles add column if not exists is_moderator boolean not null default false;
create table if not exists public.account_state (
  user_id                uuid primary key references auth.users (id) on delete cascade,
  paused_at              timestamptz,             -- "I need time off": hidden from everyone while paused
  pause_until            timestamptz,             -- null = until I come back; otherwise resumes by itself at this time
  deletion_requested_at  timestamptz,             -- "Delete account": deactivated now, purged after purge_after
  purge_after            timestamptz,
  deletion_reason        text,
  updated_at             timestamptz not null default now()
);
alter table public.account_state drop constraint if exists account_state_reason_len;
alter table public.account_state add constraint account_state_reason_len check (deletion_reason is null or char_length(deletion_reason) <= 200);
alter table public.account_state drop constraint if exists account_state_purge_chk;
alter table public.account_state add constraint account_state_purge_chk check ((deletion_requested_at is null) = (purge_after is null));
create index if not exists account_state_purge_idx on public.account_state (purge_after) where purge_after is not null;

-- Audit log of every moderator action. Rows with action remove_content / restrict_messaging / suspend are the
-- "decisions" a person sees in Settings › Safety › Account status (without the moderator, the report or internal notes).
create table if not exists public.moderation_actions (
  id               uuid primary key default gen_random_uuid(),
  moderator_id     uuid references auth.users (id) on delete set null,
  target_user_id   uuid references auth.users (id) on delete set null,
  action           text not null,
  content_type     text,
  content_id       uuid,
  content_preview  text,
  guideline        text,
  note             text,                        -- shown to the person
  internal_note    text,                        -- moderators only
  report_store     text,
  report_id        uuid,
  appeal_id        uuid,
  decision_id      uuid,                        -- for restore / appeal rows: the decision they act on
  ends_at          timestamptz,
  reversed_at      timestamptz,
  created_at       timestamptz not null default now()
);
alter table public.moderation_actions drop constraint if exists moderation_actions_action_chk;
alter table public.moderation_actions add constraint moderation_actions_action_chk check (action in
  ('dismiss', 'review', 'remove_content', 'restore_content', 'restrict_messaging', 'suspend', 'appeal_reviewing', 'appeal_upheld', 'appeal_reversed'));
alter table public.moderation_actions drop constraint if exists moderation_actions_content_chk;
alter table public.moderation_actions add constraint moderation_actions_content_chk check (content_type is null or content_type in ('post', 'story', 'comment', 'activity', 'message'));
alter table public.moderation_actions drop constraint if exists moderation_actions_guideline_chk;
alter table public.moderation_actions add constraint moderation_actions_guideline_chk check (guideline is null or guideline in
  ('respect', 'hate', 'sexual', 'minors', 'self_harm', 'violence', 'spam', 'authentic', 'privacy'));
alter table public.moderation_actions drop constraint if exists moderation_actions_note_len;
alter table public.moderation_actions add constraint moderation_actions_note_len check ((note is null or char_length(note) <= 500) and (internal_note is null or char_length(internal_note) <= 1000));
create index if not exists moderation_actions_target_idx on public.moderation_actions (target_user_id, created_at desc);
create index if not exists moderation_actions_active_idx on public.moderation_actions (target_user_id, action) where reversed_at is null;

create table if not exists public.appeals (
  id             uuid primary key default gen_random_uuid(),
  decision_id    uuid not null references public.moderation_actions (id) on delete cascade,
  user_id        uuid not null references auth.users (id) on delete cascade,
  body           text not null,
  status         text not null default 'submitted',
  created_at     timestamptz not null default now(),
  decided_at     timestamptz,
  decided_by     uuid references auth.users (id) on delete set null,
  decision_note  text
);
create unique index if not exists appeals_one_per_decision on public.appeals (decision_id);   -- once per decision
alter table public.appeals drop constraint if exists appeals_status_chk;
alter table public.appeals add constraint appeals_status_chk check (status in ('submitted', 'under_review', 'upheld', 'reversed'));
alter table public.appeals drop constraint if exists appeals_body_len;
alter table public.appeals add constraint appeals_body_len check (char_length(btrim(body)) between 10 and 1000);
create index if not exists appeals_status_idx on public.appeals (status, created_at);

-- Is `u` hidden from everyone else right now? (paused, deletion pending, or suspended by a moderator)
create or replace function public.acct_suspended(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.moderation_actions a where a.target_user_id = u and a.action = 'suspend' and a.reversed_at is null and a.ends_at > now())
$$;
create or replace function public.acct_msg_restricted(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.moderation_actions a where a.target_user_id = u and a.action = 'restrict_messaging' and a.reversed_at is null and a.ends_at > now())
$$;
create or replace function public.acct_paused(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.account_state s where s.user_id = u
                 and (s.deletion_requested_at is not null or (s.paused_at is not null and (s.pause_until is null or s.pause_until > now()))))
$$;
create or replace function public.acct_hidden(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select u is not null and (public.acct_paused(u) or public.acct_suspended(u))
$$;
create or replace function public.is_moderator() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_moderator from public.profiles p where p.id = auth.uid()), false)
$$;

-- ---------- friends ----------
create table if not exists public.friend_requests (
  id            uuid primary key default gen_random_uuid(),
  sender_id     uuid not null references public.social_profiles (id) on delete cascade,
  receiver_id   uuid not null references public.social_profiles (id) on delete cascade,
  status        text not null default 'pending',
  created_at    timestamptz not null default now(),
  responded_at  timestamptz
);
alter table public.friend_requests drop constraint if exists friend_requests_not_self;
alter table public.friend_requests add constraint friend_requests_not_self check (sender_id <> receiver_id);
alter table public.friend_requests drop constraint if exists friend_requests_status_chk;
alter table public.friend_requests add constraint friend_requests_status_chk check (status in ('pending', 'accepted', 'declined', 'cancelled'));
create unique index if not exists friend_requests_one_pending on public.friend_requests (least(sender_id, receiver_id), greatest(sender_id, receiver_id)) where status = 'pending';
create index if not exists friend_requests_receiver_idx on public.friend_requests (receiver_id, status);
create index if not exists friend_requests_sender_idx on public.friend_requests (sender_id, created_at);

create table if not exists public.friendships (
  user_a      uuid not null references public.social_profiles (id) on delete cascade,
  user_b      uuid not null references public.social_profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_a, user_b)
);
alter table public.friendships drop constraint if exists friendships_ordered;
alter table public.friendships add constraint friendships_ordered check (user_a < user_b);
create index if not exists friendships_b_idx on public.friendships (user_b);

create table if not exists public.blocks (
  blocker_id  uuid not null references public.social_profiles (id) on delete cascade,
  blocked_id  uuid not null references public.social_profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);
alter table public.blocks drop constraint if exists blocks_not_self;
alter table public.blocks add constraint blocks_not_self check (blocker_id <> blocked_id);
create index if not exists blocks_blocked_idx on public.blocks (blocked_id);

-- ---------- posts, media, stories ----------
create table if not exists public.posts (
  id             uuid primary key default gen_random_uuid(),
  author_id      uuid not null default auth.uid() references public.social_profiles (id) on delete cascade,
  body           text not null default '',
  workout        jsonb,                     -- optional workout summary card (type, distance, time, pace, Hybrid Score)
  audience       text not null default 'friends',
  reshare_of     uuid references public.posts (id) on delete cascade,
  like_count     integer not null default 0,
  comment_count  integer not null default 0,
  share_count    integer not null default 0,
  created_at     timestamptz not null default now(),
  edited_at      timestamptz
);
alter table public.posts drop constraint if exists posts_body_len;
alter table public.posts add constraint posts_body_len check (char_length(body) <= 2000);
alter table public.posts drop constraint if exists posts_audience_chk;
alter table public.posts add constraint posts_audience_chk check (audience in ('public', 'friends'));
create index if not exists posts_author_created_idx on public.posts (author_id, created_at desc);
create index if not exists posts_created_idx on public.posts (created_at desc);
create index if not exists posts_public_created_idx on public.posts (created_at desc) where audience = 'public';
create index if not exists posts_reshare_idx on public.posts (reshare_of) where reshare_of is not null;
-- Moderator removal (v1.6): hidden from everyone except the author, who sees a "removed" notice with an Appeal link.
alter table public.posts add column if not exists removed_at timestamptz;

create table if not exists public.post_media (
  id          uuid primary key default gen_random_uuid(),
  post_id     uuid not null references public.posts (id) on delete cascade,
  author_id   uuid not null default auth.uid() references public.social_profiles (id) on delete cascade,
  path        text not null,                -- social-media bucket: <uid>/posts/<post id>/<n>.webp
  w           integer,
  h           integer,
  position    smallint not null default 0,
  created_at  timestamptz not null default now()
);
create unique index if not exists post_media_path_key on public.post_media (path);
create index if not exists post_media_post_idx on public.post_media (post_id, position);
alter table public.post_media drop constraint if exists post_media_position_chk;
alter table public.post_media add constraint post_media_position_chk check (position between 0 and 3);

create table if not exists public.stories (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null default auth.uid() references public.social_profiles (id) on delete cascade,
  body        text,
  bg          text,
  media_path  text,                         -- social-media bucket: <uid>/stories/<story id>.webp
  w           integer,
  h           integer,
  audience    text not null default 'friends',
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default (now() + interval '24 hours')
);
alter table public.stories drop constraint if exists stories_body_len;
alter table public.stories add constraint stories_body_len check (body is null or char_length(body) <= 200);
alter table public.stories drop constraint if exists stories_audience_chk;
alter table public.stories add constraint stories_audience_chk check (audience in ('public', 'friends'));
alter table public.stories drop constraint if exists stories_expiry_chk;
alter table public.stories add constraint stories_expiry_chk check (expires_at <= created_at + interval '24 hours');
alter table public.stories drop constraint if exists stories_content_chk;
alter table public.stories add constraint stories_content_chk check (media_path is not null or char_length(coalesce(body, '')) > 0);
create index if not exists stories_author_expires_idx on public.stories (author_id, expires_at);
create index if not exists stories_expires_idx on public.stories (expires_at);
alter table public.stories add column if not exists removed_at timestamptz;

-- ---------- reactions ----------
create table if not exists public.likes (
  post_id     uuid not null references public.posts (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.social_profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists likes_user_idx on public.likes (user_id, created_at desc);

-- Emoji reactions on posts and comments (Like, Love, Haha, Wow, Sad, Angry, Dislike — no Care/hug).
-- Unique per user+target. Legacy post likes are migrated into kind = 'like' below (safe to re-run).
create table if not exists public.reactions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references public.social_profiles (id) on delete cascade,
  target_type  text not null,
  target_id    uuid not null,
  kind         text not null,
  created_at   timestamptz not null default now()
);
alter table public.reactions drop constraint if exists reactions_target_type_chk;
alter table public.reactions add constraint reactions_target_type_chk check (target_type in ('post', 'comment'));
alter table public.reactions drop constraint if exists reactions_kind_chk;
alter table public.reactions add constraint reactions_kind_chk check (kind in ('like', 'love', 'haha', 'wow', 'sad', 'angry', 'dislike'));
alter table public.reactions drop constraint if exists reactions_user_target_key;
alter table public.reactions add constraint reactions_user_target_key unique (user_id, target_type, target_id);
create index if not exists reactions_target_idx on public.reactions (target_type, target_id, created_at desc);
create index if not exists reactions_user_idx on public.reactions (user_id, created_at desc);

create table if not exists public.comments (
  id          uuid primary key default gen_random_uuid(),
  post_id     uuid not null references public.posts (id) on delete cascade,
  author_id   uuid not null default auth.uid() references public.social_profiles (id) on delete cascade,
  body        text not null,
  created_at  timestamptz not null default now()
);
alter table public.comments drop constraint if exists comments_body_len;
alter table public.comments add constraint comments_body_len check (char_length(btrim(body)) between 1 and 500);
create index if not exists comments_post_idx on public.comments (post_id, created_at);
create index if not exists comments_author_idx on public.comments (author_id, created_at desc);
alter table public.comments add column if not exists removed_at timestamptz;

create table if not exists public.saves (
  user_id     uuid not null default auth.uid() references public.social_profiles (id) on delete cascade,
  post_id     uuid not null references public.posts (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, post_id)
);
create index if not exists saves_user_created_idx on public.saves (user_id, created_at desc);

create table if not exists public.hidden_posts (
  user_id     uuid not null default auth.uid() references public.social_profiles (id) on delete cascade,
  post_id     uuid not null references public.posts (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, post_id)
);

-- ---------- safety ----------
create table if not exists public.reports (
  id              uuid primary key default gen_random_uuid(),
  reporter_id     uuid default auth.uid() references auth.users (id) on delete set null,
  target_type     text not null,
  target_id       uuid not null,
  target_user_id  uuid references auth.users (id) on delete set null,  -- whose content / account was reported
  reason          text not null,
  details         text,
  snapshot        jsonb,                    -- copy of the reported text at report time (survives deletion)
  status          text not null default 'open',
  created_at      timestamptz not null default now(),
  reviewed_at     timestamptz,
  moderator_note  text
);
alter table public.reports drop constraint if exists reports_target_chk;
alter table public.reports add constraint reports_target_chk check (target_type in ('post', 'comment', 'user', 'story', 'activity', 'media'));
alter table public.reports drop constraint if exists reports_reason_chk;
alter table public.reports add constraint reports_reason_chk check (reason in ('spam', 'harassment', 'hate', 'sexual', 'minor', 'self_harm', 'impersonation', 'scam', 'violence', 'other',
  'nudity', 'misinformation', 'underage'));  -- last three: reasons used before v1.6 (kept so old rows stay valid)
-- Triage: 0 = urgent (minors, self-harm), 1 = high (violence, sexual content, harassment), 2 = normal. Set by the trigger.
alter table public.reports add column if not exists priority smallint not null default 2;
alter table public.reports drop constraint if exists reports_status_chk;
alter table public.reports add constraint reports_status_chk check (status in ('open', 'reviewing', 'actioned', 'dismissed'));
alter table public.reports drop constraint if exists reports_details_len;
alter table public.reports add constraint reports_details_len check (details is null or char_length(details) <= 500);
create index if not exists reports_status_created_idx on public.reports (status, created_at);
create index if not exists reports_reporter_idx on public.reports (reporter_id, created_at desc);
create index if not exists reports_queue_idx on public.reports (status, priority, created_at);
create or replace function public.report_priority(r text) returns smallint
language sql immutable as $$
  select (case when r in ('minor', 'underage', 'self_harm') then 0 when r in ('violence', 'sexual', 'nudity', 'harassment') then 1 else 2 end)::smallint
$$;

create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.social_profiles (id) on delete cascade,
  actor_id    uuid not null references public.social_profiles (id) on delete cascade,
  type        text not null,
  post_id     uuid references public.posts (id) on delete cascade,
  comment_id  uuid references public.comments (id) on delete cascade,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
alter table public.notifications add column if not exists reaction text;
alter table public.notifications drop constraint if exists notifications_type_chk;
alter table public.notifications add constraint notifications_type_chk check (type in ('friend_request', 'friend_accept', 'like', 'comment', 'reshare'));
alter table public.notifications drop constraint if exists notifications_reaction_chk;
alter table public.notifications add constraint notifications_reaction_chk check (reaction is null or reaction in ('like', 'love', 'haha', 'wow', 'sad', 'angry', 'dislike'));
create index if not exists notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_unread_idx on public.notifications (user_id) where read_at is null;

-- ---------- helper functions (SECURITY DEFINER: read past RLS, return only a boolean) ----------
create or replace function public.social_is_member(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select u is not null and exists (select 1 from public.social_profiles p where p.id = u)
$$;
create or replace function public.social_is_blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks k where (k.blocker_id = a and k.blocked_id = b) or (k.blocker_id = b and k.blocked_id = a))
$$;
create or replace function public.social_are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.friendships f where f.user_a = least(a, b) and f.user_b = greatest(a, b))
$$;
-- Can the signed-in user see content by `author` published to `aud`?
create or replace function public.social_can_view(author uuid, aud text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then false
    when author = auth.uid() then true
    when not public.social_is_member(auth.uid()) then false
    when public.social_is_blocked(auth.uid(), author) then false
    when public.acct_hidden(author) then false   -- paused, deletion pending or suspended: hidden from everyone
    when public.social_are_friends(auth.uid(), author) then true
    when aud = 'public' then exists (select 1 from public.social_profiles p where p.id = author and p.privacy = 'public' and not p.is_minor)
    else false
  end
$$;
create or replace function public.social_can_view_post(pid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select public.social_can_view(p.author_id, p.audience) and (p.removed_at is null or p.author_id = auth.uid()) from public.posts p where p.id = pid), false)
$$;
create or replace function public.social_post_author(pid uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.author_id from public.posts p where p.id = pid
$$;
create or replace function public.social_comment_post(cid uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select c.post_id from public.comments c where c.id = cid
$$;
create or replace function public.social_comment_author(cid uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select c.author_id from public.comments c where c.id = cid
$$;
create or replace function public.social_can_view_reaction_target(t text, tid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case t
    when 'post' then public.social_can_view_post(tid)
    when 'comment' then public.social_can_view_post(public.social_comment_post(tid))
    else false
  end
$$;
-- Storage: who may read an object in the social-media bucket?
create or replace function public.social_can_view_object(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_name, '/');
  owner uuid;
begin
  if auth.uid() is null or parts is null or array_length(parts, 1) < 2 then return false; end if;
  begin owner := parts[1]::uuid; exception when others then return false; end;
  if owner = auth.uid() then return true; end if;
  if not public.social_is_member(auth.uid()) or public.social_is_blocked(auth.uid(), owner) then return false; end if;
  if array_length(parts, 1) = 2 and parts[2] like 'avatar%' then
    return exists (select 1 from public.social_profiles p where p.id = owner and p.avatar_path = p_name) and not public.acct_hidden(owner);
  elsif parts[2] = 'posts' then
    return exists (select 1 from public.post_media m where m.path = p_name and m.author_id = owner and public.social_can_view_post(m.post_id));
  elsif parts[2] = 'stories' then
    return exists (select 1 from public.stories s where s.media_path = p_name and s.author_id = owner and s.expires_at > now() and s.removed_at is null and public.social_can_view(s.author_id, s.audience));
  end if;
  return false;
end $$;

-- Rate limit helper: raise if `n` rows already exist in the window.
create or replace function public.social_rate_check(n bigint, lim integer, what text) returns void
language plpgsql as $$
begin
  if n >= lim then raise exception 'rate_limit: max % %', lim, what using errcode = 'P0001', hint = 'Try again later.'; end if;
end $$;

-- ---------- triggers ----------
-- social_profiles: keep is_minor in sync with the birth date, minors are friends-only, stats only when opted in.
create or replace function public.social_profiles_before() returns trigger
language plpgsql security definer set search_path = '' as $$
declare bd date;
begin
  select birth_date into bd from public.social_private where id = new.id;
  if bd is not null then new.is_minor := bd > (current_date - interval '18 years'); end if;
  if new.is_minor then new.privacy := 'friends'; end if;
  if not new.show_stats then new.stats := null; end if;
  new.username := lower(btrim(new.username));
  new.display_name := btrim(new.display_name);
  new.updated_at := now();
  -- counters / is_minor / created_at are not client-editable: the column grants below only allow profile fields.
  return new;
end $$;
drop trigger if exists social_profiles_before on public.social_profiles;
create trigger social_profiles_before before insert or update on public.social_profiles for each row execute function public.social_profiles_before();

-- posts: server-owned fields, audience rules, rate limit
create or replace function public.posts_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a public.social_profiles;
begin
  select * into a from public.social_profiles where id = new.author_id;
  if a.id is null then raise exception 'not_member' using errcode = 'P0001'; end if;
  if a.is_minor or a.privacy = 'friends' then new.audience := 'friends'; end if;
  new.like_count := 0; new.comment_count := 0; new.share_count := 0; new.created_at := now(); new.edited_at := null;
  perform public.social_rate_check((select count(*) from public.posts where author_id = new.author_id and created_at > now() - interval '1 day'), 30, 'posts per day');
  return new;
end $$;
drop trigger if exists posts_before_insert on public.posts;
create trigger posts_before_insert before insert on public.posts for each row execute function public.posts_before_insert();

create or replace function public.posts_before_update() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a public.social_profiles;
begin
  select * into a from public.social_profiles where id = new.author_id;
  if a.is_minor or a.privacy = 'friends' then new.audience := 'friends'; end if;
  if new.body is distinct from old.body or new.audience is distinct from old.audience then new.edited_at := now(); end if;
  return new;
end $$;
drop trigger if exists posts_before_update on public.posts;
create trigger posts_before_update before update on public.posts for each row execute function public.posts_before_update();

create or replace function public.posts_after() returns trigger
language plpgsql security definer set search_path = '' as $$
declare orig_author uuid;
begin
  if tg_op = 'INSERT' then
    update public.social_profiles set post_count = post_count + 1 where id = new.author_id;
    if new.reshare_of is not null then
      update public.posts set share_count = share_count + 1 where id = new.reshare_of returning author_id into orig_author;
      if orig_author is not null and orig_author <> new.author_id and not public.social_is_blocked(orig_author, new.author_id) then
        insert into public.notifications (user_id, actor_id, type, post_id) values (orig_author, new.author_id, 'reshare', new.reshare_of);
      end if;
    end if;
    return new;
  else
    update public.social_profiles set post_count = greatest(0, post_count - 1) where id = old.author_id;
    if old.reshare_of is not null then update public.posts set share_count = greatest(0, share_count - 1) where id = old.reshare_of; end if;
    return old;
  end if;
end $$;
drop trigger if exists posts_after on public.posts;
create trigger posts_after after insert or delete on public.posts for each row execute function public.posts_after();

-- stories: 24-hour expiry is set by the server; audience rules; rate limit
create or replace function public.stories_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a public.social_profiles;
begin
  select * into a from public.social_profiles where id = new.author_id;
  if a.id is null then raise exception 'not_member' using errcode = 'P0001'; end if;
  if a.is_minor or a.privacy = 'friends' then new.audience := 'friends'; end if;
  new.created_at := now(); new.expires_at := now() + interval '24 hours';
  perform public.social_rate_check((select count(*) from public.stories where author_id = new.author_id and created_at > now() - interval '1 day'), 30, 'stories per day');
  return new;
end $$;
drop trigger if exists stories_before_insert on public.stories;
create trigger stories_before_insert before insert on public.stories for each row execute function public.stories_before_insert();

-- likes stay as a compatibility table for old 'like' rows. like_count and notifications
-- are maintained by reactions_after; this trigger just mirrors a Like reaction.
create or replace function public.likes_after() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.reactions (user_id, target_type, target_id, kind, created_at)
    values (new.user_id, 'post', new.post_id, 'like', new.created_at)
    on conflict (user_id, target_type, target_id) do update set kind = 'like', created_at = excluded.created_at;
    return new;
  else
    delete from public.reactions
      where user_id = old.user_id and target_type = 'post' and target_id = old.post_id and kind = 'like';
    return old;
  end if;
end $$;
drop trigger if exists likes_after on public.likes;
create trigger likes_after after insert or delete on public.likes for each row execute function public.likes_after();
create or replace function public.likes_before_insert() returns trigger language plpgsql as $$ begin new.created_at := now(); return new; end $$;
drop trigger if exists likes_before_insert on public.likes;
create trigger likes_before_insert before insert on public.likes for each row execute function public.likes_before_insert();

-- reactions: rate limit, like_count, notifications, and a likes-row mirror for kind = 'like' on posts
create or replace function public.reactions_before() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    if new.user_id is null then new.user_id := auth.uid(); end if;
    perform public.social_rate_check((select count(*) from public.reactions where user_id = new.user_id and created_at > now() - interval '1 hour'), 120, 'reactions per hour');
  elsif tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.target_type := old.target_type;
    new.target_id := old.target_id;
    new.created_at := now();
  end if;
  return new;
end $$;
drop trigger if exists reactions_before on public.reactions;
create trigger reactions_before before insert or update on public.reactions for each row execute function public.reactions_before();

create or replace function public.reactions_after() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
  post uuid;
  typ text;
  kid text;
  actor uuid;
  tgt text;
  tid uuid;
begin
  typ := coalesce(new.target_type, old.target_type);
  tid := coalesce(new.target_id, old.target_id);
  actor := coalesce(new.user_id, old.user_id);
  kid := coalesce(new.kind, old.kind);

  if typ = 'post' then
    post := tid;
    select author_id into owner from public.posts where id = tid;
    if tg_op = 'INSERT' then
      update public.posts set like_count = like_count + 1 where id = tid;
    elsif tg_op = 'DELETE' then
      update public.posts set like_count = greatest(0, like_count - 1) where id = tid;
    end if;
    -- keep likes in sync only for a current Like on a post
    if tg_op = 'DELETE' or (tg_op in ('INSERT', 'UPDATE') and coalesce(new.kind, '') <> 'like') then
      delete from public.likes where post_id = tid and user_id = actor;
    elsif new.kind = 'like' then
      insert into public.likes (post_id, user_id, created_at) values (tid, actor, new.created_at)
      on conflict (post_id, user_id) do nothing;
    end if;
  else
    select author_id, post_id into owner, post from public.comments where id = tid;
  end if;

  -- notify the content owner (one row per actor per target; changing kind updates it)
  if tg_op = 'DELETE' then
    return old;
  end if;
  if owner is not null and owner <> actor then
    if typ = 'comment' then
      delete from public.notifications where user_id = owner and actor_id = actor and type = 'like' and comment_id = tid;
      insert into public.notifications (user_id, actor_id, type, post_id, comment_id, reaction) values (owner, actor, 'like', post, tid, new.kind);
    else
      delete from public.notifications where user_id = owner and actor_id = actor and type = 'like' and post_id = tid and comment_id is null;
      insert into public.notifications (user_id, actor_id, type, post_id, reaction) values (owner, actor, 'like', tid, new.kind);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists reactions_after on public.reactions;
create trigger reactions_after after insert or update or delete on public.reactions for each row execute function public.reactions_after();


-- Migrate legacy likes into reactions (idempotent). Triggers are disabled so like_count is not double-counted, then recounted.
do $$
begin
  if to_regclass('public.likes') is not null and to_regclass('public.reactions') is not null then
    alter table public.reactions disable trigger user;
    insert into public.reactions (user_id, target_type, target_id, kind, created_at)
    select user_id, 'post', post_id, 'like', created_at from public.likes
    on conflict (user_id, target_type, target_id) do nothing;
    alter table public.reactions enable trigger user;
    update public.posts p set like_count = (select count(*) from public.reactions r where r.target_type = 'post' and r.target_id = p.id);
  end if;
end $$;

-- comments: rate limit, counter, notification
create or replace function public.comments_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_at := now(); new.body := btrim(new.body);
  perform public.social_rate_check((select count(*) from public.comments where author_id = new.author_id and created_at > now() - interval '1 hour'), 60, 'comments per hour');
  return new;
end $$;
drop trigger if exists comments_before_insert on public.comments;
create trigger comments_before_insert before insert on public.comments for each row execute function public.comments_before_insert();
create or replace function public.comments_after() returns trigger
language plpgsql security definer set search_path = '' as $$
declare owner uuid;
begin
  if tg_op = 'INSERT' then
    update public.posts set comment_count = comment_count + 1 where id = new.post_id returning author_id into owner;
    if owner is not null and owner <> new.author_id then
      insert into public.notifications (user_id, actor_id, type, post_id, comment_id) values (owner, new.author_id, 'comment', new.post_id, new.id);
    end if;
    return new;
  else
    update public.posts set comment_count = greatest(0, comment_count - 1) where id = old.post_id;
    return old;
  end if;
end $$;
drop trigger if exists comments_after on public.comments;
create trigger comments_after after insert or delete on public.comments for each row execute function public.comments_after();

-- friendships: friend counters
create or replace function public.friendships_after() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.social_profiles set friend_count = friend_count + 1 where id in (new.user_a, new.user_b);
    return new;
  else
    update public.social_profiles set friend_count = greatest(0, friend_count - 1) where id in (old.user_a, old.user_b);
    return old;
  end if;
end $$;
drop trigger if exists friendships_after on public.friendships;
create trigger friendships_after after insert or delete on public.friendships for each row execute function public.friendships_after();

-- friend requests: rate limit + notifications
create or replace function public.friend_requests_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_at := now();
  perform public.social_rate_check((select count(*) from public.friend_requests where sender_id = new.sender_id and created_at > now() - interval '1 hour'), 20, 'friend requests per hour');
  perform public.social_rate_check((select count(*) from public.friend_requests where sender_id = new.sender_id and created_at > now() - interval '1 day'), 60, 'friend requests per day');
  return new;
end $$;
drop trigger if exists friend_requests_before_insert on public.friend_requests;
create trigger friend_requests_before_insert before insert on public.friend_requests for each row execute function public.friend_requests_before_insert();
create or replace function public.friend_requests_after() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    insert into public.notifications (user_id, actor_id, type) values (new.receiver_id, new.sender_id, 'friend_request');
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status <> 'pending' then
    delete from public.notifications where user_id = new.receiver_id and actor_id = new.sender_id and type = 'friend_request';
    if new.status = 'accepted' then
      insert into public.notifications (user_id, actor_id, type) values (new.sender_id, new.receiver_id, 'friend_accept');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists friend_requests_after on public.friend_requests;
create trigger friend_requests_after after insert or update on public.friend_requests for each row execute function public.friend_requests_after();

-- reports: rate limit + who owns the target + a snapshot of the reported text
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
  else
    select id, jsonb_build_object('username', username, 'display_name', display_name, 'public_bio', public_bio) into new.target_user_id, new.snapshot from public.social_profiles where id = new.target_id;
  end if;
  return new;
end $$;
drop trigger if exists reports_before_insert on public.reports;
create trigger reports_before_insert before insert on public.reports for each row execute function public.reports_before_insert();

-- ---------- RPC functions (the only way to create a profile or change the friend graph) ----------
create or replace function public.social_handle_available(p_username text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.social_profiles where username = lower(btrim(p_username)) and id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid))
$$;

create or replace function public.social_create_profile(p_username text, p_display_name text, p_birth_date date, p_privacy text default 'public', p_public_bio text default null)
returns public.social_profiles
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); bd date; r public.social_profiles;
begin
  if me is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  if exists (select 1 from public.social_bans where user_id = me) then raise exception 'banned' using errcode = 'P0001'; end if;
  select birth_date into bd from public.social_private where id = me;   -- the first birth date given is kept
  bd := coalesce(bd, p_birth_date);
  if bd is null or bd > current_date - interval '13 years' or bd < date '1900-01-01' then
    raise exception 'under_13: Friends & Stories is for ages 13 and up' using errcode = 'P0001';
  end if;
  begin
    insert into public.social_profiles (id, username, display_name, privacy, public_bio, is_minor)
    values (me, lower(btrim(p_username)), btrim(p_display_name), coalesce(p_privacy, 'public'), nullif(btrim(p_public_bio), ''), bd > current_date - interval '18 years')
    on conflict (id) do update set username = excluded.username, display_name = excluded.display_name, privacy = excluded.privacy, public_bio = excluded.public_bio
    returning * into r;
  exception when unique_violation then
    raise exception 'username_taken' using errcode = 'P0001';
  end;
  insert into public.social_private (id, birth_date) values (me, bd) on conflict (id) do nothing;
  update public.social_profiles set updated_at = now() where id = me returning * into r;  -- re-run trigger now that the birth date exists
  return r;
end $$;

create or replace function public.social_send_request(p_to uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); req public.friend_requests;
begin
  if me is null or not public.social_is_member(me) then raise exception 'not_member' using errcode = 'P0001'; end if;
  if p_to = me then raise exception 'self' using errcode = 'P0001'; end if;
  if not public.social_is_member(p_to) or public.social_is_blocked(me, p_to) then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if public.social_are_friends(me, p_to) then return 'already_friends'; end if;
  select * into req from public.friend_requests where status = 'pending' and ((sender_id = me and receiver_id = p_to) or (sender_id = p_to and receiver_id = me));
  if req.id is not null then
    if req.sender_id = me then return 'already_sent'; end if;
    perform public.social_respond_request(p_to, true);   -- they asked first → accept
    return 'accepted';
  end if;
  insert into public.friend_requests (sender_id, receiver_id) values (me, p_to);
  return 'sent';
end $$;

create or replace function public.social_cancel_request(p_to uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.friend_requests set status = 'cancelled', responded_at = now()
   where sender_id = auth.uid() and receiver_id = p_to and status = 'pending';
  if not found then raise exception 'no_request' using errcode = 'P0001'; end if;
end $$;

create or replace function public.social_respond_request(p_from uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  update public.friend_requests set status = case when p_accept then 'accepted' else 'declined' end, responded_at = now()
   where sender_id = p_from and receiver_id = me and status = 'pending';
  if not found then raise exception 'no_request' using errcode = 'P0001'; end if;
  if p_accept then
    insert into public.friendships (user_a, user_b) values (least(me, p_from), greatest(me, p_from)) on conflict do nothing;
  end if;
end $$;

create or replace function public.social_unfriend(p_other uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.friendships where user_a = least(auth.uid(), p_other) and user_b = greatest(auth.uid(), p_other);
end $$;

-- Block: removes the friendship, cancels pending requests both ways and clears notifications between the two.
create or replace function public.social_block(p_other uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or not public.social_is_member(me) then raise exception 'not_member' using errcode = 'P0001'; end if;
  if p_other = me then raise exception 'self' using errcode = 'P0001'; end if;
  insert into public.blocks (blocker_id, blocked_id) values (me, p_other) on conflict do nothing;
  delete from public.friendships where user_a = least(me, p_other) and user_b = greatest(me, p_other);
  update public.friend_requests set status = 'cancelled', responded_at = now()
   where status = 'pending' and ((sender_id = me and receiver_id = p_other) or (sender_id = p_other and receiver_id = me));
  delete from public.notifications where (user_id = me and actor_id = p_other) or (user_id = p_other and actor_id = me);
end $$;

create or replace function public.social_unblock(p_other uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.blocks where blocker_id = auth.uid() and blocked_id = p_other;
end $$;

-- Your block list with names (blocked profiles are otherwise invisible to you via RLS).
create or replace function public.social_my_blocks() returns table (id uuid, username text, display_name text, blocked_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name, k.created_at from public.blocks k join public.social_profiles p on p.id = k.blocked_id
   where k.blocker_id = auth.uid() order by k.created_at desc
$$;

-- Housekeeping: drop story rows a day after they expire (they're already invisible). Schedule with pg_cron (SETUP.md §11).
create or replace function public.social_cleanup_expired() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from public.stories where expires_at < now() - interval '1 day';
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- Row Level Security ----------
alter table public.social_profiles enable row level security;
alter table public.social_private  enable row level security;
alter table public.social_bans     enable row level security;
alter table public.friend_requests enable row level security;
alter table public.friendships     enable row level security;
alter table public.blocks          enable row level security;
alter table public.posts           enable row level security;
alter table public.post_media      enable row level security;
alter table public.stories         enable row level security;
alter table public.likes           enable row level security;
alter table public.reactions       enable row level security;
alter table public.comments        enable row level security;
alter table public.saves           enable row level security;
alter table public.hidden_posts    enable row level security;
alter table public.reports         enable row level security;
alter table public.notifications   enable row level security;

do $$
declare r record;
begin
  -- drop every existing policy on the social tables so this block can be re-run
  for r in select policyname, tablename from pg_policies where schemaname = 'public' and tablename in
    ('social_profiles', 'social_private', 'social_bans', 'friend_requests', 'friendships', 'blocks', 'posts', 'post_media', 'stories', 'likes', 'reactions', 'comments', 'saves', 'hidden_posts', 'reports', 'notifications')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- public profiles: members see each other unless blocked (either way). Create via social_create_profile().
create policy "social_profiles_select" on public.social_profiles for select to authenticated
  using (id = (select auth.uid()) or (public.social_is_member((select auth.uid())) and not public.social_is_blocked((select auth.uid()), id) and not public.acct_hidden(id)));
create policy "social_profiles_update_own" on public.social_profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "social_profiles_delete_own" on public.social_profiles for delete to authenticated using (id = (select auth.uid()));
-- birth date: owner can read it; nobody can change it from the app
create policy "social_private_select_own" on public.social_private for select to authenticated using (id = (select auth.uid()));
-- social_bans: no policies → no access from the app (moderators use the dashboard / service role)

create policy "friend_requests_select_own" on public.friend_requests for select to authenticated
  using (sender_id = (select auth.uid()) or receiver_id = (select auth.uid()));
create policy "friendships_select_own" on public.friendships for select to authenticated
  using (user_a = (select auth.uid()) or user_b = (select auth.uid()));
create policy "blocks_select_own" on public.blocks for select to authenticated using (blocker_id = (select auth.uid()));

create policy "posts_select_visible" on public.posts for select to authenticated
  using (public.social_can_view(author_id, audience) and (removed_at is null or author_id = (select auth.uid()))
         and not exists (select 1 from public.hidden_posts h where h.post_id = id and h.user_id = (select auth.uid())));
create policy "posts_insert_own" on public.posts for insert to authenticated
  with check (author_id = (select auth.uid()) and public.social_is_member((select auth.uid()))
              and (reshare_of is null or public.social_can_view_post(reshare_of)));
create policy "posts_update_own" on public.posts for update to authenticated
  using (author_id = (select auth.uid())) with check (author_id = (select auth.uid()));
create policy "posts_delete_own" on public.posts for delete to authenticated using (author_id = (select auth.uid()));

create policy "post_media_select_visible" on public.post_media for select to authenticated using (public.social_can_view_post(post_id));
create policy "post_media_insert_own" on public.post_media for insert to authenticated
  with check (author_id = (select auth.uid()) and public.social_post_author(post_id) = (select auth.uid())
              and path like (select auth.uid())::text || '/posts/' || post_id::text || '/%');
create policy "post_media_delete_own" on public.post_media for delete to authenticated using (author_id = (select auth.uid()));

create policy "stories_select_visible" on public.stories for select to authenticated
  using (author_id = (select auth.uid()) or (expires_at > now() and removed_at is null and public.social_can_view(author_id, audience)));
create policy "stories_insert_own" on public.stories for insert to authenticated
  with check (author_id = (select auth.uid()) and public.social_is_member((select auth.uid()))
              and (media_path is null or media_path like (select auth.uid())::text || '/stories/%'));
create policy "stories_delete_own" on public.stories for delete to authenticated using (author_id = (select auth.uid()));

create policy "likes_select_visible" on public.likes for select to authenticated
  using (public.social_can_view_post(post_id) and (user_id = (select auth.uid()) or not public.social_is_blocked((select auth.uid()), user_id)));
create policy "likes_insert_own" on public.likes for insert to authenticated
  with check (user_id = (select auth.uid()) and public.social_can_view_post(post_id));
create policy "likes_delete_own" on public.likes for delete to authenticated using (user_id = (select auth.uid()));

create policy "reactions_select_visible" on public.reactions for select to authenticated
  using (public.social_can_view_reaction_target(target_type, target_id)
         and (user_id = (select auth.uid()) or not public.social_is_blocked((select auth.uid()), user_id)));
create policy "reactions_insert_own" on public.reactions for insert to authenticated
  with check (user_id = (select auth.uid()) and public.social_can_view_reaction_target(target_type, target_id)
              and case target_type
                when 'post' then not public.social_is_blocked((select auth.uid()), public.social_post_author(target_id))
                when 'comment' then not public.social_is_blocked((select auth.uid()), public.social_comment_author(target_id))
                else false
              end);
create policy "reactions_update_own" on public.reactions for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.social_can_view_reaction_target(target_type, target_id));
create policy "reactions_delete_own" on public.reactions for delete to authenticated using (user_id = (select auth.uid()));

create policy "comments_select_visible" on public.comments for select to authenticated
  using (public.social_can_view_post(post_id) and (author_id = (select auth.uid()) or (removed_at is null and not public.social_is_blocked((select auth.uid()), author_id) and not public.acct_hidden(author_id))));
create policy "comments_insert_own" on public.comments for insert to authenticated
  with check (author_id = (select auth.uid()) and public.social_can_view_post(post_id)
              and not public.social_is_blocked((select auth.uid()), public.social_post_author(post_id)));
-- delete: your own comment, or any comment on your post
create policy "comments_delete_own_or_post_owner" on public.comments for delete to authenticated
  using (author_id = (select auth.uid()) or public.social_post_author(post_id) = (select auth.uid()));

create policy "saves_select_own" on public.saves for select to authenticated using (user_id = (select auth.uid()));
create policy "saves_insert_own" on public.saves for insert to authenticated
  with check (user_id = (select auth.uid()) and public.social_can_view_post(post_id));
create policy "saves_delete_own" on public.saves for delete to authenticated using (user_id = (select auth.uid()));

create policy "hidden_posts_select_own" on public.hidden_posts for select to authenticated using (user_id = (select auth.uid()));
create policy "hidden_posts_insert_own" on public.hidden_posts for insert to authenticated with check (user_id = (select auth.uid()));
create policy "hidden_posts_delete_own" on public.hidden_posts for delete to authenticated using (user_id = (select auth.uid()));

create policy "reports_insert_own" on public.reports for insert to authenticated
  with check (reporter_id = (select auth.uid()) and public.social_is_member((select auth.uid())));
create policy "reports_select_own" on public.reports for select to authenticated using (reporter_id = (select auth.uid()));

create policy "notifications_select_own" on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and not public.social_is_blocked((select auth.uid()), actor_id));
create policy "notifications_update_own" on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "notifications_delete_own" on public.notifications for delete to authenticated using (user_id = (select auth.uid()));

-- ---------- grants (column-level where clients may only touch some fields) ----------
revoke all on public.social_profiles, public.social_private, public.social_bans, public.friend_requests, public.friendships, public.blocks,
  public.posts, public.post_media, public.stories, public.likes, public.reactions, public.comments, public.saves, public.hidden_posts, public.reports, public.notifications from anon;
revoke all on public.social_profiles, public.social_private, public.social_bans, public.friend_requests, public.friendships, public.blocks,
  public.posts, public.post_media, public.stories, public.likes, public.reactions, public.comments, public.saves, public.hidden_posts, public.reports, public.notifications from authenticated;
grant select, delete on public.social_profiles to authenticated;
grant update (username, display_name, avatar_path, public_bio, privacy, show_stats, stats) on public.social_profiles to authenticated;
grant select on public.social_private, public.friend_requests, public.friendships, public.blocks to authenticated;
grant select, insert, delete on public.posts to authenticated;
grant update (body, audience) on public.posts to authenticated;
grant select, insert, delete on public.post_media, public.stories, public.likes, public.reactions, public.comments, public.saves, public.hidden_posts to authenticated;
grant update (kind) on public.reactions to authenticated;
grant select, insert on public.reports to authenticated;
grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

revoke execute on function public.social_create_profile(text, text, date, text, text), public.social_handle_available(text),
  public.social_send_request(uuid), public.social_cancel_request(uuid), public.social_respond_request(uuid, boolean),
  public.social_unfriend(uuid), public.social_block(uuid), public.social_unblock(uuid), public.social_my_blocks(), public.social_cleanup_expired() from public, anon;
grant execute on function public.social_create_profile(text, text, date, text, text), public.social_handle_available(text),
  public.social_send_request(uuid), public.social_cancel_request(uuid), public.social_respond_request(uuid, boolean),
  public.social_unfriend(uuid), public.social_block(uuid), public.social_unblock(uuid), public.social_my_blocks() to authenticated;
revoke execute on function public.social_cleanup_expired() from authenticated;

-- Optional live updates for the in-app notifications badge (Supabase Realtime respects RLS).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    execute 'alter publication supabase_realtime add table public.notifications';
  end if;
end $$;

-- ---------- Storage: social-media bucket (post photos, story photos, public avatar copy) ----------
-- Private bucket; the app reads files with short-lived signed URLs, and the select policy below decides who may sign them:
-- the owner, or a member allowed to see the post / active story / profile (never across a block).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('social-media', 'social-media', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "social_media_select" on storage.objects;
drop policy if exists "social_media_insert_own" on storage.objects;
drop policy if exists "social_media_update_own" on storage.objects;
drop policy if exists "social_media_delete_own" on storage.objects;
create policy "social_media_select" on storage.objects for select to authenticated
  using (bucket_id = 'social-media' and public.social_can_view_object(name));
create policy "social_media_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'social-media' and (storage.foldername(name))[1] = (select auth.uid())::text and public.social_is_member((select auth.uid())));
create policy "social_media_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'social-media' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'social-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "social_media_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'social-media' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Check: every social table should show rowsecurity = true, and the bucket must be private
select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename in
  ('social_profiles', 'social_private', 'social_bans', 'friend_requests', 'friendships', 'blocks', 'posts', 'post_media', 'stories', 'likes', 'reactions', 'comments', 'saves', 'hidden_posts', 'reports', 'notifications');
select id, public, file_size_limit from storage.buckets where id = 'social-media';

-- =====================================================================================================================
-- MESSAGES: private 1:1 chats, message requests and group chats (SETUP.md §12, APP-BUILDER-NOTES.md › "Messages").
-- Safe to re-run. Messages are stored in this database and protected by Row Level Security: only members of a
-- conversation can read it. This is NOT end-to-end encryption (the project owner / service role can read messages).
-- =====================================================================================================================

-- ---------- tables ----------
create table if not exists public.dm_settings (
  user_id          uuid primary key default auth.uid() references public.social_profiles (id) on delete cascade,
  who_can_message  text not null default 'everyone',     -- everyone | fof (friends of friends) | friends | none
  read_receipts    boolean not null default true,        -- reciprocal: off = others don't see yours, you don't see theirs
  show_activity    boolean not null default true,        -- "Active now" / typing; reciprocal like read receipts
  last_active_at   timestamptz,
  updated_at       timestamptz not null default now()
);
alter table public.dm_settings drop constraint if exists dm_settings_who_chk;
alter table public.dm_settings add constraint dm_settings_who_chk check (who_can_message in ('everyone', 'fof', 'friends', 'none'));

create table if not exists public.conversations (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null default 'direct',        -- direct | group
  title            text,                                  -- groups only
  created_by       uuid references public.social_profiles (id) on delete set null,
  direct_key       text,                                  -- "<smaller uuid>:<larger uuid>" for 1:1 chats (one chat per pair)
  created_at       timestamptz not null default now(),
  last_message_at  timestamptz
);
alter table public.conversations drop constraint if exists conversations_kind_chk;
alter table public.conversations add constraint conversations_kind_chk check (kind in ('direct', 'group'));
alter table public.conversations drop constraint if exists conversations_title_len;
alter table public.conversations add constraint conversations_title_len check (title is null or char_length(title) between 1 and 50);
alter table public.conversations drop constraint if exists conversations_direct_key_chk;
alter table public.conversations add constraint conversations_direct_key_chk check ((kind = 'direct') = (direct_key is not null));
create unique index if not exists conversations_direct_key_idx on public.conversations (direct_key) where direct_key is not null;

create table if not exists public.conversation_members (
  conversation_id    uuid not null references public.conversations (id) on delete cascade,
  user_id            uuid not null references public.social_profiles (id) on delete cascade,
  role               text not null default 'member',      -- admin | member (groups)
  state              text not null default 'active',      -- active | request (message request, not accepted yet) | declined | left | removed
  added_by           uuid references public.social_profiles (id) on delete set null,
  joined_at          timestamptz not null default now(),
  last_read_at       timestamptz,                         -- private; others only see it through dm_members().seen_at
  last_delivered_at  timestamptz,
  muted_until        timestamptz,
  archived           boolean not null default false,
  pinned_at          timestamptz,
  cleared_at         timestamptz,                         -- "delete chat" for me, and the join time of people added to a group later
  primary key (conversation_id, user_id)
);
alter table public.conversation_members drop constraint if exists conversation_members_role_chk;
alter table public.conversation_members add constraint conversation_members_role_chk check (role in ('admin', 'member'));
alter table public.conversation_members drop constraint if exists conversation_members_state_chk;
alter table public.conversation_members add constraint conversation_members_state_chk check (state in ('active', 'request', 'declined', 'left', 'removed'));
create index if not exists conversation_members_user_idx on public.conversation_members (user_id, state);

create table if not exists public.messages (
  id               uuid primary key default gen_random_uuid(),   -- the app sends its own UUID so offline retries can't duplicate
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  sender_id        uuid default auth.uid() references public.social_profiles (id) on delete set null,
  kind             text not null default 'text',          -- text | image | video | workout | system
  body             text not null default '',
  media            jsonb,                                 -- {path, w, h, mime, size, duration, poster_path} in the private message-media bucket
  workout          jsonb,                                 -- shared HYBRD workout / activity card
  meta             jsonb,                                 -- system events: {type, actor, targets, title}
  reply_to         uuid references public.messages (id) on delete set null,
  forwarded        boolean not null default false,
  created_at       timestamptz not null default now(),
  edited_at        timestamptz,
  deleted_at       timestamptz                            -- unsent for everyone (body + media wiped, placeholder stays)
);
alter table public.messages drop constraint if exists messages_kind_chk;
alter table public.messages add constraint messages_kind_chk check (kind in ('text', 'image', 'video', 'audio', 'workout', 'system'));
alter table public.messages drop constraint if exists messages_body_len;
alter table public.messages add constraint messages_body_len check (char_length(body) <= 2000);
create index if not exists messages_conv_created_idx on public.messages (conversation_id, created_at desc);
create index if not exists messages_sender_created_idx on public.messages (sender_id, created_at desc);
alter table public.messages add column if not exists removed_at timestamptz;   -- moderator removal (v1.6): only the sender still sees it, with a notice
alter table public.messages add column if not exists forward_of uuid references public.messages (id) on delete set null;  -- original message a forward was copied from

-- Restrict (v1.6): a softer step than blocking. Their new messages land in your Requests without a notification, and
-- they can't see when you've read their messages or when you're active. They aren't told.
create table if not exists public.dm_restricts (
  user_id        uuid not null default auth.uid() references public.social_profiles (id) on delete cascade,
  restricted_id  uuid not null references public.social_profiles (id) on delete cascade,
  created_at     timestamptz not null default now(),
  primary key (user_id, restricted_id)
);
alter table public.dm_restricts drop constraint if exists dm_restricts_not_self;
alter table public.dm_restricts add constraint dm_restricts_not_self check (user_id <> restricted_id);

create table if not exists public.message_reactions (
  message_id  uuid not null references public.messages (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.social_profiles (id) on delete cascade,
  kind        text not null,
  created_at  timestamptz not null default now(),
  primary key (message_id, user_id)
);
alter table public.message_reactions drop constraint if exists message_reactions_kind_chk;
alter table public.message_reactions add constraint message_reactions_kind_chk check (kind in ('like', 'love', 'haha', 'wow', 'sad', 'angry', 'dislike'));

-- "Delete for me": hides one message for one person.
create table if not exists public.message_hidden (
  message_id  uuid not null references public.messages (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.social_profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (message_id, user_id)
);

-- Moderation records. No foreign keys to the message / conversation so a report survives deletion; snapshot keeps the text.
create table if not exists public.message_reports (
  id               uuid primary key default gen_random_uuid(),
  reporter_id      uuid default auth.uid() references auth.users (id) on delete set null,
  target_type      text not null,                         -- message | conversation
  conversation_id  uuid not null,
  message_id       uuid,
  target_user_id   uuid references auth.users (id) on delete set null,
  reason           text not null,
  details          text,
  snapshot         jsonb,
  status           text not null default 'open',
  created_at       timestamptz not null default now(),
  reviewed_at      timestamptz,
  moderator_note   text
);
alter table public.message_reports drop constraint if exists message_reports_target_chk;
alter table public.message_reports add constraint message_reports_target_chk check (target_type in ('message', 'conversation', 'call'));
alter table public.message_reports add column if not exists message_ids uuid[];     -- several reported messages (v1.6), snapshotted below
alter table public.message_reports add column if not exists priority smallint not null default 2;
alter table public.message_reports drop constraint if exists message_reports_reason_chk;
alter table public.message_reports add constraint message_reports_reason_chk check (reason in ('spam', 'harassment', 'hate', 'sexual', 'minor', 'self_harm', 'impersonation', 'scam', 'violence', 'other',
  'nudity', 'misinformation', 'underage'));
alter table public.message_reports drop constraint if exists message_reports_status_chk;
alter table public.message_reports add constraint message_reports_status_chk check (status in ('open', 'reviewing', 'actioned', 'dismissed'));
alter table public.message_reports drop constraint if exists message_reports_details_len;
alter table public.message_reports add constraint message_reports_details_len check (details is null or char_length(details) <= 500);
create index if not exists message_reports_status_idx on public.message_reports (status, created_at);

-- Ready for push notifications later (Web Push / APNs / FCM tokens). Nothing writes here yet; owner-only.
create table if not exists public.push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  platform      text not null,
  token         text not null,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz,
  unique (user_id, token)
);
alter table public.push_subscriptions drop constraint if exists push_subscriptions_platform_chk;
alter table public.push_subscriptions add constraint push_subscriptions_platform_chk check (platform in ('web', 'ios', 'android'));

-- ---------- helpers (SECURITY DEFINER: read past RLS, return small answers only) ----------
create or replace function public.dm_member_state(c uuid, u uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.state from public.conversation_members m where m.conversation_id = c and m.user_id = u
$$;
create or replace function public.dm_is_participant(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.dm_member_state(c, auth.uid()) in ('active', 'request'), false)
$$;
create or replace function public.dm_is_active(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.dm_member_state(c, auth.uid()) = 'active', false)
$$;
-- Can the signed-in user read a message sent at `at` in conversation `c`? (members only; not before they joined / cleared the chat)
create or replace function public.dm_can_read(c uuid, at timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversation_members m where m.conversation_id = c and m.user_id = auth.uid()
                 and m.state in ('active', 'request') and (m.cleared_at is null or at > m.cleared_at))
$$;
create or replace function public.dm_can_read_message(mid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select public.dm_can_read(x.conversation_id, x.created_at) from public.messages x where x.id = mid), false)
$$;
create or replace function public.dm_who(u uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.who_can_message from public.dm_settings s where s.user_id = u),
                  case when coalesce((select p.is_minor from public.social_profiles p where p.id = u), false) then 'friends' else 'everyone' end)
$$;
create or replace function public.dm_receipts(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.read_receipts from public.dm_settings s where s.user_id = u), true)
$$;
create or replace function public.dm_activity(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.show_activity from public.dm_settings s where s.user_id = u), true)
$$;
-- Has `a` restricted `b`?
create or replace function public.dm_is_restricted(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.dm_restricts r where r.user_id = a and r.restricted_id = b)
$$;
create or replace function public.dm_is_minor(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_minor from public.social_profiles p where p.id = u), false)
$$;
create or replace function public.dm_is_fof(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.friendships f1 join public.friendships f2
      on (case when f1.user_a = a then f1.user_b else f1.user_a end) = (case when f2.user_a = b then f2.user_b else f2.user_a end)
    where (f1.user_a = a or f1.user_b = a) and (f2.user_a = b or f2.user_b = b))
$$;
-- May `me` start a 1:1 chat with `other`? 'ok' (straight to Chats), 'request' (lands in their Requests) or an error code.
-- Mirrors eligibility() in src/lib/messages.ts. Blocks are never revealed: both directions return dm_unavailable.
-- Under-18 safety: a minor and an adult can only chat while they are friends (checked again on every message).
create or replace function public.dm_minor_block(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.dm_is_minor(a) <> public.dm_is_minor(b) and not public.social_are_friends(a, b)
$$;
create or replace function public.dm_check(me uuid, other uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare fr boolean; who text;
begin
  if me = other then return 'dm_self'; end if;
  if not public.social_is_member(other) or public.social_is_blocked(me, other) or public.acct_hidden(other) then return 'dm_unavailable'; end if;
  if public.acct_hidden(me) then return 'acct_paused'; end if;
  if public.acct_msg_restricted(me) then return 'acct_msg_restricted'; end if;
  fr := public.social_are_friends(me, other);
  if not fr and public.dm_is_minor(me) <> public.dm_is_minor(other) then return 'dm_minor'; end if;
  who := public.dm_who(other);
  if who = 'none' then return 'dm_no_one'; end if;
  if fr then return 'ok'; end if;
  if who = 'friends' then return 'dm_friends_only'; end if;
  if who = 'fof' and not public.dm_is_fof(me, other) then return 'dm_fof_only'; end if;
  return 'request';
end $$;
-- Group rule: you add your own friends; nobody blocked (either way) with a member; under-18s and adults only when friends.
create or replace function public.dm_check_add(adder uuid, u uuid, members uuid[]) returns text
language plpgsql stable security definer set search_path = '' as $$
declare m uuid;
begin
  if u = adder or u = any(members) then return 'dm_already_member'; end if;
  if not public.social_is_member(u) or not public.social_are_friends(adder, u) then return 'dm_friends_only'; end if;
  if public.dm_who(u) = 'none' then return 'dm_no_one'; end if;
  foreach m in array members loop
    if public.social_is_blocked(m, u) then return 'dm_unavailable'; end if;
    if public.dm_is_minor(m) <> public.dm_is_minor(u) and not public.social_are_friends(m, u) then return 'dm_minor'; end if;
  end loop;
  return null;
end $$;
create or replace function public.dm_system_message(c uuid, ev jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('hybrd.dm_system', '1', true);
  insert into public.messages (conversation_id, sender_id, kind, body, meta) values (c, auth.uid(), 'system', '', ev);
  perform set_config('hybrd.dm_system', '', true);
end $$;
create or replace function public.dm_uuid_or_null(s text) returns uuid
language plpgsql immutable as $$
begin return s::uuid; exception when others then return null; end $$;
-- Storage: who may read an object in the message-media bucket (<conversation id>/<sender id>/<file>)?
create or replace function public.dm_can_read_object(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare parts text[] := string_to_array(p_name, '/'); c uuid; owner uuid;
begin
  if auth.uid() is null or parts is null or array_length(parts, 1) < 3 then return false; end if;
  begin c := parts[1]::uuid; owner := parts[2]::uuid; exception when others then return false; end;
  if owner = auth.uid() and public.dm_is_participant(c) then return true; end if;
  return exists (select 1 from public.messages x where x.conversation_id = c and x.sender_id = owner and x.deleted_at is null and x.removed_at is null
                 and (x.media->>'path' = p_name or x.media->>'poster_path' = p_name) and public.dm_can_read(c, x.created_at));
end $$;
create or replace function public.dm_topic_ok(topic text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare c uuid;
begin
  if topic is null or topic not like 'dm:%' then return false; end if;
  begin c := substr(topic, 4)::uuid; exception when others then return false; end;
  return public.dm_is_active(c);
end $$;

-- ---------- triggers ----------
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
  if new.kind in ('image', 'video', 'audio') then
    if new.media is null or coalesce(new.media->>'path', '') not like new.conversation_id::text || '/' || new.sender_id::text || '/%'
       or (new.media ? 'poster_path' and coalesce(new.media->>'poster_path', '') not like new.conversation_id::text || '/' || new.sender_id::text || '/%') then
      raise exception 'dm_media_path: media must be uploaded to this chat''s folder' using errcode = 'P0001';
    end if;
    if new.kind = 'audio' then
      if nullif(new.media->>'size', '')::bigint is not null and (nullif(new.media->>'size', '')::bigint <= 0 or nullif(new.media->>'size', '')::bigint > 5242880) then
        raise exception 'dm_audio_size: voice messages can be up to 5 MB' using errcode = 'P0001';
      end if;
      if nullif(new.media->>'duration', '')::numeric is not null and (nullif(new.media->>'duration', '')::numeric <= 0 or nullif(new.media->>'duration', '')::numeric > 125) then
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
    if old.kind in ('system', 'workout', 'audio') then raise exception 'dm_not_editable: this message can''t be edited' using errcode = 'P0001'; end if;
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

create or replace function public.messages_after_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then delete from public.message_reactions where message_id = new.id; end if;
  return new;
end $$;
drop trigger if exists messages_after_update on public.messages;
create trigger messages_after_update after update on public.messages for each row execute function public.messages_after_update();

-- Members: read markers only move forward; at most 3 pinned chats.
create or replace function public.conversation_members_before_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;
  if new.last_read_at is distinct from old.last_read_at then new.last_read_at := greatest(old.last_read_at, least(new.last_read_at, now())); end if;
  if new.last_delivered_at is distinct from old.last_delivered_at then new.last_delivered_at := greatest(old.last_delivered_at, least(new.last_delivered_at, now())); end if;
  if new.pinned_at is not null and old.pinned_at is null then
    new.pinned_at := now();
    if (select count(*) from public.conversation_members m where m.user_id = new.user_id and m.pinned_at is not null and m.conversation_id <> new.conversation_id) >= 3 then
      raise exception 'dm_pins: you can pin up to 3 chats' using errcode = 'P0001';
    end if;
  end if;
  if new.cleared_at is distinct from old.cleared_at and new.cleared_at is not null then new.cleared_at := greatest(coalesce(old.cleared_at, new.cleared_at), least(new.cleared_at, now())); end if;
  return new;
end $$;
drop trigger if exists conversation_members_before_update on public.conversation_members;
create trigger conversation_members_before_update before update on public.conversation_members for each row execute function public.conversation_members_before_update();

create or replace function public.message_reactions_before() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c uuid; s uuid; k text; d timestamptz;
begin
  new.user_id := auth.uid(); new.created_at := now();
  if tg_op = 'UPDATE' then new.message_id := old.message_id; end if;
  select x.conversation_id, x.sender_id, x.kind, x.deleted_at into c, s, k, d from public.messages x where x.id = new.message_id;
  if c is null or not public.dm_is_active(c) or not public.dm_can_read_message(new.message_id) then raise exception 'dm_not_member: you are not in this chat' using errcode = 'P0001'; end if;
  if k = 'system' or d is not null then raise exception 'dm_invalid: can''t react to this' using errcode = 'P0001'; end if;
  if s is not null and s <> new.user_id and public.social_is_blocked(new.user_id, s) then raise exception 'dm_blocked: can''t react to this' using errcode = 'P0001'; end if;
  if tg_op = 'INSERT' then
    perform public.social_rate_check((select count(*) from public.message_reactions r where r.user_id = new.user_id and r.created_at > now() - interval '1 hour'), 300, 'reactions an hour');
  end if;
  return new;
end $$;
drop trigger if exists message_reactions_before on public.message_reactions;
create trigger message_reactions_before before insert or update on public.message_reactions for each row execute function public.message_reactions_before();

create or replace function public.message_reports_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.reporter_id := auth.uid(); new.status := 'open'; new.created_at := now(); new.reviewed_at := null; new.moderator_note := null;
  if not public.dm_is_participant(new.conversation_id) then raise exception 'dm_not_member: you are not in this chat' using errcode = 'P0001'; end if;
  new.priority := public.report_priority(new.reason);
  perform public.social_rate_check((select count(*) from public.message_reports r where r.reporter_id = new.reporter_id and r.created_at > now() - interval '1 hour'), 10, 'reports an hour');
  perform public.social_rate_check((select count(*) from public.message_reports r where r.reporter_id = new.reporter_id and r.created_at > now() - interval '1 day'), 30, 'reports per day');
  if exists (select 1 from public.message_reports r where r.reporter_id = new.reporter_id and r.target_type = new.target_type
             and coalesce(r.message_id, r.conversation_id) = coalesce(new.message_id, new.conversation_id) and r.created_at > now() - interval '1 day') then
    raise exception 'report_duplicate: you already reported this' using errcode = 'P0001';
  end if;
  if new.target_type = 'message' and coalesce(array_length(new.message_ids, 1), 0) > 0 then
    -- several messages from the chat (up to 10), all attached as they are right now
    if array_length(new.message_ids, 1) > 10 then raise exception 'report_too_many: report up to 10 messages at once' using errcode = 'P0001'; end if;
    new.message_id := coalesce(new.message_id, new.message_ids[1]);
    select x.sender_id into new.target_user_id from public.messages x where x.id = new.message_id and x.conversation_id = new.conversation_id;
    select jsonb_build_object('messages', coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'sender_id', x.sender_id, 'body', x.body, 'kind', x.kind, 'media', x.media, 'workout', x.workout, 'created_at', x.created_at, 'edited_at', x.edited_at) order by x.created_at), '[]'::jsonb))
      into new.snapshot from public.messages x where x.id = any(new.message_ids) and x.conversation_id = new.conversation_id and public.dm_can_read(x.conversation_id, x.created_at);
    if new.target_user_id is null or jsonb_array_length(new.snapshot->'messages') = 0 then raise exception 'dm_not_found: message not found' using errcode = 'P0001'; end if;
  elsif new.target_type = 'message' then
    select x.sender_id, jsonb_build_object('body', x.body, 'kind', x.kind, 'media', x.media, 'workout', x.workout, 'created_at', x.created_at, 'edited_at', x.edited_at)
      into new.target_user_id, new.snapshot from public.messages x where x.id = new.message_id and x.conversation_id = new.conversation_id;
    if new.snapshot is null then raise exception 'dm_not_found: message not found' using errcode = 'P0001'; end if;
  else
    new.message_id := null;
    select m.user_id into new.target_user_id from public.conversation_members m join public.conversations c on c.id = m.conversation_id
     where m.conversation_id = new.conversation_id and c.kind = 'direct' and m.user_id <> new.reporter_id limit 1;
    -- context for moderators: the last 20 messages (text, media paths, who sent them)
    select jsonb_build_object('recent', coalesce(jsonb_agg(jsonb_build_object('sender_id', r.sender_id, 'kind', r.kind, 'body', r.body, 'media', r.media, 'created_at', r.created_at) order by r.created_at), '[]'::jsonb))
      into new.snapshot from (select * from public.messages x where x.conversation_id = new.conversation_id and x.kind <> 'system' order by x.created_at desc limit 20) r;
  end if;
  return new;
end $$;
drop trigger if exists message_reports_before_insert on public.message_reports;
create trigger message_reports_before_insert before insert on public.message_reports for each row execute function public.message_reports_before_insert();

create or replace function public.dm_settings_before() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then new.user_id := auth.uid(); end if;
  new.updated_at := now();
  if tg_op = 'INSERT' and new.last_active_at is not null then new.last_active_at := now(); end if;
  return new;
end $$;
drop trigger if exists dm_settings_before on public.dm_settings;
create trigger dm_settings_before before insert or update on public.dm_settings for each row execute function public.dm_settings_before();

-- Becoming friends turns a pending message request between the two into a normal chat.
create or replace function public.friendships_dm_after() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.conversation_members m set state = 'active'
   from public.conversations c
   where c.id = m.conversation_id and c.direct_key = new.user_a::text || ':' || new.user_b::text and m.state = 'request';
  return new;
end $$;
drop trigger if exists friendships_dm_after on public.friendships;
create trigger friendships_dm_after after insert on public.friendships for each row execute function public.friendships_dm_after();

-- ---------- RPCs ----------
create or replace function public.dm_can_message(p_other uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); cid uuid;
begin
  if me is null or not public.social_is_member(me) then return 'not_member'; end if;
  select c.id into cid from public.conversations c where c.direct_key = least(me, p_other)::text || ':' || greatest(me, p_other)::text;
  if public.social_is_member(p_other) and not public.social_is_blocked(me, p_other) and public.dm_minor_block(me, p_other) then return 'dm_minor'; end if;
  if cid is not null and not public.social_is_blocked(me, p_other) and public.dm_member_state(cid, p_other) = 'active'
     and exists (select 1 from public.messages x where x.conversation_id = cid) then return 'ok'; end if;
  return public.dm_check(me, p_other);
end $$;

create or replace function public.dm_open_direct(p_other uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); k text; cid uuid; v text;
begin
  if me is null or not public.social_is_member(me) then raise exception 'not_member' using errcode = 'P0001'; end if;
  if p_other = me then raise exception 'dm_self: that''s you' using errcode = 'P0001'; end if;
  if public.acct_hidden(me) then raise exception 'acct_paused: resume your account to message people' using errcode = 'P0001'; end if;
  if public.acct_hidden(p_other) then raise exception 'dm_unavailable: you can''t message this account right now' using errcode = 'P0001'; end if;
  k := least(me, p_other)::text || ':' || greatest(me, p_other)::text;
  select c.id into cid from public.conversations c where c.direct_key = k;
  if cid is not null then
    if public.social_is_blocked(me, p_other) then raise exception 'dm_unavailable: you can''t message this account' using errcode = 'P0001'; end if;
    if public.dm_minor_block(me, p_other) then raise exception 'dm_minor: not allowed' using errcode = 'P0001'; end if;
    if public.dm_member_state(cid, p_other) <> 'active' or not exists (select 1 from public.messages x where x.conversation_id = cid) then
      v := public.dm_check(me, p_other);
      if v not in ('ok', 'request') and public.dm_member_state(cid, me) <> 'request' then raise exception '%: not allowed', v using errcode = 'P0001'; end if;
    end if;
    -- opening a chat yourself = you're in it (accepts a pending request, un-hides a declined one)
    update public.conversation_members set state = 'active' where conversation_id = cid and user_id = me and state in ('request', 'declined');
    return cid;
  end if;
  v := public.dm_check(me, p_other);
  if v not in ('ok', 'request') then raise exception '%: not allowed', v using errcode = 'P0001'; end if;
  perform public.social_rate_check((select count(*) from public.conversations c where c.created_by = me and c.created_at > now() - interval '1 hour'), 20, 'new chats an hour');
  if v = 'request' then
    perform public.social_rate_check((select count(*) from public.conversation_members m join public.conversations c on c.id = m.conversation_id
      where m.added_by = me and m.state in ('request', 'declined') and c.created_at > now() - interval '1 day'), 30, 'message requests a day');
  end if;
  insert into public.conversations (kind, created_by, direct_key) values ('direct', me, k) on conflict (direct_key) where direct_key is not null do nothing returning id into cid;
  if cid is null then select c.id into cid from public.conversations c where c.direct_key = k; return cid; end if;
  insert into public.conversation_members (conversation_id, user_id, role, state, added_by, last_read_at) values
    (cid, me, 'member', 'active', me, now()),
    (cid, p_other, 'member', case when v = 'request' then 'request' else 'active' end, me, null);
  return cid;
end $$;

create or replace function public.dm_create_group(p_title text, p_members uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); cid uuid; u uuid; added uuid[] := '{}'; t text := btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g')); err text;
begin
  if me is null or not public.social_is_member(me) then raise exception 'not_member' using errcode = 'P0001'; end if;
  if t = '' or char_length(t) > 50 then raise exception 'dm_title: give the group a name (up to 50 characters)' using errcode = 'P0001'; end if;
  if coalesce(array_length(p_members, 1), 0) = 0 then raise exception 'dm_empty: add at least one friend' using errcode = 'P0001'; end if;
  if (select count(distinct x) from unnest(p_members) x where x <> me) + 1 > 32 then raise exception 'dm_group_full: groups can have up to 32 people' using errcode = 'P0001'; end if;
  perform public.social_rate_check((select count(*) from public.conversations c where c.created_by = me and c.kind = 'group' and c.created_at > now() - interval '1 day'), 20, 'new groups a day');
  foreach u in array p_members loop
    continue when u = me or u = any(added);
    err := public.dm_check_add(me, u, array_prepend(me, added));
    if err is not null then raise exception '%: % can''t be added', err, u using errcode = 'P0001'; end if;
    added := added || u;
  end loop;
  insert into public.conversations (kind, title, created_by) values ('group', t, me) returning id into cid;
  insert into public.conversation_members (conversation_id, user_id, role, state, added_by, last_read_at) values (cid, me, 'admin', 'active', me, now());
  insert into public.conversation_members (conversation_id, user_id, role, state, added_by) select cid, x, 'member', 'active', me from unnest(added) x;
  perform public.dm_system_message(cid, jsonb_build_object('type', 'created', 'actor', me, 'title', t));
  perform public.dm_system_message(cid, jsonb_build_object('type', 'added', 'actor', me, 'targets', to_jsonb(added)));
  return cid;
end $$;

create or replace function public.dm_add_members(p_conv uuid, p_members uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); u uuid; cur uuid[]; added uuid[] := '{}'; err text;
begin
  if (select kind from public.conversations where id = p_conv) is distinct from 'group' or public.dm_member_state(p_conv, me) is distinct from 'active' then raise exception 'dm_not_member' using errcode = 'P0001'; end if;
  select array_agg(user_id) into cur from public.conversation_members where conversation_id = p_conv and state = 'active';
  foreach u in array p_members loop
    continue when u = any(cur) or u = any(added);
    err := public.dm_check_add(me, u, cur || added);
    if err is not null then raise exception '%: % can''t be added', err, u using errcode = 'P0001'; end if;
    added := added || u;
  end loop;
  if coalesce(array_length(cur, 1), 0) + coalesce(array_length(added, 1), 0) > 32 then raise exception 'dm_group_full: groups can have up to 32 people' using errcode = 'P0001'; end if;
  if coalesce(array_length(added, 1), 0) = 0 then return; end if;
  -- new members see the chat from the moment they join (cleared_at), not the history before
  insert into public.conversation_members (conversation_id, user_id, role, state, added_by, joined_at, cleared_at)
    select p_conv, x, 'member', 'active', me, now(), now() - interval '1 microsecond' from unnest(added) x
    on conflict (conversation_id, user_id) do update set state = 'active', role = 'member', added_by = me, joined_at = now(), cleared_at = now() - interval '1 microsecond', pinned_at = null, archived = false;
  perform public.dm_system_message(p_conv, jsonb_build_object('type', 'added', 'actor', me, 'targets', to_jsonb(added)));
end $$;

create or replace function public.dm_remove_member(p_conv uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if (select role from public.conversation_members where conversation_id = p_conv and user_id = me and state = 'active') is distinct from 'admin'
     or (select kind from public.conversations where id = p_conv) <> 'group' then raise exception 'dm_not_admin: only group admins can remove people' using errcode = 'P0001'; end if;
  if p_user = me then raise exception 'dm_self: use leave instead' using errcode = 'P0001'; end if;
  update public.conversation_members set state = 'removed', role = 'member' where conversation_id = p_conv and user_id = p_user and state = 'active';
  if found then perform public.dm_system_message(p_conv, jsonb_build_object('type', 'removed', 'actor', me, 'targets', jsonb_build_array(p_user))); end if;
end $$;

create or replace function public.dm_set_admin(p_conv uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if (select role from public.conversation_members where conversation_id = p_conv and user_id = me and state = 'active') is distinct from 'admin' then raise exception 'dm_not_admin' using errcode = 'P0001'; end if;
  update public.conversation_members set role = 'admin' where conversation_id = p_conv and user_id = p_user and state = 'active' and role <> 'admin';
  if found then perform public.dm_system_message(p_conv, jsonb_build_object('type', 'admin', 'actor', me, 'targets', jsonb_build_array(p_user))); end if;
end $$;

create or replace function public.dm_rename_group(p_conv uuid, p_title text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); t text := btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g'));
begin
  if (select role from public.conversation_members where conversation_id = p_conv and user_id = me and state = 'active') is distinct from 'admin' then raise exception 'dm_not_admin: only group admins can rename the group' using errcode = 'P0001'; end if;
  if t = '' or char_length(t) > 50 then raise exception 'dm_title: give the group a name (up to 50 characters)' using errcode = 'P0001'; end if;
  update public.conversations set title = t where id = p_conv and kind = 'group';
  perform public.dm_system_message(p_conv, jsonb_build_object('type', 'renamed', 'actor', me, 'title', t));
end $$;

create or replace function public.dm_leave(p_conv uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); nxt uuid;
begin
  if (select kind from public.conversations where id = p_conv) is distinct from 'group' or public.dm_member_state(p_conv, me) is distinct from 'active' then raise exception 'dm_not_member' using errcode = 'P0001'; end if;
  perform public.dm_system_message(p_conv, jsonb_build_object('type', 'left', 'actor', me));
  update public.conversation_members set state = 'left', role = 'member', pinned_at = null where conversation_id = p_conv and user_id = me;
  if not exists (select 1 from public.conversation_members where conversation_id = p_conv and state = 'active' and role = 'admin') then
    select user_id into nxt from public.conversation_members where conversation_id = p_conv and state = 'active' order by joined_at, user_id limit 1;
    if nxt is not null then update public.conversation_members set role = 'admin' where conversation_id = p_conv and user_id = nxt; end if;
  end if;
end $$;

create or replace function public.dm_accept(p_conv uuid) returns void
language sql security definer set search_path = '' as $$
  update public.conversation_members set state = 'active', last_read_at = now(), last_delivered_at = now() where conversation_id = p_conv and user_id = auth.uid() and state = 'request';
$$;
create or replace function public.dm_decline(p_conv uuid) returns void
language sql security definer set search_path = '' as $$
  update public.conversation_members set state = 'declined', pinned_at = null where conversation_id = p_conv and user_id = auth.uid() and state = 'request';
$$;
create or replace function public.dm_mark_read(p_conv uuid) returns void
language sql security definer set search_path = '' as $$
  update public.conversation_members set last_read_at = now(), last_delivered_at = now() where conversation_id = p_conv and user_id = auth.uid() and state in ('active', 'request');
$$;
create or replace function public.dm_mark_delivered() returns void
language sql security definer set search_path = '' as $$
  update public.conversation_members m set last_delivered_at = now() from public.conversations c
   where c.id = m.conversation_id and m.user_id = auth.uid() and m.state = 'active' and c.last_message_at > coalesce(m.last_delivered_at, '-infinity');
$$;
create or replace function public.dm_heartbeat() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.social_is_member(auth.uid()) then return; end if;
  insert into public.dm_settings (user_id, who_can_message, last_active_at)
  values (auth.uid(), case when public.dm_is_minor(auth.uid()) then 'friends' else 'everyone' end, now())
  on conflict (user_id) do update set last_active_at = now();
end $$;

-- Members of a chat as the caller may see them: requests that were declined still look pending to the sender, and
-- seen_at is only shared when both people have read receipts on (and never before a request is accepted).
create or replace function public.dm_members(p_conv uuid) returns table (user_id uuid, role text, state text, joined_at timestamptz, seen_at timestamptz, delivered_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, m.role,
         case when m.state = 'declined' and m.user_id <> auth.uid() then 'request' else m.state end,
         m.joined_at,
         case when m.user_id = auth.uid() then m.last_read_at
              when m.state = 'active' and public.dm_receipts(auth.uid()) and public.dm_receipts(m.user_id) and not public.dm_is_restricted(m.user_id, auth.uid()) then m.last_read_at end,
         case when m.user_id = auth.uid() or m.state = 'active' then m.last_delivered_at end
  from public.conversation_members m
  where m.conversation_id = p_conv and public.dm_is_participant(p_conv) and m.state in ('active', 'request', 'declined')
$$;

-- One call for the inbox: my memberships with unread counts, the visible members and the last visible message.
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

-- "Active now": only between people who share a chat, both with activity status on, never across a block.
create or replace function public.dm_presence(p_users uuid[]) returns table (user_id uuid, last_active_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.user_id, s.last_active_at from public.dm_settings s
  where s.user_id = any(p_users) and s.show_activity and public.dm_activity(auth.uid()) and not public.social_is_blocked(auth.uid(), s.user_id)
    and not public.dm_is_restricted(s.user_id, auth.uid()) and not public.acct_hidden(s.user_id)
    and exists (select 1 from public.conversation_members a join public.conversation_members b on a.conversation_id = b.conversation_id
                where a.user_id = auth.uid() and b.user_id = s.user_id and a.state = 'active' and b.state = 'active')
$$;

-- ---------- Row Level Security ----------
alter table public.dm_settings          enable row level security;
alter table public.conversations        enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages             enable row level security;
alter table public.message_reactions    enable row level security;
alter table public.message_hidden       enable row level security;
alter table public.message_reports      enable row level security;
alter table public.push_subscriptions   enable row level security;

do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' and tablename in
    ('dm_settings', 'conversations', 'conversation_members', 'messages', 'message_reactions', 'message_hidden', 'message_reports', 'push_subscriptions')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "dm_settings_select_own" on public.dm_settings for select to authenticated using (user_id = (select auth.uid()));
create policy "dm_settings_insert_own" on public.dm_settings for insert to authenticated with check (user_id = (select auth.uid()) and public.social_is_member((select auth.uid())));
create policy "dm_settings_update_own" on public.dm_settings for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- conversations + members: created and changed only through the dm_* functions above
create policy "conversations_select_member" on public.conversations for select to authenticated using (public.dm_is_participant(id));
create policy "conversation_members_select_own" on public.conversation_members for select to authenticated using (user_id = (select auth.uid()));
create policy "conversation_members_update_own" on public.conversation_members for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "messages_select_member" on public.messages for select to authenticated
  using (public.dm_can_read(conversation_id, created_at) and (removed_at is null or sender_id = (select auth.uid())));
create policy "messages_insert_member" on public.messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and kind <> 'system' and public.dm_member_state(conversation_id, (select auth.uid())) = 'active');
create policy "messages_update_sender" on public.messages for update to authenticated
  using (sender_id = (select auth.uid())) with check (sender_id = (select auth.uid()));

create policy "message_reactions_select_member" on public.message_reactions for select to authenticated
  using (public.dm_can_read_message(message_id) and (user_id = (select auth.uid()) or not public.social_is_blocked((select auth.uid()), user_id)));
create policy "message_reactions_insert_own" on public.message_reactions for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.dm_can_read_message(message_id)
    and coalesce((select public.dm_is_active(x.conversation_id) from public.messages x where x.id = message_id), false)
  );
create policy "message_reactions_update_own" on public.message_reactions for update to authenticated
  using (
    user_id = (select auth.uid())
    and public.dm_can_read_message(message_id)
    and coalesce((select public.dm_is_active(x.conversation_id) from public.messages x where x.id = message_id), false)
  )
  with check (
    user_id = (select auth.uid())
    and public.dm_can_read_message(message_id)
    and coalesce((select public.dm_is_active(x.conversation_id) from public.messages x where x.id = message_id), false)
  );
create policy "message_reactions_delete_own" on public.message_reactions for delete to authenticated
  using (
    user_id = (select auth.uid())
    and public.dm_can_read_message(message_id)
    and coalesce((select public.dm_is_active(x.conversation_id) from public.messages x where x.id = message_id), false)
  );

create policy "message_hidden_select_own" on public.message_hidden for select to authenticated using (user_id = (select auth.uid()));
create policy "message_hidden_insert_own" on public.message_hidden for insert to authenticated with check (user_id = (select auth.uid()) and public.dm_can_read_message(message_id));
create policy "message_hidden_delete_own" on public.message_hidden for delete to authenticated using (user_id = (select auth.uid()));

-- reports: insert only (moderators read them in the dashboard / with the service role)
create policy "message_reports_insert_own" on public.message_reports for insert to authenticated with check (reporter_id = (select auth.uid()));

create policy "push_subscriptions_own" on public.push_subscriptions for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------- grants ----------
revoke all on public.dm_settings, public.conversations, public.conversation_members, public.messages, public.message_reactions,
  public.message_hidden, public.message_reports, public.push_subscriptions from anon;
revoke all on public.dm_settings, public.conversations, public.conversation_members, public.messages, public.message_reactions,
  public.message_hidden, public.message_reports, public.push_subscriptions from authenticated;
grant select, insert on public.dm_settings to authenticated;
grant update (who_can_message, read_receipts, show_activity) on public.dm_settings to authenticated;
grant select on public.conversations to authenticated;
grant select on public.conversation_members to authenticated;
grant update (last_read_at, last_delivered_at, muted_until, archived, pinned_at, cleared_at) on public.conversation_members to authenticated;
grant select, insert on public.messages to authenticated;
grant update (body, deleted_at) on public.messages to authenticated;
grant select, insert, delete on public.message_reactions, public.message_hidden to authenticated;
grant update (message_id, user_id, kind) on public.message_reactions to authenticated;
grant insert on public.message_reports to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

revoke execute on function public.dm_can_message(uuid), public.dm_open_direct(uuid), public.dm_create_group(text, uuid[]), public.dm_add_members(uuid, uuid[]),
  public.dm_remove_member(uuid, uuid), public.dm_set_admin(uuid, uuid), public.dm_rename_group(uuid, text), public.dm_leave(uuid), public.dm_accept(uuid),
  public.dm_decline(uuid), public.dm_mark_read(uuid), public.dm_mark_delivered(), public.dm_heartbeat(), public.dm_members(uuid), public.dm_inbox(),
  public.dm_presence(uuid[]), public.dm_system_message(uuid, jsonb), public.dm_check(uuid, uuid), public.dm_check_add(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.dm_can_message(uuid), public.dm_open_direct(uuid), public.dm_create_group(text, uuid[]), public.dm_add_members(uuid, uuid[]),
  public.dm_remove_member(uuid, uuid), public.dm_set_admin(uuid, uuid), public.dm_rename_group(uuid, text), public.dm_leave(uuid), public.dm_accept(uuid),
  public.dm_decline(uuid), public.dm_mark_read(uuid), public.dm_mark_delivered(), public.dm_heartbeat(), public.dm_members(uuid), public.dm_inbox(),
  public.dm_presence(uuid[]) to authenticated;
revoke execute on function public.dm_system_message(uuid, jsonb), public.dm_check(uuid, uuid), public.dm_check_add(uuid, uuid, uuid[]) from authenticated;
-- settings lookups are only used inside the functions above (never let clients read someone else's settings)
revoke execute on function public.dm_who(uuid), public.dm_receipts(uuid), public.dm_activity(uuid), public.dm_is_minor(uuid), public.dm_is_fof(uuid, uuid), public.dm_minor_block(uuid, uuid) from public, anon, authenticated;

-- ---------- Realtime ----------
-- New messages, edits/unsends, reactions and my membership changes stream to the app (Realtime applies the RLS above).
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['messages', 'message_reactions', 'conversation_members'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
-- Typing indicators + "seen" pings use Realtime Broadcast on private channels named dm:<conversation id>; only active members may join.
do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists "dm_broadcast_read" on realtime.messages';
    execute 'drop policy if exists "dm_broadcast_write" on realtime.messages';
    execute $p$create policy "dm_broadcast_read" on realtime.messages for select to authenticated using (public.dm_topic_ok(realtime.topic()))$p$;
    execute $p$create policy "dm_broadcast_write" on realtime.messages for insert to authenticated with check (public.dm_topic_ok(realtime.topic()))$p$;
  end if;
end $$;

-- ---------- Storage: message-media bucket (photos + videos sent in chats) ----------
-- Private. Path: <conversation id>/<sender id>/<message id>.<ext>. Readable only by members who can read the message that uses it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('message-media', 'message-media', false, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm', 'audio/mp4', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/aac', 'audio/wav'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "message_media_select" on storage.objects;
drop policy if exists "message_media_insert_member" on storage.objects;
drop policy if exists "message_media_delete_own" on storage.objects;
create policy "message_media_select" on storage.objects for select to authenticated
  using (bucket_id = 'message-media' and public.dm_can_read_object(name));
create policy "message_media_insert_member" on storage.objects for insert to authenticated
  with check (bucket_id = 'message-media' and (storage.foldername(name))[2] = (select auth.uid())::text
              and public.dm_is_active(public.dm_uuid_or_null((storage.foldername(name))[1])));
create policy "message_media_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'message-media' and (storage.foldername(name))[2] = (select auth.uid())::text);

-- Check: every Messages table should show rowsecurity = true, and the bucket must be private
select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename in
  ('dm_settings', 'conversations', 'conversation_members', 'messages', 'message_reactions', 'message_hidden', 'message_reports', 'push_subscriptions');
select id, public, file_size_limit from storage.buckets where id = 'message-media';


-- =====================================================================================================================
-- CALLS (voice + video calls inside Messages)
-- Safe to re-run. Audio/video never touch this database: they go peer to peer between browsers (WebRTC, encrypted
-- with DTLS-SRTP), through a TURN relay only when a network needs one. This section stores who called whom and when
-- (call history + the call card in the chat), decides who is ALLOWED to call (same people who can message you; never
-- message requests or blocked accounts; under-18s only friends; "Who can call me"; Do not disturb), and authorizes
-- the private Realtime channel `call:<id>` the browsers use to exchange connection details (signaling).
-- =====================================================================================================================

-- ---------- settings (added to the Messages settings row) ----------
alter table public.dm_settings add column if not exists who_can_call text not null default 'everyone';   -- everyone (people you chat with) | friends | none
alter table public.dm_settings add column if not exists dnd_until timestamptz;                             -- Do not disturb until (calls don't ring; callers just see "No answer")
alter table public.dm_settings drop constraint if exists dm_settings_call_chk;
alter table public.dm_settings add constraint dm_settings_call_chk check (who_can_call in ('everyone', 'friends', 'none'));

-- ---------- tables ----------
create table if not exists public.calls (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  caller_id        uuid references public.social_profiles (id) on delete set null,
  kind             text not null default 'voice',          -- voice | video (how it started; people can switch on cameras later)
  status           text not null default 'ringing',        -- ringing | active | ended | missed | declined | canceled | busy | failed
  is_group         boolean not null default false,
  created_at       timestamptz not null default now(),
  answered_at      timestamptz,
  ended_at         timestamptz,
  end_reason       text,
  logged           boolean not null default false          -- the call card has been posted into the chat
);
alter table public.calls drop constraint if exists calls_kind_chk;
alter table public.calls add constraint calls_kind_chk check (kind in ('voice', 'video'));
alter table public.calls drop constraint if exists calls_status_chk;
alter table public.calls add constraint calls_status_chk check (status in ('ringing', 'active', 'ended', 'missed', 'declined', 'canceled', 'busy', 'unavailable', 'failed'));
create index if not exists calls_conversation_idx on public.calls (conversation_id, created_at desc);
create index if not exists calls_live_idx on public.calls (conversation_id) where status in ('ringing', 'active');
create index if not exists calls_caller_idx on public.calls (caller_id, created_at desc);

create table if not exists public.call_participants (
  call_id          uuid not null references public.calls (id) on delete cascade,
  user_id          uuid not null references public.social_profiles (id) on delete cascade,
  state            text not null default 'ringing',        -- ringing | joined | left | declined | missed | busy
  quiet            boolean not null default false,         -- Do not disturb was on: never rings, and nobody else can tell (not readable by the app)
  invited_at       timestamptz not null default now(),
  joined_at        timestamptz,
  left_at          timestamptz,
  last_seen_at     timestamptz not null default now(),     -- heartbeat while ringing / in the call
  hidden           boolean not null default false,         -- removed from my Calls tab
  primary key (call_id, user_id)
);
alter table public.call_participants drop constraint if exists call_participants_state_chk;
alter table public.call_participants add constraint call_participants_state_chk check (state in ('ringing', 'joined', 'left', 'declined', 'missed', 'busy', 'unavailable'));
create index if not exists call_participants_user_idx on public.call_participants (user_id, state);

-- ---------- helpers (SECURITY DEFINER, not callable from the app) ----------
create or replace function public.call_who(u uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when public.dm_is_minor(u) and w = 'everyone' then 'friends' else w end
    from (select coalesce((select s.who_can_call from public.dm_settings s where s.user_id = u),
                          case when public.dm_is_minor(u) then 'friends' else 'everyone' end) as w) x
$$;
create or replace function public.call_dnd(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.dnd_until > now() from public.dm_settings s where s.user_id = u), false)
$$;
-- May `me` ring `other`? 'ok' or an error code. Mirrors pairCallCheck() in src/lib/calls.ts. Blocks are never revealed.
-- Under-18 safety (stricter than messages): anyone under 18 only calls / is called by friends.
create or replace function public.call_check(me uuid, other uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare fr boolean; who text;
begin
  if me = other then return 'call_self'; end if;
  if not public.social_is_member(other) or public.social_is_blocked(me, other) or public.acct_hidden(other) or public.dm_is_restricted(other, me) then return 'call_unavailable'; end if;
  if public.acct_hidden(me) or public.acct_msg_restricted(me) then return 'call_restricted'; end if;
  fr := public.social_are_friends(me, other);
  if not fr and (public.dm_is_minor(me) or public.dm_is_minor(other)) then return 'call_minor'; end if;
  who := public.call_who(other);
  if who = 'none' then return 'call_no_one'; end if;
  if who = 'friends' and not fr then return 'call_friends_only'; end if;
  return 'ok';
end $$;
create or replace function public.call_my_state(c uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.state from public.call_participants p where p.call_id = c and p.user_id = auth.uid()
$$;
create or replace function public.call_is_participant(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.call_participants p where p.call_id = c and p.user_id = auth.uid())
$$;
-- Is `u` in another live call right now?
create or replace function public.call_busy(u uuid, except_call uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.call_participants p join public.calls c on c.id = p.call_id
                 where p.user_id = u and p.state = 'joined' and c.status in ('ringing', 'active')
                   and c.id is distinct from except_call and p.last_seen_at > now() - interval '90 seconds')
$$;
-- Post the call card into the chat, once.
create or replace function public.call_log(cid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.calls; dur integer; ppl integer;
begin
  update public.calls set logged = true where id = cid and not logged returning * into c;
  if not found then return; end if;
  dur := case when c.answered_at is not null and c.ended_at is not null then greatest(1, round(extract(epoch from (c.ended_at - c.answered_at)))::integer) end;
  select count(*) into ppl from public.call_participants p where p.call_id = cid and p.joined_at is not null;
  perform public.dm_system_message(c.conversation_id, jsonb_build_object('type', 'call', 'actor', c.caller_id, 'call',
    jsonb_strip_nulls(jsonb_build_object('id', c.id, 'kind', c.kind, 'status', c.status, 'durationSec', dur, 'people', case when c.is_group then ppl end))));
end $$;
-- Finish a call: final status, everyone still ringing → missed, everyone in it → left, then the chat card.
create or replace function public.call_finish(cid uuid, st text, reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.calls set status = st, ended_at = now(), end_reason = coalesce(reason, end_reason) where id = cid and status in ('ringing', 'active');
  if not found then return; end if;
  update public.call_participants set state = 'missed' where call_id = cid and state = 'ringing';
  update public.call_participants set state = 'left', left_at = now() where call_id = cid and state = 'joined';
  perform public.call_log(cid);
end $$;
-- Tidy my calls that nobody closed (app killed, phone died): ringing > 60 s → missed; no heartbeat for 90 s → ended.
create or replace function public.call_cleanup() returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select c.id, c.status, c.answered_at from public.calls c join public.call_participants p on p.call_id = c.id and p.user_id = auth.uid()
           where c.status in ('ringing', 'active') loop
    if r.status = 'ringing' and exists (select 1 from public.calls c where c.id = r.id and c.created_at < now() - interval '60 seconds') then
      perform public.call_finish(r.id, 'missed', 'timeout');
    elsif r.status = 'active' then
      update public.call_participants set state = 'missed' where call_id = r.id and state = 'ringing' and invited_at < now() - interval '60 seconds';
      update public.call_participants set state = 'left', left_at = now() where call_id = r.id and state = 'joined' and last_seen_at < now() - interval '90 seconds';
      if (select count(*) from public.call_participants p where p.call_id = r.id and p.state = 'joined') < 2
         and not exists (select 1 from public.call_participants p where p.call_id = r.id and p.state = 'ringing') then
        perform public.call_finish(r.id, 'ended', 'stale');
      end if;
    end if;
  end loop;
end $$;
-- Realtime: may the signed-in user use the private channel `call:<id>`? Only people who have joined that live call.
create or replace function public.call_topic_ok(topic text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare c uuid;
begin
  if topic is null or topic not like 'call:%' then return false; end if;
  begin c := substr(topic, 6)::uuid; exception when others then return false; end;
  return exists (select 1 from public.call_participants p join public.calls x on x.id = p.call_id
                 where p.call_id = c and p.user_id = auth.uid() and p.state = 'joined' and x.status in ('ringing', 'active'));
end $$;

-- ---------- RPCs ----------
-- Start (or join) a call in a chat. Returns {id, status: ringing | busy | join, ringing: [user ids being rung]}.
create or replace function public.call_start(p_conv uuid, p_kind text default 'voice') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); k text; mystate text; cid uuid; ex public.calls; u uuid; ust text; chk text; st text; ring uuid[] := '{}'; n integer := 0; n_busy integer := 0;
begin
  if me is null or not public.social_is_member(me) then raise exception 'call_not_member: sign in first' using errcode = 'P0001'; end if;
  if exists (select 1 from public.social_bans b where b.user_id = me) then raise exception 'banned' using errcode = 'P0001'; end if;
  if p_kind not in ('voice', 'video') then raise exception 'call_invalid: kind' using errcode = 'P0001'; end if;
  mystate := public.dm_member_state(p_conv, me);
  if mystate = 'request' then raise exception 'call_request: accept the message request before calling' using errcode = 'P0001'; end if;
  if mystate is distinct from 'active' then raise exception 'call_not_member: you are not in this chat' using errcode = 'P0001'; end if;
  select c.kind into k from public.conversations c where c.id = p_conv;
  perform public.call_cleanup();
  if public.call_busy(me) then raise exception 'call_busy: you are already on a call' using errcode = 'P0001'; end if;
  -- a call is already going on in this chat (or they called me at the same moment): join it
  select * into ex from public.calls c where c.conversation_id = p_conv and c.status in ('ringing', 'active') order by c.created_at desc limit 1;
  if found and ex.created_at > now() - interval '60 seconds' or found and ex.status = 'active' then
    if public.call_my_state(ex.id) is null then
      if (select count(*) from public.call_participants p where p.call_id = ex.id and p.state = 'joined') >= 4 then raise exception 'call_full: calls can have up to 4 people' using errcode = 'P0001'; end if;
      insert into public.call_participants (call_id, user_id, state) values (ex.id, me, 'ringing');
    end if;
    perform public.call_answer(ex.id);
    return jsonb_build_object('id', ex.id, 'status', 'join', 'ringing', '[]'::jsonb);
  end if;
  perform public.social_rate_check((select count(*) from public.calls c where c.caller_id = me and c.created_at > now() - interval '1 hour'), 30, 'calls an hour');
  if k = 'direct' then
    select m.user_id, m.state into u, ust from public.conversation_members m where m.conversation_id = p_conv and m.user_id <> me limit 1;
    if u is null then raise exception 'call_empty: there is no one else in this chat' using errcode = 'P0001'; end if;
    if ust in ('request', 'declined') then raise exception 'call_request_out: you can call once they accept your message request' using errcode = 'P0001'; end if;
    if ust is distinct from 'active' then raise exception 'call_empty: there is no one else in this chat' using errcode = 'P0001'; end if;
    chk := public.call_check(me, u);
    if chk <> 'ok' then raise exception '%: not allowed', chk using errcode = 'P0001'; end if;
  end if;
  insert into public.calls (conversation_id, caller_id, kind, is_group) values (p_conv, me, p_kind, k = 'group') returning id into cid;
  insert into public.call_participants (call_id, user_id, state, joined_at) values (cid, me, 'joined', now());
  for u in select m.user_id from public.conversation_members m where m.conversation_id = p_conv and m.user_id <> me and m.state = 'active' order by m.joined_at limit 32 loop
    if k = 'group' and public.call_check(me, u) <> 'ok' then continue; end if;
    st := case when public.call_busy(u) then 'busy' else 'ringing' end;
    -- Do not disturb: recorded as ringing so the caller just hears it ring out ("No answer"); it never rings on their side
    insert into public.call_participants (call_id, user_id, state, quiet) values (cid, u, st, public.call_dnd(u));
    n := n + 1;
    if st = 'busy' then n_busy := n_busy + 1; else ring := ring || u; end if;
  end loop;
  if n = 0 then raise exception 'call_no_one: no one in this group can take a call from you right now' using errcode = 'P0001'; end if;
  if n_busy = n then
    perform public.call_finish(cid, 'busy', 'busy');
    return jsonb_build_object('id', cid, 'status', 'busy', 'ringing', '[]'::jsonb);
  end if;
  return jsonb_build_object('id', cid, 'status', 'ringing', 'ringing', to_jsonb(ring));
end $$;

create or replace function public.call_answer(p_call uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); c public.calls; u uuid;
begin
  select * into c from public.calls x where x.id = p_call;
  if not found or public.call_my_state(p_call) is null then raise exception 'call_not_found' using errcode = 'P0001'; end if;
  if c.status not in ('ringing', 'active') then raise exception 'call_ended: this call has ended' using errcode = 'P0001'; end if;
  if public.dm_member_state(c.conversation_id, me) is distinct from 'active' then raise exception 'call_not_member: you are not in this chat' using errcode = 'P0001'; end if;
  if exists (select 1 from public.social_bans b where b.user_id = me) then raise exception 'banned' using errcode = 'P0001'; end if;
  if public.call_my_state(p_call) = 'joined' then
    update public.call_participants set last_seen_at = now() where call_id = p_call and user_id = me;
    return;
  end if;
  if (select count(*) from public.call_participants p where p.call_id = p_call and p.state = 'joined') >= 4 then raise exception 'call_full: calls can have up to 4 people' using errcode = 'P0001'; end if;
  for u in select p.user_id from public.call_participants p where p.call_id = p_call and p.state = 'joined' and p.user_id <> me loop
    if public.social_is_blocked(me, u) then raise exception 'call_unavailable: you can''t join this call' using errcode = 'P0001'; end if;
    if (public.dm_is_minor(me) or public.dm_is_minor(u)) and not public.social_are_friends(me, u) then raise exception 'call_minor: under-18s can only be in calls with friends' using errcode = 'P0001'; end if;
  end loop;
  update public.call_participants set state = 'joined', joined_at = coalesce(joined_at, now()), last_seen_at = now(), quiet = false where call_id = p_call and user_id = me;
  update public.calls set status = 'active', answered_at = coalesce(answered_at, now()) where id = p_call;
end $$;

create or replace function public.call_decline(p_call uuid, p_busy boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); c public.calls;
begin
  select * into c from public.calls x where x.id = p_call;
  if not found or public.call_my_state(p_call) is distinct from 'ringing' then return; end if;
  update public.call_participants set state = case when p_busy then 'busy' else 'declined' end, left_at = now() where call_id = p_call and user_id = me;
  if c.status = 'ringing' and not exists (select 1 from public.call_participants p where p.call_id = p_call and p.state = 'ringing') then
    -- 1:1: they declined. Group: everybody said no.
    perform public.call_finish(p_call, case when p_busy and not c.is_group then 'busy' else 'declined' end, 'declined');
  end if;
end $$;

create or replace function public.call_leave(p_call uuid, p_reason text default 'hangup') returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); c public.calls; mine text;
begin
  select * into c from public.calls x where x.id = p_call;
  mine := public.call_my_state(p_call);
  if not found or mine is null or c.status not in ('ringing', 'active') then return; end if;
  if mine = 'ringing' then perform public.call_decline(p_call); return; end if;
  update public.call_participants set state = 'left', left_at = now() where call_id = p_call and user_id = me and state = 'joined';
  if c.answered_at is null then
    -- nobody picked up: the caller gave up (or it rang out / couldn't connect)
    if c.caller_id = me then
      perform public.call_finish(p_call, case p_reason when 'timeout' then 'missed' when 'failed' then 'failed' else 'canceled' end, p_reason);
    end if;
  elsif (select count(*) from public.call_participants p where p.call_id = p_call and p.state = 'joined') < 2 then
    perform public.call_finish(p_call, 'ended', p_reason);
  end if;
end $$;

-- Every few seconds while ringing / in a call. Returns the call status; ends it if someone got blocked or a teen
-- safety rule no longer holds (e.g. unfriended mid-call).
create or replace function public.call_heartbeat(p_call uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); s text; u uuid;
begin
  if public.call_my_state(p_call) is null then return null; end if;
  update public.call_participants set last_seen_at = now() where call_id = p_call and user_id = me;
  if public.call_my_state(p_call) = 'joined' then
    for u in select p.user_id from public.call_participants p where p.call_id = p_call and p.state = 'joined' and p.user_id <> me loop
      if public.social_is_blocked(me, u) or ((public.dm_is_minor(me) or public.dm_is_minor(u)) and not public.social_are_friends(me, u)) then
        perform public.call_finish(p_call, 'ended', 'blocked');
        exit;
      end if;
    end loop;
  end if;
  perform public.call_cleanup();
  select c.status into s from public.calls c where c.id = p_call;
  return s;
end $$;

-- Calls ringing for me right now (Do not disturb ones never show up).
create or replace function public.call_incoming() returns table (call_id uuid, conversation_id uuid, caller_id uuid, kind text, created_at timestamptz, is_group boolean)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.call_cleanup();
  return query
    select c.id, c.conversation_id, c.caller_id, c.kind, c.created_at, c.is_group
      from public.call_participants p join public.calls c on c.id = p.call_id
     where p.user_id = auth.uid() and p.state = 'ringing' and not p.quiet and c.status in ('ringing', 'active')
       and p.invited_at > now() - interval '60 seconds' and public.dm_member_state(c.conversation_id, auth.uid()) = 'active'
       and not public.call_dnd(auth.uid())
     order by c.created_at desc limit 5;
end $$;

-- My call history (Calls tab). Status is from my point of view (a group call I didn't pick up is "missed" for me).
create or replace function public.call_history(p_limit integer default 60) returns table (
  call_id uuid, conversation_id uuid, kind text, status text, caller_id uuid, created_at timestamptz, answered_at timestamptz, ended_at timestamptz,
  peers uuid[], is_group boolean, title text)
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  perform public.call_cleanup();
  return query
    select c.id, c.conversation_id, c.kind,
           case when c.caller_id is distinct from me and p.quiet then 'unavailable'
                when c.caller_id is distinct from me and p.state in ('missed', 'ringing') then (case when c.status = 'canceled' then 'canceled' else 'missed' end)
                when c.caller_id is distinct from me and p.state = 'declined' then 'declined'
                when c.caller_id is distinct from me and p.state = 'busy' then 'busy'
                else c.status end,
           c.caller_id, c.created_at,
           case when p.joined_at is not null then c.answered_at end,
           case when p.joined_at is not null then coalesce(p.left_at, c.ended_at) end,
           array(select q.user_id from public.call_participants q where q.call_id = c.id and q.user_id <> me and not public.social_is_blocked(me, q.user_id)),
           c.is_group, case when c.is_group then v.title end
      from public.call_participants p join public.calls c on c.id = p.call_id join public.conversations v on v.id = c.conversation_id
     where p.user_id = me and not p.hidden and c.status not in ('ringing', 'active')
     order by c.created_at desc
     limit least(greatest(coalesce(p_limit, 60), 1), 200);
end $$;

create or replace function public.call_hide(p_call uuid) returns void
language sql security definer set search_path = '' as $$
  update public.call_participants set hidden = true where call_id = p_call and user_id = auth.uid()
$$;

-- ---------- RLS ----------
alter table public.calls             enable row level security;
alter table public.call_participants enable row level security;
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' and tablename in ('calls', 'call_participants') loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;
-- read-only for the people in the call; every change goes through the call_* functions above
create policy "calls_select_participant" on public.calls for select to authenticated using (public.call_is_participant(id));
create policy "call_participants_select_participant" on public.call_participants for select to authenticated using (public.call_is_participant(call_id));

-- ---------- grants ----------
revoke all on public.calls, public.call_participants from anon, authenticated;
grant select on public.calls to authenticated;
-- `quiet` (Do not disturb), `hidden` and `last_seen_at` stay private: not even readable by the other people in the call
grant select (call_id, user_id, state, invited_at, joined_at, left_at) on public.call_participants to authenticated;
grant update (who_can_call, dnd_until) on public.dm_settings to authenticated;

revoke execute on function public.call_start(uuid, text), public.call_answer(uuid), public.call_decline(uuid, boolean), public.call_leave(uuid, text),
  public.call_heartbeat(uuid), public.call_incoming(), public.call_history(integer), public.call_hide(uuid) from public, anon;
grant execute on function public.call_start(uuid, text), public.call_answer(uuid), public.call_decline(uuid, boolean), public.call_leave(uuid, text),
  public.call_heartbeat(uuid), public.call_incoming(), public.call_history(integer), public.call_hide(uuid) to authenticated;
revoke execute on function public.call_who(uuid), public.call_dnd(uuid), public.call_check(uuid, uuid), public.call_busy(uuid, uuid), public.call_log(uuid),
  public.call_finish(uuid, text, text), public.call_cleanup() from public, anon, authenticated;
-- used inside RLS policies / Realtime authorization: callable, but they only answer about the signed-in user
revoke execute on function public.call_my_state(uuid), public.call_is_participant(uuid), public.call_topic_ok(text) from public, anon;
grant execute on function public.call_my_state(uuid), public.call_is_participant(uuid), public.call_topic_ok(text) to authenticated;

-- ---------- Realtime ----------
-- Ringing + call status changes stream to the app (RLS above applies), and the private Broadcast channel
-- `call:<id>` (offers / answers / ICE candidates between the browsers) is limited to people who joined that call.
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['calls', 'call_participants'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists "call_broadcast_read" on realtime.messages';
    execute 'drop policy if exists "call_broadcast_write" on realtime.messages';
    execute $p$create policy "call_broadcast_read" on realtime.messages for select to authenticated using (public.call_topic_ok(realtime.topic()))$p$;
    execute $p$create policy "call_broadcast_write" on realtime.messages for insert to authenticated with check (public.call_topic_ok(realtime.topic()))$p$;
  end if;
end $$;

-- Check: both call tables should show rowsecurity = true
select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename in ('calls', 'call_participants');

-- =====================================================================================================================
-- SHARED ACTIVITIES (Record › Save / Share): the public copy of an activity behind a share link /hybrd/a?id=<uuid>.
-- The app writes ONLY the privacy-trimmed payload here (start/end hidden by a random distance, privacy zones removed,
-- or no map at all) — the full route stays in the owner's private `workouts` / `gps_routes` rows.
-- Who can read:  owner · friends (visibility 'friends') · anyone incl. signed-out (visibility 'public', never minors)
-- Blocked people never see each other's activities. Re-runnable.
-- =====================================================================================================================
create table if not exists public.shared_activities (
  id          uuid primary key,                          -- random share id from the app (not the workout id)
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  workout_id  text not null,
  visibility  text not null default 'friends',
  data        jsonb not null,                            -- PublicActivity (src/lib/share.ts), already privacy-trimmed
  image_path  text,                                      -- activity-images bucket: <user_id>/<id>.png
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.shared_activities drop constraint if exists shared_activities_vis_chk;
alter table public.shared_activities add constraint shared_activities_vis_chk check (visibility in ('friends', 'public'));
alter table public.shared_activities drop constraint if exists shared_activities_data_chk;
alter table public.shared_activities add constraint shared_activities_data_chk check (jsonb_typeof(data) = 'object' and coalesce(data->>'v', '') = '1' and octet_length(data::text) <= 524288);
alter table public.shared_activities drop constraint if exists shared_activities_img_chk;
alter table public.shared_activities add constraint shared_activities_img_chk check (image_path is null or image_path = user_id::text || '/' || id::text || '.png');
create unique index if not exists shared_activities_workout_key on public.shared_activities (user_id, workout_id);
create index if not exists shared_activities_user_idx on public.shared_activities (user_id, created_at desc);
alter table public.shared_activities add column if not exists removed_at timestamptz;   -- moderator removal (v1.6)
alter table public.shared_activities enable row level security;
revoke all on public.shared_activities from anon;
grant select, insert, update, delete on public.shared_activities to authenticated;

-- Can the current viewer (signed in or not) see an activity by `owner` shared to `vis`?
create or replace function public.activity_can_view(owner uuid, vis text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when owner is null then false
    when owner = auth.uid() then true
    when auth.uid() is not null and public.social_is_blocked(auth.uid(), owner) then false
    when exists (select 1 from public.social_bans b where b.user_id = owner) then false
    when public.acct_hidden(owner) then false
    when vis = 'public' then not public.dm_is_minor(owner)
    when vis = 'friends' then auth.uid() is not null and public.social_are_friends(auth.uid(), owner)
    else false
  end
$$;
create or replace function public.activity_can_view_object(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.shared_activities a where a.image_path = p_name and a.removed_at is null and public.activity_can_view(a.user_id, a.visibility))
$$;

drop policy if exists "shared_activities_select" on public.shared_activities;
drop policy if exists "shared_activities_insert" on public.shared_activities;
drop policy if exists "shared_activities_update" on public.shared_activities;
drop policy if exists "shared_activities_delete" on public.shared_activities;
create policy "shared_activities_select" on public.shared_activities for select to authenticated
  using (public.activity_can_view(user_id, visibility) and (removed_at is null or user_id = (select auth.uid())));
create policy "shared_activities_insert" on public.shared_activities for insert to authenticated with check (user_id = (select auth.uid()));
create policy "shared_activities_update" on public.shared_activities for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "shared_activities_delete" on public.shared_activities for delete to authenticated using (user_id = (select auth.uid()));

-- Server-side rules: a public profile is required (that's where the 13+ age gate lives), under-18s can't share
-- publicly, banned accounts can't share, owner and creation time can't be changed, max 100 new shares a day.
create or replace function public.shared_activities_before() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.user_id is distinct from auth.uid() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
    perform public.social_rate_check((select count(*) from public.shared_activities a where a.user_id = new.user_id and a.created_at > now() - interval '1 day'), 100, 'shared activities per day');
    new.created_at := now(); new.removed_at := null;
  else
    new.user_id := old.user_id; new.created_at := old.created_at; new.id := old.id;
    if coalesce(current_setting('hybrd.mod', true), '') <> '1' then new.removed_at := old.removed_at; end if;
  end if;
  if coalesce(current_setting('hybrd.mod', true), '') <> '1' and (public.acct_paused(new.user_id) or public.acct_suspended(new.user_id)) then
    raise exception 'acct_paused: resume your account to share activities' using errcode = 'P0001';
  end if;
  if not public.social_is_member(new.user_id) then raise exception 'not_member' using errcode = 'P0001'; end if;
  if exists (select 1 from public.social_bans b where b.user_id = new.user_id) then raise exception 'banned' using errcode = 'P0001'; end if;
  if new.visibility = 'public' and public.dm_is_minor(new.user_id) then raise exception 'minor_public' using errcode = 'P0001'; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists shared_activities_before on public.shared_activities;
create trigger shared_activities_before before insert or update on public.shared_activities for each row execute function public.shared_activities_before();

-- If someone turns 18-or-under rules on (profile becomes minor), their public shares fall back to friends.
create or replace function public.shared_activities_minor_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.is_minor and not coalesce(old.is_minor, false) then
    update public.shared_activities set visibility = 'friends' where user_id = new.id and visibility = 'public';
  end if;
  return new;
end $$;
drop trigger if exists social_profiles_shared_minor on public.social_profiles;
create trigger social_profiles_shared_minor after update on public.social_profiles for each row execute function public.shared_activities_minor_sync();

-- The share page (/hybrd/a?id=…) reads one activity through this function, also when signed out.
-- Returns null when the viewer may not see it (private, friends-only, blocked, minor, deleted) — no difference
-- between "doesn't exist" and "not allowed", so share ids can't be probed.
create or replace function public.activity_public(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'data', a.data, 'visibility', a.visibility, 'image_path', a.image_path, 'created_at', a.created_at, 'updated_at', a.updated_at,
    'mine', a.user_id = auth.uid(),
    'author', case when p.id is null then null else jsonb_build_object('display_name', p.display_name,
      'username', case when p.privacy = 'public' or a.user_id = auth.uid() or (auth.uid() is not null and public.social_are_friends(auth.uid(), a.user_id)) then p.username end) end)
  from public.shared_activities a left join public.social_profiles p on p.id = a.user_id
  where a.id = p_id and public.activity_can_view(a.user_id, a.visibility) and (a.removed_at is null or a.user_id = auth.uid())
$$;
revoke execute on function public.activity_public(uuid) from public;
grant execute on function public.activity_public(uuid) to anon, authenticated;
revoke execute on function public.activity_can_view(uuid, text), public.activity_can_view_object(text) from public;
grant execute on function public.activity_can_view(uuid, text), public.activity_can_view_object(text) to anon, authenticated;

-- ---------- Storage: share images (PNG made in the app from the trimmed route) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('activity-images', 'activity-images', false, 5242880, array['image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "activity_images_select" on storage.objects;
drop policy if exists "activity_images_insert_own" on storage.objects;
drop policy if exists "activity_images_update_own" on storage.objects;
drop policy if exists "activity_images_delete_own" on storage.objects;
create policy "activity_images_select" on storage.objects for select to anon, authenticated
  using (bucket_id = 'activity-images' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.activity_can_view_object(name)));
create policy "activity_images_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'activity-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "activity_images_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'activity-images' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'activity-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "activity_images_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'activity-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Check: shared_activities should show rowsecurity = true, and the bucket public = false
select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename = 'shared_activities';
select id, public from storage.buckets where id = 'activity-images';

-- =====================================================================================================================
-- SAFETY (v1.6, added 26 Nov 2026 — safe to re-run; SETUP.md §15): report people and content, restrict, take time off,
-- delete your account with 30 days to reopen, moderator decisions, appeals and the moderation queue.
-- Tables account_state, moderation_actions, appeals (top of the social section) and dm_restricts (messages section)
-- are created earlier because the visibility helpers use them.
--   * Nobody can make themselves a moderator: profiles.is_moderator is frozen for app users (trigger below) and every
--     moderator RPC checks it on the server. The /moderation route in the app is only a view of these RPCs.
--   * Reporters stay anonymous: the reported person never sees reports, and decisions they see carry no reporter.
--   * Every moderator action is written to moderation_actions (audit log; moderators can read it, nobody can edit it).
-- =====================================================================================================================

-- ---------- guards ----------
-- profiles.is_moderator can only be changed from the SQL editor / service role, never by the app.
create or replace function public.profiles_protect_moderator() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then new.is_moderator := false; else new.is_moderator := old.is_moderator; end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_protect_moderator on public.profiles;
create trigger profiles_protect_moderator before insert or update on public.profiles for each row execute function public.profiles_protect_moderator();

-- Paused or suspended accounts can't publish (posts, stories, comments). Removal flags can't be set by the author.
create or replace function public.safety_publish_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.acct_suspended(new.author_id) then raise exception 'acct_suspended: your account is suspended' using errcode = 'P0001'; end if;
  if public.acct_paused(new.author_id) then raise exception 'acct_paused: resume your account to post' using errcode = 'P0001'; end if;
  new.removed_at := null;
  return new;
end $$;
drop trigger if exists safety_publish_guard on public.posts;
create trigger safety_publish_guard before insert on public.posts for each row execute function public.safety_publish_guard();
drop trigger if exists safety_publish_guard on public.stories;
create trigger safety_publish_guard before insert on public.stories for each row execute function public.safety_publish_guard();
drop trigger if exists safety_publish_guard on public.comments;
create trigger safety_publish_guard before insert on public.comments for each row execute function public.safety_publish_guard();

-- Notifications stop while either side is paused, deactivated or suspended.
create or replace function public.notifications_safety() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.acct_hidden(new.user_id) or public.acct_hidden(new.actor_id) then return null; end if;
  return new;
end $$;
drop trigger if exists notifications_safety on public.notifications;
create trigger notifications_safety before insert on public.notifications for each row execute function public.notifications_safety();

-- ---------- Row Level Security ----------
alter table public.account_state      enable row level security;
alter table public.moderation_actions enable row level security;
alter table public.appeals            enable row level security;
alter table public.dm_restricts       enable row level security;
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' and tablename in ('account_state', 'moderation_actions', 'appeals', 'dm_restricts') loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;
-- account_state: read your own row; changes only through account_* RPCs
create policy "account_state_select_own" on public.account_state for select to authenticated using (user_id = (select auth.uid()));
-- moderation_actions: moderators only (people see their own decisions through account_status())
create policy "moderation_actions_select_mod" on public.moderation_actions for select to authenticated using (public.is_moderator());
-- appeals: your own, or moderators; created / decided only through RPCs
create policy "appeals_select_own_or_mod" on public.appeals for select to authenticated using (user_id = (select auth.uid()) or public.is_moderator());
-- restricts: your own list
create policy "dm_restricts_select_own" on public.dm_restricts for select to authenticated using (user_id = (select auth.uid()));
create policy "dm_restricts_insert_own" on public.dm_restricts for insert to authenticated
  with check (user_id = (select auth.uid()) and public.social_is_member((select auth.uid())) and public.social_is_member(restricted_id));
create policy "dm_restricts_delete_own" on public.dm_restricts for delete to authenticated using (user_id = (select auth.uid()));
-- moderators can read every report (the queue); reporters keep reading their own
drop policy if exists "reports_select_mod" on public.reports;
create policy "reports_select_mod" on public.reports for select to authenticated using (public.is_moderator());
drop policy if exists "message_reports_select_mod" on public.message_reports;
create policy "message_reports_select_mod" on public.message_reports for select to authenticated using (public.is_moderator());

revoke all on public.account_state, public.moderation_actions, public.appeals, public.dm_restricts from anon;
revoke all on public.account_state, public.moderation_actions, public.appeals, public.dm_restricts from authenticated;
grant select on public.account_state, public.moderation_actions, public.appeals to authenticated;
grant select, insert, delete on public.dm_restricts to authenticated;

-- ---------- reporter: my reports ----------
create or replace function public.safety_my_reports() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]'::jsonb) from (
    select jsonb_build_object('id', r.id, 'store', 'social', 'target_type', r.target_type, 'target_id', r.target_id, 'reason', r.reason, 'details', r.details,
             'status', r.status, 'created_at', r.created_at, 'reviewed_at', r.reviewed_at,
             'target_name', (select '@' || p.username from public.social_profiles p where p.id = r.target_user_id)) x
      from public.reports r where r.reporter_id = auth.uid()
    union all
    select jsonb_build_object('id', m.id, 'store', 'messages', 'target_type', m.target_type, 'target_id', coalesce(m.message_id, m.conversation_id), 'reason', m.reason, 'details', m.details,
             'status', m.status, 'created_at', m.created_at, 'reviewed_at', m.reviewed_at,
             'target_name', (select '@' || p.username from public.social_profiles p where p.id = m.target_user_id)) x
      from public.message_reports m where m.reporter_id = auth.uid()
    order by 1 limit 200
  ) q
$$;

-- ---------- account: status, time off, deletion ----------
-- One call for Settings › Safety › Account status and the welcome-back / deletion screens. Expired pauses are cleared here.
create or replace function public.account_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); st public.account_state;
begin
  if me is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  update public.account_state set paused_at = null, pause_until = null, updated_at = now()
   where user_id = me and paused_at is not null and pause_until is not null and pause_until <= now();
  select * into st from public.account_state where user_id = me;
  return jsonb_build_object(
    'paused_at', st.paused_at, 'pause_until', st.pause_until, 'deletion_requested_at', st.deletion_requested_at, 'purge_after', st.purge_after,
    'is_moderator', public.is_moderator(), 'now', now(),
    'decisions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'kind', a.action, 'guideline', a.guideline, 'note', a.note, 'content_type', a.content_type, 'content_id', a.content_id,
        'content_preview', a.content_preview, 'created_at', a.created_at, 'ends_at', a.ends_at, 'reversed_at', a.reversed_at,
        'appeal', (select jsonb_build_object('id', p.id, 'body', p.body, 'status', p.status, 'created_at', p.created_at, 'decided_at', p.decided_at, 'note', p.decision_note)
                     from public.appeals p where p.decision_id = a.id)) order by a.created_at desc)
      from public.moderation_actions a where a.target_user_id = me and a.action in ('remove_content', 'restrict_messaging', 'suspend')), '[]'::jsonb));
end $$;

create or replace function public.account_pause(p_until timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  if p_until is not null and (p_until <= now() or p_until > now() + interval '366 days') then raise exception 'pause_date: pick a date within the next year' using errcode = 'P0001'; end if;
  if exists (select 1 from public.account_state s where s.user_id = me and s.deletion_requested_at is not null) then raise exception 'deletion_pending: reopen your account first' using errcode = 'P0001'; end if;
  insert into public.account_state (user_id, paused_at, pause_until, updated_at) values (me, now(), p_until, now())
  on conflict (user_id) do update set paused_at = now(), pause_until = p_until, updated_at = now();
end $$;

create or replace function public.account_resume() returns void
language sql security definer set search_path = '' as $$
  update public.account_state set paused_at = null, pause_until = null, updated_at = now() where user_id = auth.uid();
$$;

-- Deletion needs a fresh sign-in (the app asks for the password again right before calling this).
create or replace function public.account_request_deletion(p_reason text default null) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); signed timestamptz; purge timestamptz := now() + interval '30 days';
begin
  if me is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  select u.last_sign_in_at into signed from auth.users u where u.id = me;
  if signed is null or signed < now() - interval '10 minutes' then raise exception 'reauth_required: enter your password again' using errcode = 'P0001'; end if;
  insert into public.account_state (user_id, deletion_requested_at, purge_after, deletion_reason, paused_at, pause_until, updated_at)
  values (me, now(), purge, left(nullif(btrim(coalesce(p_reason, '')), ''), 200), null, null, now())
  on conflict (user_id) do update set deletion_requested_at = now(), purge_after = purge, deletion_reason = excluded.deletion_reason, paused_at = null, pause_until = null, updated_at = now();
  return purge;
end $$;

create or replace function public.account_reopen() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  update public.account_state set deletion_requested_at = null, purge_after = null, deletion_reason = null, updated_at = now()
   where user_id = auth.uid() and deletion_requested_at is not null and purge_after > now();
end $$;

-- ---------- appeals ----------
create or replace function public.appeal_submit(p_decision uuid, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); d public.moderation_actions; aid uuid;
begin
  select * into d from public.moderation_actions a where a.id = p_decision and a.target_user_id = me and a.action in ('remove_content', 'restrict_messaging', 'suspend');
  if d.id is null then raise exception 'appeal_not_found' using errcode = 'P0001'; end if;
  if d.reversed_at is not null then raise exception 'appeal_reversed: already reversed' using errcode = 'P0001'; end if;
  if d.created_at < now() - interval '30 days' then raise exception 'appeal_window: appeals must be sent within 30 days' using errcode = 'P0001'; end if;
  if exists (select 1 from public.appeals p where p.decision_id = d.id) then raise exception 'appeal_once: each decision can be appealed once' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 10 and 1000 then raise exception 'appeal_text: write 10 to 1,000 characters' using errcode = 'P0001'; end if;
  perform public.social_rate_check((select count(*) from public.appeals p where p.user_id = me and p.created_at > now() - interval '1 day'), 10, 'appeals per day');
  insert into public.appeals (decision_id, user_id, body) values (d.id, me, btrim(p_body)) returning id into aid;
  return aid;
end $$;

-- ---------- moderation (moderators only; every action is logged) ----------
create or replace function public.mod_require() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_moderator() then raise exception 'not_moderator: moderators only' using errcode = 'P0001'; end if;
  return auth.uid();
end $$;

create or replace function public.mod_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.mod_require();
  return jsonb_build_object(
    'reports', coalesce((select jsonb_agg(q order by (q->>'priority')::int, q->>'created_at') from (
      select jsonb_build_object('id', r.id, 'store', 'social', 'target_type', r.target_type, 'target_id', r.target_id, 'target_user_id', r.target_user_id,
               'target_name', (select p.display_name || ' @' || p.username from public.social_profiles p where p.id = r.target_user_id),
               'reason', r.reason, 'details', r.details, 'snapshot', r.snapshot, 'status', r.status, 'priority', r.priority, 'created_at', r.created_at,
               'report_count', (select count(*) from public.reports x where x.target_type = r.target_type and x.target_id = r.target_id and x.status in ('open', 'reviewing'))) q
        from public.reports r where r.status in ('open', 'reviewing')
      union all
      select jsonb_build_object('id', m.id, 'store', 'messages', 'target_type', m.target_type, 'target_id', coalesce(m.message_id, m.conversation_id), 'conversation_id', m.conversation_id,
               'target_user_id', m.target_user_id, 'target_name', (select p.display_name || ' @' || p.username from public.social_profiles p where p.id = m.target_user_id),
               'reason', m.reason, 'details', m.details, 'snapshot', m.snapshot, 'status', m.status, 'priority', m.priority, 'created_at', m.created_at, 'report_count', 1) q
        from public.message_reports m where m.status in ('open', 'reviewing')
      limit 300) z), '[]'::jsonb),
    'appeals', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'body', p.body, 'status', p.status, 'created_at', p.created_at, 'user_id', p.user_id,
               'user_name', (select sp.display_name || ' @' || sp.username from public.social_profiles sp where sp.id = p.user_id),
               'decision', jsonb_build_object('id', a.id, 'kind', a.action, 'guideline', a.guideline, 'note', a.note, 'content_type', a.content_type, 'content_id', a.content_id,
                 'content_preview', a.content_preview, 'created_at', a.created_at, 'ends_at', a.ends_at, 'reversed_at', a.reversed_at)) order by p.created_at)
      from public.appeals p join public.moderation_actions a on a.id = p.decision_id where p.status in ('submitted', 'under_review')), '[]'::jsonb));
end $$;

-- Act on a report: review | dismiss | remove_content | restrict_messaging | suspend. Returns the moderation_actions id.
create or replace function public.mod_act(p_store text, p_report uuid, p_action text, p_guideline text default null, p_note text default null,
                                          p_days integer default null, p_internal text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.mod_require(); tt text; tid uuid; conv uuid; target uuid; ctype text; cid uuid; preview text; ends timestamptz; aid uuid; newstatus text;
begin
  if p_store = 'social' then
    select r.target_type, r.target_id, r.target_user_id into tt, tid, target from public.reports r where r.id = p_report;
  elsif p_store = 'messages' then
    select r.target_type, coalesce(r.message_id, r.conversation_id), r.conversation_id, r.target_user_id into tt, tid, conv, target from public.message_reports r where r.id = p_report;
  else raise exception 'mod_invalid: store' using errcode = 'P0001'; end if;
  if tt is null then raise exception 'mod_not_found: report not found' using errcode = 'P0001'; end if;
  if target = me and p_action in ('remove_content', 'restrict_messaging', 'suspend') then raise exception 'mod_self: another moderator must handle reports about you' using errcode = 'P0001'; end if;
  if p_action in ('remove_content', 'restrict_messaging', 'suspend') and p_guideline is null then raise exception 'mod_guideline: choose the guideline that was broken' using errcode = 'P0001'; end if;
  if p_action in ('restrict_messaging', 'suspend') then
    if target is null then raise exception 'mod_invalid: no account to act on' using errcode = 'P0001'; end if;
    if coalesce(p_days, 0) not between 1 and 365 then raise exception 'mod_days: choose 1 to 365 days' using errcode = 'P0001'; end if;
    ends := now() + make_interval(days => p_days);
  end if;
  perform set_config('hybrd.mod', '1', true);
  if p_action = 'remove_content' then
    if p_store = 'social' and tt in ('post', 'media') then
      ctype := 'post'; cid := tid; update public.posts set removed_at = now() where id = tid returning left(body, 140) into preview;
    elsif p_store = 'social' and tt = 'comment' then
      ctype := 'comment'; cid := tid; update public.comments set removed_at = now() where id = tid returning left(body, 140) into preview;
    elsif p_store = 'social' and tt = 'story' then
      ctype := 'story'; cid := tid; update public.stories set removed_at = now() where id = tid returning left(coalesce(body, 'Photo story'), 140) into preview;
    elsif p_store = 'social' and tt = 'activity' then
      ctype := 'activity'; cid := tid; update public.shared_activities set removed_at = now() where id = tid returning left(coalesce(data->>'title', 'Shared activity'), 140) into preview;
    elsif p_store = 'messages' and tt = 'message' then
      ctype := 'message'; cid := tid; update public.messages set removed_at = now() where id = tid and deleted_at is null returning left(case when body = '' then kind else body end, 140) into preview;
    else
      raise exception 'mod_invalid: this report is about an account or a whole chat — restrict messaging or suspend instead' using errcode = 'P0001';
    end if;
    if not found then raise exception 'mod_gone: the content was already deleted' using errcode = 'P0001'; end if;
  end if;
  perform set_config('hybrd.mod', '', true);
  newstatus := case p_action when 'review' then 'reviewing' when 'dismiss' then 'dismissed' else 'actioned' end;
  insert into public.moderation_actions (moderator_id, target_user_id, action, content_type, content_id, content_preview, guideline, note, internal_note, report_store, report_id, ends_at)
  values (me, target, p_action, ctype, cid, preview, p_guideline, left(nullif(btrim(coalesce(p_note, '')), ''), 500), left(nullif(btrim(coalesce(p_internal, '')), ''), 1000), p_store, p_report, ends)
  returning id into aid;
  -- the report and every other open report on the same thing move together
  if p_store = 'social' then
    update public.reports set status = newstatus, reviewed_at = case when newstatus = 'reviewing' then null else now() end
     where (id = p_report or (target_type = tt and target_id = tid and status in ('open', 'reviewing') and p_action <> 'review'));
  else
    update public.message_reports set status = newstatus, reviewed_at = case when newstatus = 'reviewing' then null else now() end
     where (id = p_report or (coalesce(message_id, conversation_id) = tid and target_type = tt and status in ('open', 'reviewing') and p_action <> 'review'));
  end if;
  return aid;
end $$;

-- Decide an appeal: under_review | upheld | reversed. Reversed = the decision is undone (content restored, restriction or suspension lifted).
create or replace function public.mod_decide_appeal(p_appeal uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.mod_require(); ap public.appeals; d public.moderation_actions;
begin
  select * into ap from public.appeals where id = p_appeal;
  if ap.id is null then raise exception 'appeal_not_found' using errcode = 'P0001'; end if;
  if ap.status in ('upheld', 'reversed') then raise exception 'appeal_decided: this appeal is already decided' using errcode = 'P0001'; end if;
  if p_status not in ('under_review', 'upheld', 'reversed') then raise exception 'mod_invalid: status' using errcode = 'P0001'; end if;
  if ap.user_id = me then raise exception 'mod_self: another moderator must decide your appeal' using errcode = 'P0001'; end if;
  select * into d from public.moderation_actions where id = ap.decision_id;
  update public.appeals set status = p_status, decided_at = case when p_status = 'under_review' then null else now() end,
         decided_by = me, decision_note = left(nullif(btrim(coalesce(p_note, '')), ''), 500) where id = ap.id;
  insert into public.moderation_actions (moderator_id, target_user_id, action, decision_id, appeal_id, note, content_type, content_id)
  values (me, ap.user_id, case p_status when 'under_review' then 'appeal_reviewing' when 'upheld' then 'appeal_upheld' else 'appeal_reversed' end, d.id, ap.id, left(nullif(btrim(coalesce(p_note, '')), ''), 500), d.content_type, d.content_id);
  if p_status = 'reversed' then
    update public.moderation_actions set reversed_at = now() where id = d.id and reversed_at is null;
    if d.action = 'remove_content' then
      perform set_config('hybrd.mod', '1', true);
      if d.content_type = 'post' then update public.posts set removed_at = null where id = d.content_id;
      elsif d.content_type = 'comment' then update public.comments set removed_at = null where id = d.content_id;
      elsif d.content_type = 'story' then update public.stories set removed_at = null where id = d.content_id;
      elsif d.content_type = 'activity' then update public.shared_activities set removed_at = null where id = d.content_id;
      elsif d.content_type = 'message' then update public.messages set removed_at = null where id = d.content_id;
      end if;
      perform set_config('hybrd.mod', '', true);
      insert into public.moderation_actions (moderator_id, target_user_id, action, decision_id, appeal_id, content_type, content_id)
      values (me, ap.user_id, 'restore_content', d.id, ap.id, d.content_type, d.content_id);
    end if;
  end if;
end $$;

-- ---------- scheduled jobs (service role / pg_cron only) ----------
-- Clears expired pauses (they already stop hiding the account the moment pause_until passes; this tidies the rows).
create or replace function public.account_housekeeping() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.account_state set paused_at = null, pause_until = null, updated_at = now() where paused_at is not null and pause_until is not null and pause_until <= now();
  get diagnostics n = row_count;
  return n;
end $$;
-- Accounts whose 30 days are up. The purge-accounts Edge Function deletes their storage files, then the auth user
-- (which cascades to every table: profile, logs, social profile, posts, stories, comments, chats membership …).
create or replace function public.account_purge_candidates(p_limit integer default 50) returns table (user_id uuid, purge_after timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.user_id, s.purge_after from public.account_state s where s.purge_after is not null and s.purge_after <= now() order by s.purge_after limit greatest(1, least(p_limit, 500))
$$;
-- Files in the message-media bucket sent by the account (they live under <conversation>/<sender>/…).
create or replace function public.account_purge_message_media(p_user uuid) returns setof text
language sql stable security definer set search_path = '' as $$
  select distinct p from public.messages x, lateral (values (x.media->>'path'), (x.media->>'poster_path')) v(p)
   where x.sender_id = p_user and p is not null
$$;
-- Last step for one account (after its files are gone): delete the messages it sent, then the auth user.
create or replace function public.account_purge_finish(p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.account_state s where s.user_id = p_user and s.purge_after <= now()) then return false; end if;
  delete from public.messages where sender_id = p_user;
  delete from auth.users where id = p_user;
  return true;
end $$;

-- ---------- function access ----------
-- acct_hidden() is used inside RLS policies, so app users may call it (it only says "hidden or not", which an invisible
-- profile already shows). Everything that would reveal more — paused vs suspended, or whether someone restricted you — is not callable.
revoke execute on function public.acct_suspended(uuid), public.acct_msg_restricted(uuid), public.acct_paused(uuid),
  public.dm_is_restricted(uuid, uuid), public.mod_require(), public.account_housekeeping(), public.account_purge_candidates(integer),
  public.account_purge_message_media(uuid), public.account_purge_finish(uuid), public.safety_publish_guard(), public.notifications_safety() from public, anon, authenticated;
revoke execute on function public.is_moderator(), public.safety_my_reports(), public.account_status(), public.account_pause(timestamptz), public.account_resume(),
  public.account_request_deletion(text), public.account_reopen(), public.appeal_submit(uuid, text), public.mod_queue(),
  public.mod_act(text, uuid, text, text, text, integer, text), public.mod_decide_appeal(uuid, text, text) from public, anon;
grant execute on function public.is_moderator(), public.safety_my_reports(), public.account_status(), public.account_pause(timestamptz), public.account_resume(),
  public.account_request_deletion(text), public.account_reopen(), public.appeal_submit(uuid, text), public.mod_queue(),
  public.mod_act(text, uuid, text, text, text, integer, text), public.mod_decide_appeal(uuid, text, text) to authenticated;
grant execute on function public.account_housekeeping(), public.account_purge_candidates(integer), public.account_purge_message_media(uuid), public.account_purge_finish(uuid) to service_role;

-- Check: the safety tables should show rowsecurity = true
select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename in ('account_state', 'moderation_actions', 'appeals', 'dm_restricts');

-- ================================================================================================================
-- LEGAL (v1.7, added 26 Nov 2026 — safe to re-run; SETUP.md §16): proof of assent to the Terms / Privacy Policy and
-- the separate health / location consents. Append-only log written through legal_record_acceptance(); people can read
-- their own rows; nobody can edit or delete them through the API (rows go with the account when it is purged).
-- ================================================================================================================
create table if not exists public.legal_acceptances (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  terms_version    text not null,
  privacy_version  text not null,
  source           text not null,
  min_age          integer not null,
  accepted_at      timestamptz not null,           -- when the box was checked (from the app, never in the future)
  recorded_at      timestamptz not null default now(),
  consents         jsonb not null default '{}'::jsonb
);
alter table public.legal_acceptances drop constraint if exists legal_acceptances_source_chk;
alter table public.legal_acceptances add constraint legal_acceptances_source_chk check (source in ('onboarding', 'sign-up', 'reaccept'));
alter table public.legal_acceptances drop constraint if exists legal_acceptances_len_chk;
alter table public.legal_acceptances add constraint legal_acceptances_len_chk check (char_length(terms_version) between 1 and 40 and char_length(privacy_version) between 1 and 40 and min_age between 13 and 21);
create index if not exists legal_acceptances_user_idx on public.legal_acceptances (user_id, recorded_at desc);
alter table public.legal_acceptances enable row level security;
drop policy if exists legal_acceptances_select_own on public.legal_acceptances;
create policy legal_acceptances_select_own on public.legal_acceptances for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.legal_acceptances from anon, authenticated;
grant select on public.legal_acceptances to authenticated;

create or replace function public.legal_record_acceptance(p_terms text, p_privacy text, p_source text, p_min_age integer, p_accepted_at timestamptz, p_consents jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); new_id uuid;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if (select count(*) from public.legal_acceptances where user_id = me and recorded_at > now() - interval '1 day') >= 50 then
    raise exception 'rate_limited: too many acceptance records today' using errcode = 'P0001';
  end if;
  insert into public.legal_acceptances (user_id, terms_version, privacy_version, source, min_age, accepted_at, consents)
  values (me, btrim(p_terms), btrim(p_privacy), p_source, p_min_age, least(coalesce(p_accepted_at, now()), now()),
          case when jsonb_typeof(p_consents) = 'object' and pg_column_size(p_consents) < 4000 then p_consents else '{}'::jsonb end)
  returning id into new_id;
  return new_id;
end $$;
revoke all on function public.legal_record_acceptance(text, text, text, integer, timestamptz, jsonb) from public, anon;
grant execute on function public.legal_record_acceptance(text, text, text, integer, timestamptz, jsonb) to authenticated;

-- =====================================================================================================================
-- Messages: owner-approved downloads + forwards + download / screenshot notices — same as supabase/migrations/20261204083637_dm_download_requests.sql
-- dm_inbox() and messages_before_insert/after_insert/before_update are also updated in place in the Messages section above.
-- =====================================================================================================================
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
  if new.kind in ('image', 'video', 'audio') then
    if new.media is null or coalesce(new.media->>'path', '') not like new.conversation_id::text || '/' || new.sender_id::text || '/%'
       or (new.media ? 'poster_path' and coalesce(new.media->>'poster_path', '') not like new.conversation_id::text || '/' || new.sender_id::text || '/%') then
      raise exception 'dm_media_path: media must be uploaded to this chat''s folder' using errcode = 'P0001';
    end if;
    if new.kind = 'audio' then
      if nullif(new.media->>'size', '')::bigint is not null and (nullif(new.media->>'size', '')::bigint <= 0 or nullif(new.media->>'size', '')::bigint > 5242880) then
        raise exception 'dm_audio_size: voice messages can be up to 5 MB' using errcode = 'P0001';
      end if;
      if nullif(new.media->>'duration', '')::numeric is not null and (nullif(new.media->>'duration', '')::numeric <= 0 or nullif(new.media->>'duration', '')::numeric > 125) then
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
    if old.kind in ('system', 'workout', 'audio') then raise exception 'dm_not_editable: this message can''t be edited' using errcode = 'P0001'; end if;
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

-- =====================================================================================================================
-- STAFF ADMIN CONSOLE (v1.8, added 16 Dec 2026 — safe to re-run; SETUP.md §17). Powers /hybrd/admin/:
-- staff accounts with roles, misconduct claims and app-issue reports from users, one case workflow (status, assignee,
-- internal notes, history) over those and the existing content reports, warnings, suspensions, terminations, lifting /
-- reinstating, the verified checkmark, and a full moderation log.
--   * Staff live in public.staff_members. Nobody can add themselves from the app: the table has no write grants, and
--     every admin_* RPC checks the caller's role on the server. The very first owner is added from the SQL editor:
--       select public.admin_bootstrap_owner('owner@email');
--   * Roles: owner (everything, incl. terminations, reinstating, verified badges and staff management) and
--     moderator (cases, notes, warnings, messaging restrictions, suspensions and lifting them).
--   * profiles.is_moderator still works (legacy), and every staff member also counts as a moderator, so the existing
--     in-app /moderation queue and mod_* RPCs keep working for staff.
--   * Terminations are enforced by the same checks as suspensions (acct_suspended() is true while a termination is
--     active) plus social_bans, which already blocks profiles, messages, calls and shared activities.
--   * social_profiles.is_verified is frozen for app users (trigger), so only admin_set_verified() can change it.
--   * The service role key is never needed in the browser. Inviting someone who has no HYBRD account yet is the only
--     step that needs it; that lives in the staff-invite Edge Function (supabase/functions/staff-invite).
-- =====================================================================================================================

-- ---------- staff ----------
create table if not exists public.staff_members (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  role        text not null default 'moderator',
  added_by    uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.staff_members drop constraint if exists staff_members_role_chk;
alter table public.staff_members add constraint staff_members_role_chk check (role in ('owner', 'moderator'));
create index if not exists staff_members_added_by_idx on public.staff_members (added_by);

create or replace function public.staff_role() returns text
language sql stable security definer set search_path = '' as $$
  select s.role from public.staff_members s where s.user_id = auth.uid()
$$;
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from public.staff_members s where s.user_id = auth.uid())
$$;
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from public.staff_members s where s.user_id = auth.uid() and s.role = 'owner')
$$;
-- Staff are moderators too (the legacy profiles.is_moderator flag keeps working).
create or replace function public.is_moderator() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_moderator from public.profiles p where p.id = auth.uid()), false)
      or (auth.uid() is not null and exists (select 1 from public.staff_members s where s.user_id = auth.uid()))
$$;
-- Internal: raise unless the caller is staff (or an owner when p_owner). Returns the caller's id.
create or replace function public.staff_require(p_owner boolean default false) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare r text;
begin
  if auth.uid() is null then raise exception 'not_staff: sign in with a staff account' using errcode = 'P0001'; end if;
  select s.role into r from public.staff_members s where s.user_id = auth.uid();
  if r is null then raise exception 'not_staff: this account is not on the HYBRD staff list' using errcode = 'P0001'; end if;
  if p_owner and r <> 'owner' then raise exception 'owner_only: only an owner can do this' using errcode = 'P0001'; end if;
  return auth.uid();
end $$;

-- ---------- verified checkmark ----------
alter table public.social_profiles add column if not exists is_verified boolean not null default false;
alter table public.social_profiles add column if not exists verified_at timestamptz;
create index if not exists social_profiles_verified_idx on public.social_profiles (id) where is_verified;
create or replace function public.social_profiles_protect_verified() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then new.is_verified := false; new.verified_at := null;
    else new.is_verified := old.is_verified; new.verified_at := old.verified_at; end if;
  end if;
  return new;
end $$;
drop trigger if exists social_profiles_protect_verified on public.social_profiles;
create trigger social_profiles_protect_verified before insert or update on public.social_profiles for each row execute function public.social_profiles_protect_verified();

-- ---------- decisions: warnings and terminations ----------
alter table public.moderation_actions add column if not exists acknowledged_at timestamptz;   -- warnings: when the person tapped "I understand"
alter table public.moderation_actions drop constraint if exists moderation_actions_action_chk;
alter table public.moderation_actions add constraint moderation_actions_action_chk check (action in
  ('dismiss', 'review', 'remove_content', 'restore_content', 'restrict_messaging', 'suspend', 'appeal_reviewing', 'appeal_upheld', 'appeal_reversed',
   'warn', 'terminate', 'lift', 'reinstate', 'verify', 'unverify', 'staff_add', 'staff_remove', 'staff_role'));
create index if not exists moderation_actions_created_idx on public.moderation_actions (created_at desc);
create index if not exists moderation_actions_moderator_idx on public.moderation_actions (moderator_id);
create index if not exists moderation_actions_decision_idx on public.moderation_actions (decision_id) where decision_id is not null;

create or replace function public.acct_terminated(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.moderation_actions a where a.target_user_id = u and a.action = 'terminate' and a.reversed_at is null)
$$;
-- A termination counts as a suspension with no end, so every existing guard (posting, messages, calls, visibility) applies.
create or replace function public.acct_suspended(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.moderation_actions a where a.target_user_id = u and a.reversed_at is null
                 and ((a.action = 'suspend' and a.ends_at > now()) or a.action = 'terminate'))
$$;

-- ---------- user-filed cases: misconduct claims and app issues ----------
create table if not exists public.support_cases (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null,
  reporter_id      uuid default auth.uid() references auth.users (id) on delete set null,
  subject_user_id  uuid references auth.users (id) on delete set null,   -- misconduct: the person the claim is about
  category         text not null,
  title            text not null,
  details          text not null,
  occurred_at      timestamptz,
  context          jsonb,                       -- app issues: build, platform, screen (no private data)
  status           text not null default 'open',
  priority         smallint not null default 2,
  resolution_note  text,                        -- shown to the person who filed it
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  resolved_at      timestamptz
);
alter table public.support_cases drop constraint if exists support_cases_kind_chk;
alter table public.support_cases add constraint support_cases_kind_chk check (
  (kind = 'misconduct' and category in ('harassment', 'threats', 'hate', 'sexual', 'minor_safety', 'scam', 'impersonation', 'cheating', 'privacy', 'other'))
  or (kind = 'app_issue' and category in ('bug', 'crash', 'gps', 'sync', 'calls', 'messages', 'account', 'performance', 'suggestion', 'other')));
alter table public.support_cases drop constraint if exists support_cases_status_chk;
alter table public.support_cases add constraint support_cases_status_chk check (status in ('open', 'in_review', 'resolved', 'dismissed'));
alter table public.support_cases drop constraint if exists support_cases_text_len;
alter table public.support_cases add constraint support_cases_text_len check (char_length(btrim(title)) between 3 and 120 and char_length(btrim(details)) between 10 and 2000
  and (resolution_note is null or char_length(resolution_note) <= 1000) and (context is null or octet_length(context::text) <= 4000));
alter table public.support_cases drop constraint if exists support_cases_priority_chk;
alter table public.support_cases add constraint support_cases_priority_chk check (priority between 0 and 2);
create index if not exists support_cases_queue_idx on public.support_cases (kind, status, priority, created_at);
create index if not exists support_cases_reporter_idx on public.support_cases (reporter_id, created_at desc);
create index if not exists support_cases_subject_idx on public.support_cases (subject_user_id);

-- Case workflow shared by support_cases ('case'), reports ('social') and message_reports ('messages').
create table if not exists public.case_meta (
  store        text not null,
  case_id      uuid not null,
  assignee_id  uuid references auth.users (id) on delete set null,
  updated_at   timestamptz not null default now(),
  primary key (store, case_id)
);
alter table public.case_meta drop constraint if exists case_meta_store_chk;
alter table public.case_meta add constraint case_meta_store_chk check (store in ('case', 'social', 'messages'));
create index if not exists case_meta_assignee_idx on public.case_meta (assignee_id);

create table if not exists public.case_events (
  id          uuid primary key default gen_random_uuid(),
  store       text not null,
  case_id     uuid not null,
  actor_id    uuid references auth.users (id) on delete set null,
  kind        text not null,
  body        text,
  data        jsonb,
  created_at  timestamptz not null default now()
);
alter table public.case_events drop constraint if exists case_events_chk;
alter table public.case_events add constraint case_events_chk check (store in ('case', 'social', 'messages') and kind in ('created', 'status', 'assign', 'note', 'action')
  and (body is null or char_length(body) <= 2000));
create index if not exists case_events_case_idx on public.case_events (store, case_id, created_at);
create index if not exists case_events_actor_idx on public.case_events (actor_id);

create or replace function public.support_priority(k text, c text) returns smallint
language sql immutable set search_path = '' as $$
  select (case when k = 'misconduct' and c = 'minor_safety' then 0
               when k = 'misconduct' and c in ('threats', 'sexual', 'harassment', 'hate') then 1
               when k = 'app_issue' and c in ('crash', 'account') then 1 else 2 end)::smallint
$$;

-- ---------- Row Level Security (staff read; every write goes through the RPCs below) ----------
alter table public.staff_members enable row level security;
alter table public.support_cases enable row level security;
alter table public.case_meta     enable row level security;
alter table public.case_events   enable row level security;
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' and tablename in ('staff_members', 'support_cases', 'case_meta', 'case_events') loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;
create policy "staff_members_select_staff" on public.staff_members for select to authenticated using ((select public.is_staff()));
create policy "support_cases_select_staff" on public.support_cases for select to authenticated using ((select public.is_staff()));
create policy "case_meta_select_staff" on public.case_meta for select to authenticated using ((select public.is_staff()));
create policy "case_events_select_staff" on public.case_events for select to authenticated using ((select public.is_staff()));
revoke all on public.staff_members, public.support_cases, public.case_meta, public.case_events from anon, authenticated;
grant select on public.staff_members, public.support_cases, public.case_meta, public.case_events to authenticated;

-- ---------- helpers (internal) ----------
create or replace function public.admin_person(u uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when u is null then null else jsonb_build_object('id', u,
    'name', coalesce((select p.display_name from public.social_profiles p where p.id = u), (select split_part(x.email, '@', 1) from auth.users x where x.id = u), 'Deleted account'),
    'username', (select p.username from public.social_profiles p where p.id = u),
    'verified', coalesce((select p.is_verified from public.social_profiles p where p.id = u), false)) end
$$;
-- terminated > deletion_pending > suspended > restricted > paused > active
create or replace function public.admin_user_status(u uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when public.acct_terminated(u) then 'terminated'
    when exists (select 1 from public.account_state s where s.user_id = u and s.deletion_requested_at is not null) then 'deletion_pending'
    when exists (select 1 from public.moderation_actions a where a.target_user_id = u and a.action = 'suspend' and a.reversed_at is null and a.ends_at > now()) then 'suspended'
    when public.acct_msg_restricted(u) then 'restricted'
    when public.acct_paused(u) then 'paused'
    else 'active' end
$$;
create or replace function public.admin_status_of(p_store text, s text) returns text
language sql immutable set search_path = '' as $$
  select case when p_store = 'case' then s else (case s when 'reviewing' then 'in_review' when 'actioned' then 'resolved' else s end) end
$$;
create or replace function public.admin_case_log(p_store text, p_case uuid, p_kind text, p_body text, p_data jsonb default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.case_events (store, case_id, actor_id, kind, body, data) values (p_store, p_case, auth.uid(), p_kind, left(nullif(btrim(coalesce(p_body, '')), ''), 2000), p_data);
$$;
create or replace function public.admin_case_exists(p_store text, p_case uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_store when 'case' then exists (select 1 from public.support_cases c where c.id = p_case)
                      when 'social' then exists (select 1 from public.reports r where r.id = p_case)
                      when 'messages' then exists (select 1 from public.message_reports r where r.id = p_case) else false end
$$;
-- Moves a case to a status. Reports move together with every other open report on the same thing (like mod_act).
create or replace function public.admin_case_set_status(p_store text, p_case uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare raw text; tt text; tid uuid;
begin
  if p_status not in ('open', 'in_review', 'resolved', 'dismissed') then raise exception 'admin_invalid: status' using errcode = 'P0001'; end if;
  if p_store = 'case' then
    update public.support_cases set status = p_status, updated_at = now(), resolved_at = case when p_status in ('resolved', 'dismissed') then now() else null end where id = p_case;
    return;
  end if;
  raw := case p_status when 'in_review' then 'reviewing' when 'resolved' then 'actioned' else p_status end;
  if p_store = 'social' then
    select r.target_type, r.target_id into tt, tid from public.reports r where r.id = p_case;
    update public.reports set status = raw, reviewed_at = case when raw in ('actioned', 'dismissed') then now() else null end
     where id = p_case or (raw in ('actioned', 'dismissed') and target_type = tt and target_id = tid and status in ('open', 'reviewing'));
  else
    select r.target_type, coalesce(r.message_id, r.conversation_id) into tt, tid from public.message_reports r where r.id = p_case;
    update public.message_reports set status = raw, reviewed_at = case when raw in ('actioned', 'dismissed') then now() else null end
     where id = p_case or (raw in ('actioned', 'dismissed') and target_type = tt and coalesce(message_id, conversation_id) = tid and status in ('open', 'reviewing'));
  end if;
end $$;

-- ---------- users: file a misconduct claim or report an app issue ----------
create or replace function public.support_submit(p_kind text, p_category text, p_title text, p_details text, p_subject uuid default null,
  p_occurred_at timestamptz default null, p_context jsonb default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); cid uuid;
begin
  if me is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  if p_kind not in ('misconduct', 'app_issue') then raise exception 'support_invalid: kind' using errcode = 'P0001'; end if;
  if p_subject is not null and p_subject = me then raise exception 'support_self: you can''t file a claim about yourself' using errcode = 'P0001'; end if;
  if p_subject is not null and not exists (select 1 from auth.users u where u.id = p_subject) then raise exception 'support_invalid: that account wasn''t found' using errcode = 'P0001'; end if;
  if p_kind = 'app_issue' and p_subject is not null then raise exception 'support_invalid: app issues are not about a person' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 3 and 120 then raise exception 'support_title: write a short title (3 to 120 characters)' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_details, ''))) not between 10 and 2000 then raise exception 'support_details: tell us what happened (10 to 2,000 characters)' using errcode = 'P0001'; end if;
  if p_occurred_at is not null and (p_occurred_at > now() + interval '1 day' or p_occurred_at < now() - interval '2 years') then raise exception 'support_invalid: date' using errcode = 'P0001'; end if;
  if p_context is not null and (jsonb_typeof(p_context) <> 'object' or octet_length(p_context::text) > 4000) then raise exception 'support_invalid: context' using errcode = 'P0001'; end if;
  perform public.social_rate_check((select count(*) from public.support_cases c where c.reporter_id = me and c.created_at > now() - interval '1 hour'), 5, 'reports per hour');
  perform public.social_rate_check((select count(*) from public.support_cases c where c.reporter_id = me and c.created_at > now() - interval '1 day'), 20, 'reports per day');
  insert into public.support_cases (kind, reporter_id, subject_user_id, category, title, details, occurred_at, context, priority)
  values (p_kind, me, p_subject, p_category, btrim(p_title), btrim(p_details), p_occurred_at, p_context, public.support_priority(p_kind, p_category))
  returning id into cid;
  insert into public.case_events (store, case_id, actor_id, kind) values ('case', cid, me, 'created');
  return cid;
end $$;

-- What the person who filed sees: never the assignee, internal notes or the staff member.
create or replace function public.support_my_cases() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'category', c.category, 'title', c.title, 'status', c.status,
           'created_at', c.created_at, 'resolved_at', c.resolved_at, 'resolution_note', c.resolution_note,
           'subject_name', (select p.display_name || ' @' || p.username from public.social_profiles p where p.id = c.subject_user_id)) order by c.created_at desc), '[]'::jsonb)
    from public.support_cases c where c.reporter_id = auth.uid()
$$;

-- Users: account_status() now also returns warnings (with acknowledged_at) and terminations.
create or replace function public.account_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); st public.account_state;
begin
  if me is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  update public.account_state set paused_at = null, pause_until = null, updated_at = now()
   where user_id = me and paused_at is not null and pause_until is not null and pause_until <= now();
  select * into st from public.account_state where user_id = me;
  return jsonb_build_object(
    'paused_at', st.paused_at, 'pause_until', st.pause_until, 'deletion_requested_at', st.deletion_requested_at, 'purge_after', st.purge_after,
    'is_moderator', public.is_moderator(), 'is_staff', public.is_staff(), 'now', now(),
    'decisions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'kind', a.action, 'guideline', a.guideline, 'note', a.note, 'content_type', a.content_type, 'content_id', a.content_id,
        'content_preview', a.content_preview, 'created_at', a.created_at, 'ends_at', a.ends_at, 'reversed_at', a.reversed_at, 'acknowledged_at', a.acknowledged_at,
        'appeal', (select jsonb_build_object('id', p.id, 'body', p.body, 'status', p.status, 'created_at', p.created_at, 'decided_at', p.decided_at, 'note', p.decision_note)
                     from public.appeals p where p.decision_id = a.id)) order by a.created_at desc)
      from public.moderation_actions a where a.target_user_id = me and a.action in ('remove_content', 'restrict_messaging', 'suspend', 'warn', 'terminate')), '[]'::jsonb));
end $$;

create or replace function public.account_ack_warning(p_decision uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  update public.moderation_actions set acknowledged_at = now()
   where id = p_decision and target_user_id = auth.uid() and action = 'warn' and acknowledged_at is null;
end $$;

-- Appeals: terminations can be appealed too (warnings carry no penalty, so they can't).
create or replace function public.appeal_submit(p_decision uuid, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); d public.moderation_actions; aid uuid;
begin
  select * into d from public.moderation_actions a where a.id = p_decision and a.target_user_id = me and a.action in ('remove_content', 'restrict_messaging', 'suspend', 'terminate');
  if d.id is null then raise exception 'appeal_not_found' using errcode = 'P0001'; end if;
  if d.reversed_at is not null then raise exception 'appeal_reversed: already reversed' using errcode = 'P0001'; end if;
  if d.created_at < now() - interval '30 days' then raise exception 'appeal_window: appeals must be sent within 30 days' using errcode = 'P0001'; end if;
  if exists (select 1 from public.appeals p where p.decision_id = d.id) then raise exception 'appeal_once: each decision can be appealed once' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 10 and 1000 then raise exception 'appeal_text: write 10 to 1,000 characters' using errcode = 'P0001'; end if;
  perform public.social_rate_check((select count(*) from public.appeals p where p.user_id = me and p.created_at > now() - interval '1 day'), 10, 'appeals per day');
  insert into public.appeals (decision_id, user_id, body) values (d.id, me, btrim(p_body)) returning id into aid;
  return aid;
end $$;

-- Appeal decisions: reversing a termination is owner-only and lifts the ban.
create or replace function public.mod_decide_appeal(p_appeal uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.mod_require(); ap public.appeals; d public.moderation_actions;
begin
  select * into ap from public.appeals where id = p_appeal;
  if ap.id is null then raise exception 'appeal_not_found' using errcode = 'P0001'; end if;
  if ap.status in ('upheld', 'reversed') then raise exception 'appeal_decided: this appeal is already decided' using errcode = 'P0001'; end if;
  if p_status not in ('under_review', 'upheld', 'reversed') then raise exception 'mod_invalid: status' using errcode = 'P0001'; end if;
  if ap.user_id = me then raise exception 'mod_self: another moderator must decide your appeal' using errcode = 'P0001'; end if;
  select * into d from public.moderation_actions where id = ap.decision_id;
  if d.action = 'terminate' and p_status = 'reversed' and not public.is_owner() then raise exception 'owner_only: only an owner can reverse a termination' using errcode = 'P0001'; end if;
  update public.appeals set status = p_status, decided_at = case when p_status = 'under_review' then null else now() end,
         decided_by = me, decision_note = left(nullif(btrim(coalesce(p_note, '')), ''), 500) where id = ap.id;
  insert into public.moderation_actions (moderator_id, target_user_id, action, decision_id, appeal_id, note, content_type, content_id)
  values (me, ap.user_id, case p_status when 'under_review' then 'appeal_reviewing' when 'upheld' then 'appeal_upheld' else 'appeal_reversed' end, d.id, ap.id, left(nullif(btrim(coalesce(p_note, '')), ''), 500), d.content_type, d.content_id);
  if p_status = 'reversed' then
    update public.moderation_actions set reversed_at = now() where id = d.id and reversed_at is null;
    if d.action = 'terminate' and not public.acct_terminated(ap.user_id) then delete from public.social_bans where user_id = ap.user_id; end if;
    if d.action = 'remove_content' then
      perform set_config('hybrd.mod', '1', true);
      if d.content_type = 'post' then update public.posts set removed_at = null where id = d.content_id;
      elsif d.content_type = 'comment' then update public.comments set removed_at = null where id = d.content_id;
      elsif d.content_type = 'story' then update public.stories set removed_at = null where id = d.content_id;
      elsif d.content_type = 'activity' then update public.shared_activities set removed_at = null where id = d.content_id;
      elsif d.content_type = 'message' then update public.messages set removed_at = null where id = d.content_id;
      end if;
      perform set_config('hybrd.mod', '', true);
      insert into public.moderation_actions (moderator_id, target_user_id, action, decision_id, appeal_id, content_type, content_id)
      values (me, ap.user_id, 'restore_content', d.id, ap.id, d.content_type, d.content_id);
    end if;
  end if;
end $$;

-- ---------- staff console RPCs ----------
create or replace function public.admin_whoami() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.staff_require();
begin
  return jsonb_build_object('user_id', me, 'role', public.staff_role(), 'email', (select u.email from auth.users u where u.id = me), 'person', public.admin_person(me), 'now', now());
end $$;

create or replace function public.admin_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.staff_require();
  return jsonb_build_object(
    'misconduct_open', (select count(*) from public.support_cases c where c.kind = 'misconduct' and c.status in ('open', 'in_review')),
    'app_issues_open', (select count(*) from public.support_cases c where c.kind = 'app_issue' and c.status in ('open', 'in_review')),
    'reports_open', (select count(*) from public.reports r where r.status in ('open', 'reviewing')) + (select count(*) from public.message_reports m where m.status in ('open', 'reviewing')),
    'appeals_open', (select count(*) from public.appeals p where p.status in ('submitted', 'under_review')),
    'urgent_open', (select count(*) from public.support_cases c where c.priority = 0 and c.status in ('open', 'in_review'))
                 + (select count(*) from public.reports r where r.priority = 0 and r.status in ('open', 'reviewing'))
                 + (select count(*) from public.message_reports m where m.priority = 0 and m.status in ('open', 'reviewing')),
    'unassigned_open', (select count(*) from public.support_cases c where c.status in ('open', 'in_review') and not exists (select 1 from public.case_meta x where x.store = 'case' and x.case_id = c.id and x.assignee_id is not null)),
    'suspended_users', (select count(distinct a.target_user_id) from public.moderation_actions a where a.action = 'suspend' and a.reversed_at is null and a.ends_at > now()),
    'terminated_users', (select count(distinct a.target_user_id) from public.moderation_actions a where a.action = 'terminate' and a.reversed_at is null),
    'verified_users', (select count(*) from public.social_profiles p where p.is_verified),
    'warnings_30d', (select count(*) from public.moderation_actions a where a.action = 'warn' and a.created_at > now() - interval '30 days'),
    'total_users', (select count(*) from auth.users),
    'staff', (select count(*) from public.staff_members),
    'recent', coalesce((select jsonb_agg(x order by x->>'created_at' desc) from (
        select jsonb_build_object('id', a.id, 'action', a.action, 'guideline', a.guideline, 'note', a.note, 'created_at', a.created_at,
                 'moderator', public.admin_person(a.moderator_id), 'target', public.admin_person(a.target_user_id)) x
          from public.moderation_actions a order by a.created_at desc limit 8) z), '[]'::jsonb),
    'now', now());
end $$;

-- Every case in one list. p_kind: misconduct | app_issue | report | all. p_status: active | open | in_review | resolved | dismissed | all.
-- p_assignee: me | none | null (anyone).
create or replace function public.admin_cases(p_kind text default 'all', p_status text default 'active', p_assignee text default null, p_q text default null, p_limit integer default 200) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.staff_require(); q text := lower(nullif(btrim(coalesce(p_q, '')), ''));
begin
  return coalesce((select jsonb_agg(x order by (x->>'priority')::int, x->>'created_at' desc) from (
    select * from (
      select jsonb_build_object('store', 'case', 'id', c.id, 'kind', c.kind, 'category', c.category, 'title', c.title, 'target_type', case when c.subject_user_id is null then null else 'user' end,
               'target_user', public.admin_person(c.subject_user_id), 'reporter', public.admin_person(c.reporter_id), 'status', c.status, 'priority', c.priority,
               'assignee', public.admin_person(m.assignee_id), 'created_at', c.created_at, 'report_count', 1) x, c.status st, m.assignee_id asg,
             lower(c.title || ' ' || c.details || ' ' || coalesce((select p.username || ' ' || p.display_name from public.social_profiles p where p.id = c.subject_user_id), '')) hay
        from public.support_cases c left join public.case_meta m on m.store = 'case' and m.case_id = c.id
       where p_kind in ('all', c.kind)
      union all
      select jsonb_build_object('store', 'social', 'id', r.id, 'kind', 'report', 'category', r.reason, 'title', initcap(r.target_type) || ' report', 'target_type', r.target_type,
               'target_user', public.admin_person(r.target_user_id), 'reporter', public.admin_person(r.reporter_id), 'status', public.admin_status_of('social', r.status), 'priority', r.priority,
               'assignee', public.admin_person(m.assignee_id), 'created_at', r.created_at, 'preview', left(coalesce(r.snapshot->>'text', r.snapshot->>'body', r.details, ''), 140),
               'report_count', (select count(*) from public.reports y where y.target_type = r.target_type and y.target_id = r.target_id and y.status in ('open', 'reviewing'))),
             public.admin_status_of('social', r.status), m.assignee_id,
             lower(r.target_type || ' ' || r.reason || ' ' || coalesce(r.details, '') || ' ' || coalesce((select p.username || ' ' || p.display_name from public.social_profiles p where p.id = r.target_user_id), ''))
        from public.reports r left join public.case_meta m on m.store = 'social' and m.case_id = r.id
       where p_kind in ('all', 'report')
      union all
      select jsonb_build_object('store', 'messages', 'id', r.id, 'kind', 'report', 'category', r.reason, 'title', initcap(r.target_type) || ' report', 'target_type', r.target_type,
               'target_user', public.admin_person(r.target_user_id), 'reporter', public.admin_person(r.reporter_id), 'status', public.admin_status_of('messages', r.status), 'priority', r.priority,
               'assignee', public.admin_person(m.assignee_id), 'created_at', r.created_at, 'preview', left(coalesce(r.details, ''), 140), 'report_count', 1),
             public.admin_status_of('messages', r.status), m.assignee_id,
             lower(r.target_type || ' ' || r.reason || ' ' || coalesce(r.details, '') || ' ' || coalesce((select p.username || ' ' || p.display_name from public.social_profiles p where p.id = r.target_user_id), ''))
        from public.message_reports r left join public.case_meta m on m.store = 'messages' and m.case_id = r.id
       where p_kind in ('all', 'report')
    ) u
    where (p_status = 'all' or (p_status = 'active' and u.st in ('open', 'in_review')) or u.st = p_status)
      and (p_assignee is null or (p_assignee = 'me' and u.asg = me) or (p_assignee = 'none' and u.asg is null))
      and (q is null or u.hay like '%' || q || '%')
    order by (u.x->>'priority')::int, u.x->>'created_at' desc
    limit greatest(1, least(coalesce(p_limit, 200), 500))) z), '[]'::jsonb);
end $$;

create or replace function public.admin_case(p_store text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.staff_require(); j jsonb; target uuid;
begin
  if p_store = 'case' then
    select jsonb_build_object('store', 'case', 'id', c.id, 'kind', c.kind, 'category', c.category, 'title', c.title, 'details', c.details, 'occurred_at', c.occurred_at,
             'context', c.context, 'status', c.status, 'priority', c.priority, 'resolution_note', c.resolution_note, 'created_at', c.created_at, 'resolved_at', c.resolved_at,
             'reporter', public.admin_person(c.reporter_id), 'target_type', case when c.subject_user_id is null then null else 'user' end), c.subject_user_id
      into j, target from public.support_cases c where c.id = p_id;
  elsif p_store = 'social' then
    select jsonb_build_object('store', 'social', 'id', r.id, 'kind', 'report', 'category', r.reason, 'title', initcap(r.target_type) || ' report', 'details', r.details,
             'snapshot', r.snapshot, 'target_type', r.target_type, 'target_id', r.target_id, 'status', public.admin_status_of('social', r.status), 'priority', r.priority,
             'created_at', r.created_at, 'resolved_at', r.reviewed_at, 'reporter', public.admin_person(r.reporter_id),
             'report_count', (select count(*) from public.reports y where y.target_type = r.target_type and y.target_id = r.target_id),
             'content_removed', case r.target_type when 'post' then (select x.removed_at is not null from public.posts x where x.id = r.target_id)
                                                   when 'comment' then (select x.removed_at is not null from public.comments x where x.id = r.target_id)
                                                   when 'story' then (select x.removed_at is not null from public.stories x where x.id = r.target_id)
                                                   when 'activity' then (select x.removed_at is not null from public.shared_activities x where x.id = r.target_id) else null end), r.target_user_id
      into j, target from public.reports r where r.id = p_id;
  elsif p_store = 'messages' then
    select jsonb_build_object('store', 'messages', 'id', r.id, 'kind', 'report', 'category', r.reason, 'title', initcap(r.target_type) || ' report', 'details', r.details,
             'snapshot', r.snapshot, 'target_type', r.target_type, 'target_id', coalesce(r.message_id, r.conversation_id), 'conversation_id', r.conversation_id,
             'status', public.admin_status_of('messages', r.status), 'priority', r.priority, 'created_at', r.created_at, 'resolved_at', r.reviewed_at,
             'reporter', public.admin_person(r.reporter_id), 'report_count', 1,
             'content_removed', case when r.message_id is null then null else (select x.removed_at is not null from public.messages x where x.id = r.message_id) end), r.target_user_id
      into j, target from public.message_reports r where r.id = p_id;
  else raise exception 'admin_invalid: store' using errcode = 'P0001'; end if;
  if j is null then raise exception 'admin_not_found: case not found' using errcode = 'P0001'; end if;
  return j || jsonb_build_object(
    'assignee', public.admin_person((select m.assignee_id from public.case_meta m where m.store = p_store and m.case_id = p_id)),
    'target_user', case when target is null then null else public.admin_person(target) || jsonb_build_object('status', public.admin_user_status(target),
        'warnings', (select count(*) from public.moderation_actions a where a.target_user_id = target and a.action = 'warn' and a.reversed_at is null),
        'staff_role', (select s.role from public.staff_members s where s.user_id = target)) end,
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'body', e.body, 'data', e.data, 'created_at', e.created_at, 'actor', public.admin_person(e.actor_id)) order by e.created_at)
        from public.case_events e where e.store = p_store and e.case_id = p_id), '[]'::jsonb),
    'actions', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'guideline', a.guideline, 'note', a.note, 'internal_note', a.internal_note,
        'ends_at', a.ends_at, 'reversed_at', a.reversed_at, 'created_at', a.created_at, 'moderator', public.admin_person(a.moderator_id)) order by a.created_at desc)
        from public.moderation_actions a where a.report_store = p_store and a.report_id = p_id), '[]'::jsonb));
end $$;

create or replace function public.admin_case_update(p_store text, p_id uuid, p_status text default null, p_assignee uuid default null, p_unassign boolean default false, p_resolution text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.staff_require(); old_asg uuid;
begin
  if not public.admin_case_exists(p_store, p_id) then raise exception 'admin_not_found: case not found' using errcode = 'P0001'; end if;
  if p_assignee is not null or p_unassign then
    if p_assignee is not null and not exists (select 1 from public.staff_members s where s.user_id = p_assignee) then raise exception 'admin_invalid: cases can only be assigned to staff' using errcode = 'P0001'; end if;
    select m.assignee_id into old_asg from public.case_meta m where m.store = p_store and m.case_id = p_id;
    insert into public.case_meta (store, case_id, assignee_id, updated_at) values (p_store, p_id, case when p_unassign then null else p_assignee end, now())
    on conflict (store, case_id) do update set assignee_id = excluded.assignee_id, updated_at = now();
    perform public.admin_case_log(p_store, p_id, 'assign', null, jsonb_build_object('from', old_asg, 'to', case when p_unassign then null else p_assignee end,
      'to_name', case when p_unassign then null else public.admin_person(p_assignee)->>'name' end));
  end if;
  if p_resolution is not null then
    if p_store <> 'case' then raise exception 'admin_invalid: only claims and app issues have a reply to the reporter' using errcode = 'P0001'; end if;
    if char_length(p_resolution) > 1000 then raise exception 'admin_invalid: reply is too long' using errcode = 'P0001'; end if;
    update public.support_cases set resolution_note = nullif(btrim(p_resolution), ''), updated_at = now() where id = p_id;
    perform public.admin_case_log(p_store, p_id, 'note', p_resolution, jsonb_build_object('visible_to_reporter', true));
  end if;
  if p_status is not null then
    perform public.admin_case_set_status(p_store, p_id, p_status);
    perform public.admin_case_log(p_store, p_id, 'status', null, jsonb_build_object('to', p_status));
  end if;
end $$;

create or replace function public.admin_case_note(p_store text, p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.staff_require();
  if not public.admin_case_exists(p_store, p_id) then raise exception 'admin_not_found: case not found' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then raise exception 'admin_invalid: write a note (up to 2,000 characters)' using errcode = 'P0001'; end if;
  perform public.admin_case_log(p_store, p_id, 'note', p_body);
end $$;

-- Warn | restrict_messaging | suspend | terminate. Terminations are owner-only. Optionally linked to a case, which is then resolved.
create or replace function public.admin_enforce(p_user uuid, p_action text, p_guideline text, p_note text, p_internal text default null, p_days integer default null,
  p_store text default null, p_case uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.staff_require(); my_role text := public.staff_role(); their_role text; ends timestamptz; aid uuid;
begin
  if p_action not in ('warn', 'restrict_messaging', 'suspend', 'terminate') then raise exception 'admin_invalid: action' using errcode = 'P0001'; end if;
  if p_action = 'terminate' and my_role <> 'owner' then raise exception 'owner_only: only an owner can terminate an account' using errcode = 'P0001'; end if;
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then raise exception 'admin_not_found: account not found' using errcode = 'P0001'; end if;
  if p_user = me then raise exception 'mod_self: you can''t take action on your own account' using errcode = 'P0001'; end if;
  select s.role into their_role from public.staff_members s where s.user_id = p_user;
  if their_role = 'owner' or (their_role is not null and my_role <> 'owner') then raise exception 'staff_target: remove them from staff first (owners only)' using errcode = 'P0001'; end if;
  if p_guideline is null or p_guideline not in ('respect', 'hate', 'sexual', 'minors', 'self_harm', 'violence', 'spam', 'authentic', 'privacy') then raise exception 'mod_guideline: choose the guideline that was broken' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_note, ''))) not between 5 and 500 then raise exception 'admin_note: write the message the person will see (5 to 500 characters)' using errcode = 'P0001'; end if;
  if p_action in ('restrict_messaging', 'suspend') then
    if coalesce(p_days, 0) not between 1 and 365 then raise exception 'mod_days: choose 1 to 365 days' using errcode = 'P0001'; end if;
    ends := now() + make_interval(days => p_days);
  end if;
  if p_action = 'terminate' and public.acct_terminated(p_user) then raise exception 'admin_already: this account is already terminated' using errcode = 'P0001'; end if;
  if p_case is not null and (p_store is null or not public.admin_case_exists(p_store, p_case)) then raise exception 'admin_not_found: case not found' using errcode = 'P0001'; end if;
  insert into public.moderation_actions (moderator_id, target_user_id, action, guideline, note, internal_note, report_store, report_id, ends_at)
  values (me, p_user, p_action, p_guideline, left(btrim(p_note), 500), left(nullif(btrim(coalesce(p_internal, '')), ''), 1000), p_store, p_case, ends)
  returning id into aid;
  if p_action = 'terminate' then
    insert into public.social_bans (user_id, reason) values (p_user, left(btrim(p_note), 500)) on conflict (user_id) do update set reason = excluded.reason, created_at = now();
  end if;
  if p_case is not null then
    perform public.admin_case_log(p_store, p_case, 'action', p_internal, jsonb_build_object('action', p_action, 'decision_id', aid, 'days', p_days, 'guideline', p_guideline));
    perform public.admin_case_set_status(p_store, p_case, 'resolved');
    perform public.admin_case_log(p_store, p_case, 'status', null, jsonb_build_object('to', 'resolved'));
  end if;
  return aid;
end $$;

-- Lift a suspension / messaging restriction, withdraw a warning, or (owners) reinstate a terminated account.
create or replace function public.admin_lift(p_decision uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.staff_require(); d public.moderation_actions; aid uuid;
begin
  select * into d from public.moderation_actions a where a.id = p_decision;
  if d.id is null or d.action not in ('warn', 'restrict_messaging', 'suspend', 'terminate') then raise exception 'admin_not_found: decision not found' using errcode = 'P0001'; end if;
  if d.reversed_at is not null then raise exception 'admin_already: this was already lifted' using errcode = 'P0001'; end if;
  if d.action in ('restrict_messaging', 'suspend') and d.ends_at <= now() then raise exception 'admin_already: this has already ended' using errcode = 'P0001'; end if;
  if d.action = 'terminate' and not public.is_owner() then raise exception 'owner_only: only an owner can reinstate an account' using errcode = 'P0001'; end if;
  if d.target_user_id = me then raise exception 'mod_self: another staff member must handle your account' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 5 and 500 then raise exception 'admin_note: give a reason (5 to 500 characters)' using errcode = 'P0001'; end if;
  update public.moderation_actions set reversed_at = now() where id = d.id;
  insert into public.moderation_actions (moderator_id, target_user_id, action, decision_id, note)
  values (me, d.target_user_id, case when d.action = 'terminate' then 'reinstate' else 'lift' end, d.id, left(btrim(p_reason), 500)) returning id into aid;
  if d.action = 'terminate' and not public.acct_terminated(d.target_user_id) then delete from public.social_bans where user_id = d.target_user_id; end if;
  return aid;
end $$;

-- User directory. p_filter: all | suspended | terminated | verified | warned | restricted | staff. Emails are shown to owners only.
create or replace function public.admin_users(p_q text default null, p_filter text default 'all', p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.staff_require(); own boolean := public.is_owner(); q text := lower(nullif(btrim(coalesce(p_q, '')), ''));
begin
  return coalesce((select jsonb_agg(x) from (
    select jsonb_build_object('id', u.id, 'username', p.username, 'display_name', p.display_name, 'avatar_path', p.avatar_path, 'verified', coalesce(p.is_verified, false),
             'status', public.admin_user_status(u.id), 'staff_role', s.role, 'has_profile', p.id is not null, 'created_at', u.created_at,
             'email', case when own then u.email else null end,
             'suspended_until', (select max(a.ends_at) from public.moderation_actions a where a.target_user_id = u.id and a.action = 'suspend' and a.reversed_at is null and a.ends_at > now()),
             'warnings', (select count(*) from public.moderation_actions a where a.target_user_id = u.id and a.action = 'warn' and a.reversed_at is null),
             'open_reports', (select count(*) from public.reports r where r.target_user_id = u.id and r.status in ('open', 'reviewing'))
                           + (select count(*) from public.message_reports r where r.target_user_id = u.id and r.status in ('open', 'reviewing'))
                           + (select count(*) from public.support_cases c where c.subject_user_id = u.id and c.status in ('open', 'in_review'))) x
      from auth.users u left join public.social_profiles p on p.id = u.id left join public.staff_members s on s.user_id = u.id
     where (q is null or p.username like q || '%' or lower(p.display_name) like '%' || q || '%' or (own and lower(u.email) like '%' || q || '%') or u.id::text = q)
       and (coalesce(p_filter, 'all') = 'all'
            or (p_filter = 'verified' and p.is_verified)
            or (p_filter = 'staff' and s.role is not null)
            or (p_filter = 'terminated' and public.acct_terminated(u.id))
            or (p_filter = 'suspended' and exists (select 1 from public.moderation_actions a where a.target_user_id = u.id and a.action = 'suspend' and a.reversed_at is null and a.ends_at > now()))
            or (p_filter = 'restricted' and public.acct_msg_restricted(u.id))
            or (p_filter = 'warned' and exists (select 1 from public.moderation_actions a where a.target_user_id = u.id and a.action = 'warn' and a.reversed_at is null)))
     order by p.username nulls last, u.created_at desc
     limit greatest(1, least(coalesce(p_limit, 50), 200))) z), '[]'::jsonb);
end $$;

create or replace function public.admin_user(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.staff_require(); own boolean := public.is_owner(); j jsonb;
begin
  select jsonb_build_object('id', u.id, 'username', p.username, 'display_name', p.display_name, 'avatar_path', p.avatar_path, 'public_bio', p.public_bio,
           'verified', coalesce(p.is_verified, false), 'verified_at', p.verified_at, 'has_profile', p.id is not null, 'privacy', p.privacy, 'is_minor', coalesce(p.is_minor, false),
           'friend_count', coalesce(p.friend_count, 0), 'post_count', coalesce(p.post_count, 0), 'created_at', u.created_at,
           'email', case when own then u.email else null end, 'status', public.admin_user_status(u.id), 'staff_role', s.role)
    into j from auth.users u left join public.social_profiles p on p.id = u.id left join public.staff_members s on s.user_id = u.id where u.id = p_user;
  if j is null then raise exception 'admin_not_found: account not found' using errcode = 'P0001'; end if;
  return j || jsonb_build_object(
    'decisions', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'guideline', a.guideline, 'note', a.note, 'internal_note', a.internal_note,
        'content_type', a.content_type, 'content_preview', a.content_preview, 'ends_at', a.ends_at, 'reversed_at', a.reversed_at, 'acknowledged_at', a.acknowledged_at,
        'decision_id', a.decision_id, 'report_store', a.report_store, 'report_id', a.report_id, 'created_at', a.created_at, 'moderator', public.admin_person(a.moderator_id),
        'appeal', (select jsonb_build_object('id', ap.id, 'status', ap.status, 'body', ap.body, 'created_at', ap.created_at) from public.appeals ap where ap.decision_id = a.id))
        order by a.created_at desc) from public.moderation_actions a where a.target_user_id = p_user), '[]'::jsonb),
    'cases', coalesce((select jsonb_agg(c order by c->>'created_at' desc) from (
        select jsonb_build_object('store', 'case', 'id', c.id, 'kind', c.kind, 'category', c.category, 'title', c.title, 'status', c.status, 'priority', c.priority, 'created_at', c.created_at) c
          from public.support_cases c where c.subject_user_id = p_user
        union all
        select jsonb_build_object('store', 'social', 'id', r.id, 'kind', 'report', 'category', r.reason, 'title', initcap(r.target_type) || ' report', 'status', public.admin_status_of('social', r.status), 'priority', r.priority, 'created_at', r.created_at)
          from public.reports r where r.target_user_id = p_user
        union all
        select jsonb_build_object('store', 'messages', 'id', r.id, 'kind', 'report', 'category', r.reason, 'title', initcap(r.target_type) || ' report', 'status', public.admin_status_of('messages', r.status), 'priority', r.priority, 'created_at', r.created_at)
          from public.message_reports r where r.target_user_id = p_user
        limit 100) z), '[]'::jsonb),
    'filed', (select count(*) from public.support_cases c where c.reporter_id = p_user) + (select count(*) from public.reports r where r.reporter_id = p_user)
           + (select count(*) from public.message_reports r where r.reporter_id = p_user));
end $$;

-- The verified checkmark (owners only). The person needs a Friends & Stories profile, which is where names appear.
create or replace function public.admin_set_verified(p_user uuid, p_on boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.staff_require(true);
begin
  if not exists (select 1 from public.social_profiles p where p.id = p_user) then raise exception 'admin_no_profile: this account has no public profile yet' using errcode = 'P0001'; end if;
  if p_on and public.acct_terminated(p_user) then raise exception 'admin_invalid: reinstate the account before verifying it' using errcode = 'P0001'; end if;
  update public.social_profiles set is_verified = p_on, verified_at = case when p_on then now() else null end where id = p_user and is_verified is distinct from p_on;
  if not found then return; end if;
  insert into public.moderation_actions (moderator_id, target_user_id, action, internal_note) values (me, p_user, case when p_on then 'verify' else 'unverify' end, left(nullif(btrim(coalesce(p_note, '')), ''), 1000));
end $$;

create or replace function public.admin_log(p_limit integer default 100, p_user uuid default null, p_before timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.staff_require();
  return coalesce((select jsonb_agg(x order by x->>'created_at' desc) from (
    select jsonb_build_object('id', a.id, 'action', a.action, 'guideline', a.guideline, 'note', a.note, 'internal_note', a.internal_note, 'ends_at', a.ends_at,
             'reversed_at', a.reversed_at, 'content_type', a.content_type, 'report_store', a.report_store, 'report_id', a.report_id, 'decision_id', a.decision_id,
             'created_at', a.created_at, 'moderator', public.admin_person(a.moderator_id), 'target', public.admin_person(a.target_user_id)) x
      from public.moderation_actions a
     where (p_user is null or a.target_user_id = p_user or a.moderator_id = p_user) and (p_before is null or a.created_at < p_before)
     order by a.created_at desc limit greatest(1, least(coalesce(p_limit, 100), 500))) z), '[]'::jsonb);
end $$;

-- ---------- staff management (owners only; anyone on staff can see the list for assigning cases) ----------
create or replace function public.admin_staff() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare own boolean;
begin
  perform public.staff_require(); own := public.is_owner();
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'role', s.role, 'created_at', s.created_at, 'person', public.admin_person(s.user_id),
           'email', case when own or s.user_id = auth.uid() then u.email else null end, 'added_by', public.admin_person(s.added_by)) order by s.role desc, s.created_at)
    from public.staff_members s join auth.users u on u.id = s.user_id), '[]'::jsonb);
end $$;

create or replace function public.admin_add_staff(p_email text, p_role text default 'moderator') returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.staff_require(true); uid uuid;
begin
  if p_role not in ('owner', 'moderator') then raise exception 'admin_invalid: role' using errcode = 'P0001'; end if;
  select u.id into uid from auth.users u where lower(u.email) = lower(btrim(coalesce(p_email, ''))) limit 1;
  if uid is null then raise exception 'staff_no_account: ask them to create a HYBRD account with this email first' using errcode = 'P0001'; end if;
  if exists (select 1 from public.staff_members s where s.user_id = uid) then raise exception 'staff_exists: already on staff' using errcode = 'P0001'; end if;
  if public.acct_terminated(uid) then raise exception 'admin_invalid: this account is terminated' using errcode = 'P0001'; end if;
  insert into public.staff_members (user_id, role, added_by) values (uid, p_role, me);
  insert into public.moderation_actions (moderator_id, target_user_id, action, internal_note) values (me, uid, 'staff_add', p_role);
  return uid;
end $$;

create or replace function public.admin_set_staff_role(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.staff_require(true); cur text;
begin
  if p_role not in ('owner', 'moderator') then raise exception 'admin_invalid: role' using errcode = 'P0001'; end if;
  select s.role into cur from public.staff_members s where s.user_id = p_user for update;
  if cur is null then raise exception 'admin_not_found: not on staff' using errcode = 'P0001'; end if;
  if cur = p_role then return; end if;
  if cur = 'owner' and (select count(*) from public.staff_members s where s.role = 'owner') <= 1 then raise exception 'staff_last_owner: HYBRD needs at least one owner' using errcode = 'P0001'; end if;
  update public.staff_members set role = p_role, updated_at = now() where user_id = p_user;
  insert into public.moderation_actions (moderator_id, target_user_id, action, internal_note) values (me, p_user, 'staff_role', cur || ' → ' || p_role);
end $$;

create or replace function public.admin_remove_staff(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.staff_require(true); cur text;
begin
  select s.role into cur from public.staff_members s where s.user_id = p_user for update;
  if cur is null then raise exception 'admin_not_found: not on staff' using errcode = 'P0001'; end if;
  if cur = 'owner' and (select count(*) from public.staff_members s where s.role = 'owner') <= 1 then raise exception 'staff_last_owner: HYBRD needs at least one owner' using errcode = 'P0001'; end if;
  delete from public.staff_members where user_id = p_user;
  delete from public.case_meta where assignee_id = p_user;
  insert into public.moderation_actions (moderator_id, target_user_id, action, internal_note) values (me, p_user, 'staff_remove', cur);
end $$;

-- First owner (SQL editor / service role only — never callable from the app):  select public.admin_bootstrap_owner('you@email');
create or replace function public.admin_bootstrap_owner(p_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  select u.id into uid from auth.users u where lower(u.email) = lower(btrim(coalesce(p_email, ''))) limit 1;
  if uid is null then raise exception 'staff_no_account: create a HYBRD account with this email first, then run this again' using errcode = 'P0001'; end if;
  insert into public.staff_members (user_id, role) values (uid, 'owner') on conflict (user_id) do update set role = 'owner', updated_at = now();
  insert into public.moderation_actions (moderator_id, target_user_id, action, internal_note) values (null, uid, 'staff_add', 'owner (bootstrap from SQL editor)');
  return uid;
end $$;

-- ---------- function access ----------
revoke execute on function public.staff_require(boolean), public.acct_terminated(uuid), public.admin_person(uuid), public.admin_user_status(uuid),
  public.admin_case_log(text, uuid, text, text, jsonb), public.admin_case_exists(text, uuid), public.admin_case_set_status(text, uuid, text),
  public.admin_bootstrap_owner(text), public.social_profiles_protect_verified() from public, anon, authenticated;
revoke execute on function public.staff_role(), public.is_staff(), public.is_owner(), public.support_submit(text, text, text, text, uuid, timestamptz, jsonb),
  public.support_my_cases(), public.account_ack_warning(uuid), public.admin_whoami(), public.admin_dashboard(), public.admin_cases(text, text, text, text, integer),
  public.admin_case(text, uuid), public.admin_case_update(text, uuid, text, uuid, boolean, text), public.admin_case_note(text, uuid, text),
  public.admin_enforce(uuid, text, text, text, text, integer, text, uuid), public.admin_lift(uuid, text), public.admin_users(text, text, integer), public.admin_user(uuid),
  public.admin_set_verified(uuid, boolean, text), public.admin_log(integer, uuid, timestamptz), public.admin_staff(), public.admin_add_staff(text, text),
  public.admin_set_staff_role(uuid, text), public.admin_remove_staff(uuid) from public, anon;
grant execute on function public.staff_role(), public.is_staff(), public.is_owner(), public.support_submit(text, text, text, text, uuid, timestamptz, jsonb),
  public.support_my_cases(), public.account_ack_warning(uuid), public.admin_whoami(), public.admin_dashboard(), public.admin_cases(text, text, text, text, integer),
  public.admin_case(text, uuid), public.admin_case_update(text, uuid, text, uuid, boolean, text), public.admin_case_note(text, uuid, text),
  public.admin_enforce(uuid, text, text, text, text, integer, text, uuid), public.admin_lift(uuid, text), public.admin_users(text, text, integer), public.admin_user(uuid),
  public.admin_set_verified(uuid, boolean, text), public.admin_log(integer, uuid, timestamptz), public.admin_staff(), public.admin_add_staff(text, text),
  public.admin_set_staff_role(uuid, text), public.admin_remove_staff(uuid) to authenticated;
grant execute on function public.admin_bootstrap_owner(text) to service_role;
-- acct_suspended() keeps the access it had (not callable by app users); is_moderator() stays callable (it only answers for yourself).

-- Check: the admin tables should show rowsecurity = true
select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename in ('staff_members', 'support_cases', 'case_meta', 'case_events');

-- =====================================================================================================================
-- OWNER CODE SECTION (v1.9, added 16 Dec 2026 — safe to re-run; SETUP.md §18). Powers HYBRD Staff › Code (/hybrd/admin/code):
--   * A second lock in front of the source browser: its own username + password, chosen by an owner inside the console
--     the first time (nothing is invented or shipped in the app). Only a bcrypt hash is stored (pgcrypto, cost 10).
--   * Every check runs here, in SECURITY DEFINER functions that first require the caller to be a signed-in OWNER
--     (staff_require(true)). Moderators and app users get owner_only / not_staff. No table is readable through the API.
--   * Failed attempts are rate limited: 5 wrong tries in 15 minutes lock that owner out for 15 minutes; 10 wrong tries
--     from anyone in 15 minutes lock everyone out for 15 minutes; 15 wrong tries in 24 hours lock that owner out for an
--     hour. Wrong tries are recorded even though the call "fails" (the functions return {ok:false} instead of raising,
--     so the attempt row is not rolled back).
--   * Unlocking returns a random session token (only its SHA-256 is stored). It expires after 10 minutes without use and
--     60 minutes at most; unlocking again (any device) ends the previous session; the console also ends it when you
--     leave the Code section. Saving or reverting a draft needs the token AND the lock username + password again.
--   * Saved edits are DRAFTS (code_drafts): who, when, which file, the build it was based on. Nothing here changes the
--     live site; drafts reach it only through the normal, owner-approved build + deploy.
--   * Forgot the lock password? In the Supabase SQL editor: select public.code_lock_reset();  (then set a new one in the
--     console). After a deploy that includes drafts: select public.code_drafts_mark_deployed(array['<draft id>']::uuid[]);
-- =====================================================================================================================
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.code_lock (
  id          smallint primary key default 1,
  username    text not null,
  pw_hash     text not null,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_by  uuid references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now()
);
alter table public.code_lock drop constraint if exists code_lock_single_chk;
alter table public.code_lock add constraint code_lock_single_chk check (id = 1);
create index if not exists code_lock_created_by_idx on public.code_lock (created_by);
create index if not exists code_lock_updated_by_idx on public.code_lock (updated_by);

create table if not exists public.code_lock_attempts (
  id          bigint generated always as identity primary key,
  user_id     uuid references auth.users (id) on delete cascade,
  purpose     text not null,
  ok          boolean not null,
  created_at  timestamptz not null default now()
);
create index if not exists code_lock_attempts_user_idx on public.code_lock_attempts (user_id, created_at desc);
create index if not exists code_lock_attempts_fail_idx on public.code_lock_attempts (created_at desc) where not ok;

create table if not exists public.code_sessions (
  token_hash    text primary key,
  user_id       uuid not null references auth.users (id) on delete cascade,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  expires_at    timestamptz not null,
  ended_at      timestamptz
);
create index if not exists code_sessions_user_idx on public.code_sessions (user_id);

create table if not exists public.code_drafts (
  id           uuid primary key default gen_random_uuid(),
  path         text not null,
  base_sha     text,
  base_build   text,
  content      text not null,
  content_sha  text not null,
  note         text,
  author       uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  status       text not null default 'draft',
  reverted_by  uuid references auth.users (id) on delete set null,
  reverted_at  timestamptz,
  deployed_at  timestamptz
);
alter table public.code_drafts drop constraint if exists code_drafts_status_chk;
alter table public.code_drafts add constraint code_drafts_status_chk check (status in ('draft', 'reverted', 'deployed'));
alter table public.code_drafts drop constraint if exists code_drafts_size_chk;
alter table public.code_drafts add constraint code_drafts_size_chk check (octet_length(content) <= 600000 and char_length(path) between 1 and 300 and char_length(coalesce(note, '')) <= 300);
create index if not exists code_drafts_path_idx on public.code_drafts (path, created_at desc);
create index if not exists code_drafts_author_idx on public.code_drafts (author);
create index if not exists code_drafts_reverted_by_idx on public.code_drafts (reverted_by);

alter table public.code_lock enable row level security;
alter table public.code_lock_attempts enable row level security;
alter table public.code_sessions enable row level security;
alter table public.code_drafts enable row level security;
-- No policies on purpose: nothing is readable or writable through the API; only the functions below touch these tables.
revoke all on public.code_lock, public.code_lock_attempts, public.code_sessions, public.code_drafts from anon, authenticated;

-- ---------- internals (not callable through the API) ----------
-- When failed attempts lock this owner (or everyone) out, the time the lock opens again; otherwise null.
create or replace function public.code_lock_blocked_until(u uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select greatest(
    (select case when count(*) >= 5 then max(a.created_at) + interval '15 minutes' end from public.code_lock_attempts a
      where a.user_id = u and not a.ok and a.created_at > now() - interval '15 minutes'),
    (select case when count(*) >= 10 then max(a.created_at) + interval '15 minutes' end from public.code_lock_attempts a
      where not a.ok and a.created_at > now() - interval '15 minutes'),
    (select case when count(*) >= 15 then max(a.created_at) + interval '1 hour' end from public.code_lock_attempts a
      where a.user_id = u and not a.ok and a.created_at > now() - interval '24 hours')
  )
$$;

create or replace function public.code_lock_validate(p_username text, p_password text) returns text
language plpgsql immutable set search_path = '' as $$
declare un text := lower(btrim(coalesce(p_username, '')));
begin
  if un !~ '^[a-z0-9._-]{3,40}$' then raise exception 'code_lock_username: use 3 to 40 letters, numbers, dots, dashes or underscores' using errcode = 'P0001'; end if;
  if char_length(coalesce(p_password, '')) < 12 or char_length(p_password) > 200 then raise exception 'code_lock_password: use at least 12 characters' using errcode = 'P0001'; end if;
  if lower(p_password) = un or position(un in lower(p_password)) > 0 then raise exception 'code_lock_password: the password can''t contain the username' using errcode = 'P0001'; end if;
  return un;
end $$;

-- Checks the lock username + password for owner u, records the attempt, never raises for wrong credentials.
create or replace function public.code_lock_verify(u uuid, p_username text, p_password text, p_purpose text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare l public.code_lock; blocked timestamptz; good boolean; fails int;
begin
  select * into l from public.code_lock where id = 1;
  if not found then return jsonb_build_object('ok', false, 'error', 'code_lock_not_set'); end if;
  blocked := public.code_lock_blocked_until(u);
  if blocked > now() then return jsonb_build_object('ok', false, 'error', 'code_lock_blocked', 'locked_until', blocked, 'attempts_left', 0); end if;
  -- bcrypt runs whatever the username, so a wrong username takes as long as a wrong password.
  good := (extensions.crypt(coalesce(p_password, ''), l.pw_hash) = l.pw_hash) and lower(btrim(coalesce(p_username, ''))) = l.username;
  insert into public.code_lock_attempts (user_id, purpose, ok) values (u, p_purpose, good);
  if good then return jsonb_build_object('ok', true); end if;
  blocked := public.code_lock_blocked_until(u);
  select count(*) into fails from public.code_lock_attempts a where a.user_id = u and not a.ok and a.created_at > now() - interval '15 minutes';
  return jsonb_build_object('ok', false, 'error', case when blocked > now() then 'code_lock_blocked' else 'code_lock_bad' end,
    'locked_until', case when blocked > now() then blocked end, 'attempts_left', case when blocked > now() then 0 else greatest(0, 5 - fails) end);
end $$;

-- New unlock session for owner u (ends their other sessions). Returns the token once; only its hash is kept.
create or replace function public.code_session_new(u uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare tok text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  update public.code_sessions set ended_at = now() where user_id = u and ended_at is null;
  delete from public.code_sessions where coalesce(ended_at, expires_at) < now() - interval '7 days';
  insert into public.code_sessions (token_hash, user_id, expires_at) values (encode(extensions.digest(tok, 'sha256'), 'hex'), u, now() + interval '60 minutes');
  return jsonb_build_object('ok', true, 'token', tok, 'idle_expires_at', now() + interval '10 minutes', 'expires_at', now() + interval '60 minutes');
end $$;

-- Raises code_locked unless p_token is the caller's live session (and the caller is still an owner). Extends the idle timer.
create or replace function public.code_session_require(p_token text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare u uuid := public.staff_require(true); s public.code_sessions;
begin
  select * into s from public.code_sessions where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') for update;
  if not found or s.user_id <> u or s.ended_at is not null or s.expires_at <= now() or s.last_seen_at < now() - interval '10 minutes' then
    raise exception 'code_locked: the Code section locked itself, unlock it again' using errcode = 'P0001';
  end if;
  update public.code_sessions set last_seen_at = now() where token_hash = s.token_hash;
  return u;
end $$;

create or replace function public.code_draft_json(d public.code_drafts, with_content boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', d.id, 'path', d.path, 'base_sha', d.base_sha, 'base_build', d.base_build, 'content_sha', d.content_sha,
    'size', octet_length(d.content), 'note', d.note, 'author', public.admin_person(d.author), 'created_at', d.created_at, 'status', d.status,
    'reverted_by', public.admin_person(d.reverted_by), 'reverted_at', d.reverted_at, 'deployed_at', d.deployed_at)
    || case when with_content then jsonb_build_object('content', d.content) else '{}'::jsonb end
$$;

-- ---------- owner RPCs ----------
-- Is the lock set up, is this owner locked out, and is p_token (if given) still unlocked? Never reveals the username.
create or replace function public.code_lock_status(p_token text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := public.staff_require(true); blocked timestamptz := public.code_lock_blocked_until(u); s public.code_sessions;
begin
  if p_token is not null then select * into s from public.code_sessions where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex'); end if;
  return jsonb_build_object('configured', exists (select 1 from public.code_lock where id = 1),
    'locked_until', case when blocked > now() then blocked end,
    'unlocked', coalesce(s.user_id = u and s.ended_at is null and s.expires_at > now() and s.last_seen_at > now() - interval '10 minutes', false),
    'idle_minutes', 10, 'max_minutes', 60);
end $$;

-- First-time setup, inside the console. Only when no lock exists yet (change it later with code_lock_change).
create or replace function public.code_lock_setup(p_username text, p_password text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare u uuid := public.staff_require(true); un text := public.code_lock_validate(p_username, p_password); n int;
begin
  insert into public.code_lock (id, username, pw_hash, created_by, updated_by) values (1, un, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), u, u)
    on conflict (id) do nothing;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'code_lock_exists: the Code lock is already set up, unlock it with its username and password' using errcode = 'P0001'; end if;
  insert into public.code_lock_attempts (user_id, purpose, ok) values (u, 'setup', true);
  return public.code_session_new(u);
end $$;

create or replace function public.code_unlock(p_username text, p_password text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare u uuid := public.staff_require(true); r jsonb := public.code_lock_verify(u, p_username, p_password, 'unlock');
begin
  if not (r->>'ok')::boolean then return r; end if;
  return public.code_session_new(u);
end $$;

create or replace function public.code_relock(p_token text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare u uuid := public.staff_require(true);
begin
  update public.code_sessions set ended_at = now() where user_id = u and ended_at is null and token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
end $$;

create or replace function public.code_lock_change(p_token text, p_username text, p_password text, p_new_username text, p_new_password text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare u uuid := public.code_session_require(p_token); un text := public.code_lock_validate(p_new_username, p_new_password); r jsonb;
begin
  r := public.code_lock_verify(u, p_username, p_password, 'change');
  if not (r->>'ok')::boolean then return r; end if;
  update public.code_lock set username = un, pw_hash = extensions.crypt(p_new_password, extensions.gen_salt('bf', 10)), updated_by = u, updated_at = now() where id = 1;
  -- Every other unlocked session (other devices, other owners) ends; this one stays open.
  update public.code_sessions set ended_at = now() where ended_at is null and token_hash <> encode(extensions.digest(p_token, 'sha256'), 'hex');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.code_drafts_list(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public.code_session_require(p_token);
  return coalesce((select jsonb_agg(public.code_draft_json(d, false) order by d.created_at desc)
    from (select * from public.code_drafts order by created_at desc limit 1000) d), '[]'::jsonb);
end $$;

create or replace function public.code_draft_get(p_token text, p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare d public.code_drafts;
begin
  perform public.code_session_require(p_token);
  select * into d from public.code_drafts where id = p_id;
  if not found then raise exception 'admin_not_found: draft not found' using errcode = 'P0001'; end if;
  return public.code_draft_json(d, true);
end $$;

-- Saves a new draft revision of one file. Needs the unlocked session AND the lock username + password again.
create or replace function public.code_draft_save(p_token text, p_username text, p_password text, p_path text, p_content text,
  p_base_sha text, p_base_build text, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare u uuid := public.code_session_require(p_token); r jsonb; d public.code_drafts; p text := btrim(coalesce(p_path, ''));
begin
  if p !~ '^[A-Za-z0-9_@+-][A-Za-z0-9._@+/ -]*$' or p ~ '(^|/)\.\.?(/|$)' or p ~ '//' or char_length(p) > 300
     or p ~* '(^|/)\.env' or p ~* '(^|/)(node_modules|dist|\.git)(/|$)' then
    raise exception 'code_path: that file path isn''t allowed' using errcode = 'P0001';
  end if;
  if p_content is null or octet_length(p_content) > 600000 then raise exception 'code_size: files can be at most 600 KB' using errcode = 'P0001'; end if;
  if char_length(coalesce(p_note, '')) > 300 then raise exception 'code_note: keep the note under 300 characters' using errcode = 'P0001'; end if;
  r := public.code_lock_verify(u, p_username, p_password, 'save');
  if not (r->>'ok')::boolean then return r; end if;
  insert into public.code_drafts (path, base_sha, base_build, content, content_sha, note, author)
    values (p, nullif(btrim(coalesce(p_base_sha, '')), ''), nullif(btrim(coalesce(p_base_build, '')), ''), p_content,
            encode(extensions.digest(convert_to(p_content, 'UTF8'), 'sha256'), 'hex'), nullif(btrim(coalesce(p_note, '')), ''), u)
    returning * into d;
  return jsonb_build_object('ok', true, 'draft', public.code_draft_json(d, false));
end $$;

-- Reverts one draft revision (it stays in the history, marked reverted). Needs the session AND the lock credentials.
create or replace function public.code_draft_revert(p_token text, p_username text, p_password text, p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare u uuid := public.code_session_require(p_token); r jsonb; d public.code_drafts;
begin
  select * into d from public.code_drafts where id = p_id;
  if not found then raise exception 'admin_not_found: draft not found' using errcode = 'P0001'; end if;
  if d.status <> 'draft' then raise exception 'code_not_draft: only an open draft can be reverted' using errcode = 'P0001'; end if;
  r := public.code_lock_verify(u, p_username, p_password, 'revert');
  if not (r->>'ok')::boolean then return r; end if;
  update public.code_drafts set status = 'reverted', reverted_by = u, reverted_at = now() where id = p_id returning * into d;
  return jsonb_build_object('ok', true, 'draft', public.code_draft_json(d, false));
end $$;

-- ---------- SQL editor only ----------
create or replace function public.code_lock_reset() returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from public.code_lock where id = 1;
  update public.code_sessions set ended_at = now() where ended_at is null;
  delete from public.code_lock_attempts where not ok;
end $$;
create or replace function public.code_drafts_mark_deployed(p_ids uuid[]) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare n int;
begin
  update public.code_drafts set status = 'deployed', deployed_at = now() where id = any (p_ids) and status = 'draft';
  get diagnostics n = row_count; return n;
end $$;

-- ---------- function access ----------
revoke execute on function public.code_lock_blocked_until(uuid), public.code_lock_validate(text, text), public.code_lock_verify(uuid, text, text, text),
  public.code_session_new(uuid), public.code_session_require(text), public.code_draft_json(public.code_drafts, boolean),
  public.code_lock_reset(), public.code_drafts_mark_deployed(uuid[]) from public, anon, authenticated;
revoke execute on function public.code_lock_status(text), public.code_lock_setup(text, text), public.code_unlock(text, text), public.code_relock(text),
  public.code_lock_change(text, text, text, text, text), public.code_drafts_list(text), public.code_draft_get(text, uuid),
  public.code_draft_save(text, text, text, text, text, text, text, text), public.code_draft_revert(text, text, text, uuid) from public, anon;
grant execute on function public.code_lock_status(text), public.code_lock_setup(text, text), public.code_unlock(text, text), public.code_relock(text),
  public.code_lock_change(text, text, text, text, text), public.code_drafts_list(text), public.code_draft_get(text, uuid),
  public.code_draft_save(text, text, text, text, text, text, text, text), public.code_draft_revert(text, text, text, uuid) to authenticated;
grant execute on function public.code_lock_reset(), public.code_drafts_mark_deployed(uuid[]) to service_role;

-- Check: the code tables should show rowsecurity = true
select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename in ('code_lock', 'code_lock_attempts', 'code_sessions', 'code_drafts');

-- =====================================================================================================================
-- HELP CENTER CHAT (v2.0, added 16 Dec 2026 — safe to re-run; SETUP.md §19). Powers the in-app Help Center (the Help
-- button on every screen) and HYBRD Staff › Help tickets (/hybrd/admin/help):
--   * Every chat a person starts is a help ticket with its own readable claim number: HYB-000001, HYB-000002, …
--     The number comes from a database sequence (public.help_ticket_seq) when the row is inserted, and a unique index
--     backs it up, so two people can never get the same number. The app never chooses it.
--   * One person can have many tickets, each with its own number and its own conversation.
--   * People see only their own tickets and the non-internal messages in them (RLS + the help_* RPCs). Staff (owner and
--     moderator in public.staff_members) see every ticket, reply, add internal notes, assign and change status
--     (open → in_progress → resolved → closed). Staff names are never shown to the person: replies say "HYBRD Staff".
--   * The app never writes these tables directly (select-only grants). Every write goes through a security-definer
--     RPC that checks who is calling.
-- Needs the STAFF ADMIN CONSOLE section (staff_members, is_staff(), staff_require(), admin_person(), admin_user_status())
-- and social_rate_check() from earlier in schema.sql.
-- =====================================================================================================================

create sequence if not exists public.help_ticket_seq as bigint start with 1 increment by 1 minvalue 1 no cycle;

create table if not exists public.help_tickets (
  id                     uuid primary key default gen_random_uuid(),
  number                 bigint not null default nextval('public.help_ticket_seq'),
  code                   text generated always as ('HYB-' || case when number < 1000000 then lpad(number::text, 6, '0') else number::text end) stored,
  user_id                uuid not null references auth.users (id) on delete cascade,
  topic                  text not null default 'other',
  subject                text not null,
  status                 text not null default 'open',
  priority               smallint not null default 2,
  assignee_id            uuid references auth.users (id) on delete set null,
  context                jsonb,                       -- build, platform, browser, screen (no private data, no location)
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  last_message_at        timestamptz not null default now(),
  last_user_message_at   timestamptz,
  last_staff_message_at  timestamptz,
  user_read_at           timestamptz,
  staff_read_at          timestamptz,
  resolved_at            timestamptz,
  closed_at              timestamptz
);
alter sequence public.help_ticket_seq owned by public.help_tickets.number;
create unique index if not exists help_tickets_number_key on public.help_tickets (number);
create index if not exists help_tickets_user_idx on public.help_tickets (user_id, last_message_at desc);
create index if not exists help_tickets_status_idx on public.help_tickets (status, last_message_at desc);
create index if not exists help_tickets_assignee_idx on public.help_tickets (assignee_id);
alter table public.help_tickets drop constraint if exists help_tickets_status_chk;
alter table public.help_tickets add constraint help_tickets_status_chk check (status in ('open', 'in_progress', 'resolved', 'closed'));
alter table public.help_tickets drop constraint if exists help_tickets_topic_chk;
alter table public.help_tickets add constraint help_tickets_topic_chk check (topic in ('account', 'workouts', 'gps', 'nutrition', 'social', 'bug', 'idea', 'other'));
alter table public.help_tickets drop constraint if exists help_tickets_subject_chk;
alter table public.help_tickets add constraint help_tickets_subject_chk check (char_length(subject) between 3 and 120);
alter table public.help_tickets drop constraint if exists help_tickets_priority_chk;
alter table public.help_tickets add constraint help_tickets_priority_chk check (priority between 0 and 2);

create table if not exists public.help_messages (
  id          uuid primary key default gen_random_uuid(),
  ticket_id   uuid not null references public.help_tickets (id) on delete cascade,
  author_id   uuid references auth.users (id) on delete set null,
  from_staff  boolean not null default false,
  internal    boolean not null default false,     -- staff-only note, never shown to the person
  kind        text not null default 'message',    -- message | status (a system line such as "Marked resolved")
  body        text not null,
  created_at  timestamptz not null default now()
);
create index if not exists help_messages_ticket_idx on public.help_messages (ticket_id, created_at);
create index if not exists help_messages_author_idx on public.help_messages (author_id);
alter table public.help_messages drop constraint if exists help_messages_body_chk;
alter table public.help_messages add constraint help_messages_body_chk check (char_length(body) between 1 and 2000);
alter table public.help_messages drop constraint if exists help_messages_kind_chk;
alter table public.help_messages add constraint help_messages_kind_chk check (kind in ('message', 'status'));
alter table public.help_messages drop constraint if exists help_messages_internal_chk;
alter table public.help_messages add constraint help_messages_internal_chk check (not internal or from_staff);

-- ---------- RLS: a person sees only their own tickets and the non-internal messages in them; staff see everything ----------
alter table public.help_tickets enable row level security;
alter table public.help_messages enable row level security;
drop policy if exists "help_tickets_select_own_or_staff" on public.help_tickets;
create policy "help_tickets_select_own_or_staff" on public.help_tickets for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_staff()));
drop policy if exists "help_messages_select_own_or_staff" on public.help_messages;
create policy "help_messages_select_own_or_staff" on public.help_messages for select to authenticated
  using ((select public.is_staff()) or (not internal and exists (select 1 from public.help_tickets t where t.id = ticket_id and t.user_id = (select auth.uid()))));
-- No insert / update / delete grants: writes only through the RPCs below. Staff-only columns (assignee, read markers,
-- priority, author) are not selectable by app users even on their own rows.
revoke all on public.help_tickets, public.help_messages from public, anon, authenticated;
revoke all on sequence public.help_ticket_seq from public, anon, authenticated;
grant select (id, number, code, user_id, topic, subject, status, created_at, updated_at, last_message_at, last_staff_message_at, user_read_at, resolved_at, closed_at)
  on public.help_tickets to authenticated;
grant select (id, ticket_id, from_staff, kind, body, created_at) on public.help_messages to authenticated;

-- ---------- helpers (internal) ----------
create or replace function public.help_status_label(s text) returns text
language sql immutable set search_path = '' as $$
  select case s when 'open' then 'Open' when 'in_progress' then 'In progress' when 'resolved' then 'Resolved' when 'closed' then 'Closed' else s end
$$;
-- "HYB-000123", "hyb123", "#123", "123" → 123; anything else → null.
create or replace function public.help_parse_number(q text) returns bigint
language sql immutable set search_path = '' as $$
  select case when btrim(coalesce(q, '')) ~* '^(#|hyb[- ]?)?0*[0-9]{1,12}$' then nullif(regexp_replace(btrim(q), '[^0-9]', '', 'g'), '')::bigint else null end
$$;

-- ---------- what people call from the app ----------
-- Start a new help chat: creates a ticket (new number from the sequence) with the first message. Returns id, number, code.
create or replace function public.help_open(p_subject text, p_body text, p_topic text default 'other', p_context jsonb default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  b text := btrim(coalesce(p_body, ''));
  s text := btrim(coalesce(p_subject, ''));
  tp text := coalesce(nullif(btrim(coalesce(p_topic, '')), ''), 'other');
  t public.help_tickets;
begin
  if me is null then raise exception 'help_auth: sign in to chat with HYBRD Staff' using errcode = 'P0001'; end if;
  if tp not in ('account', 'workouts', 'gps', 'nutrition', 'social', 'bug', 'idea', 'other') then raise exception 'help_invalid: topic' using errcode = 'P0001'; end if;
  if char_length(b) < 2 or char_length(b) > 2000 then raise exception 'help_body: write 2 to 2,000 characters' using errcode = 'P0001'; end if;
  if s = '' then
    s := btrim(split_part(b, E'\n', 1));
    if substring(s from '^(.{10,}?[.!?])(\s|$)') is not null and char_length(substring(s from '^(.{10,}?[.!?])(\s|$)')) <= 80 then
      s := substring(s from '^(.{10,}?[.!?])(\s|$)');
    elsif char_length(s) > 80 then
      s := left(s, 80);
      if position(' ' in reverse(s)) > 0 and 80 - position(' ' in reverse(s)) >= 40 then s := left(s, 80 - position(' ' in reverse(s))); end if;
      s := regexp_replace(s, '[\s,;:–-]+$', '') || '…';
    end if;
  end if;
  if char_length(s) < 3 then s := 'Help request'; end if;
  s := left(s, 120);
  if p_context is not null and (jsonb_typeof(p_context) <> 'object' or octet_length(p_context::text) > 4000) then raise exception 'help_invalid: context' using errcode = 'P0001'; end if;
  perform public.social_rate_check((select count(*) from public.help_tickets x where x.user_id = me and x.created_at > now() - interval '1 hour'), 5, 'help chats per hour');
  perform public.social_rate_check((select count(*) from public.help_tickets x where x.user_id = me and x.created_at > now() - interval '1 day'), 20, 'help chats per day');
  insert into public.help_tickets (user_id, topic, subject, priority, context, last_user_message_at, user_read_at)
  values (me, tp, s, case when tp in ('account', 'bug') then 1 else 2 end, p_context, now(), now())
  returning * into t;
  insert into public.help_messages (ticket_id, author_id, from_staff, body) values (t.id, me, false, b);
  return jsonb_build_object('id', t.id, 'number', t.number, 'code', t.code, 'status', t.status, 'created_at', t.created_at);
end $$;

-- Keep writing on one of your tickets. A resolved ticket reopens; a closed one asks you to start a new chat.
create or replace function public.help_send(p_ticket uuid, p_body text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); b text := btrim(coalesce(p_body, '')); t public.help_tickets; mid uuid; reopened boolean := false;
begin
  if me is null then raise exception 'help_auth: sign in to chat with HYBRD Staff' using errcode = 'P0001'; end if;
  select * into t from public.help_tickets x where x.id = p_ticket and x.user_id = me for update;
  if t.id is null then raise exception 'help_not_found: ticket not found' using errcode = 'P0001'; end if;
  if t.status = 'closed' then raise exception 'help_closed: this ticket is closed, start a new chat' using errcode = 'P0001'; end if;
  if char_length(b) < 1 or char_length(b) > 2000 then raise exception 'help_body: write 1 to 2,000 characters' using errcode = 'P0001'; end if;
  perform public.social_rate_check((select count(*) from public.help_messages m join public.help_tickets x on x.id = m.ticket_id
     where x.user_id = me and m.author_id = me and m.created_at > now() - interval '10 minutes'), 30, 'help messages per 10 minutes');
  if t.status = 'resolved' then
    reopened := true;
    insert into public.help_messages (ticket_id, author_id, from_staff, kind, body) values (t.id, me, false, 'status', 'Reopened');
  end if;
  insert into public.help_messages (ticket_id, author_id, from_staff, body) values (t.id, me, false, b) returning id into mid;
  update public.help_tickets set last_message_at = now(), last_user_message_at = now(), user_read_at = now(), updated_at = now(),
         status = case when reopened then 'open' else status end, resolved_at = case when reopened then null else resolved_at end
   where id = t.id;
  return jsonb_build_object('id', mid, 'reopened', reopened);
end $$;

-- Your tickets, newest activity first. Never includes the assignee, staff names or internal notes.
create or replace function public.help_my_tickets() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'number', t.number, 'code', t.code, 'topic', t.topic, 'subject', t.subject, 'status', t.status,
           'created_at', t.created_at, 'last_message_at', t.last_message_at, 'resolved_at', t.resolved_at, 'closed_at', t.closed_at,
           'unread', coalesce(t.last_staff_message_at > coalesce(t.user_read_at, '-infinity'::timestamptz), false),
           'last', (select jsonb_build_object('from_staff', m.from_staff, 'body', left(m.body, 140)) from public.help_messages m
                     where m.ticket_id = t.id and not m.internal and m.kind = 'message' order by m.created_at desc limit 1))
         order by t.last_message_at desc), '[]'::jsonb)
    from public.help_tickets t where t.user_id = auth.uid()
$$;

-- One of your tickets with its conversation (no internal notes, no staff names).
create or replace function public.help_ticket_thread(p_ticket uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t public.help_tickets;
begin
  select * into t from public.help_tickets x where x.id = p_ticket and x.user_id = auth.uid();
  if t.id is null then raise exception 'help_not_found: ticket not found' using errcode = 'P0001'; end if;
  return jsonb_build_object('id', t.id, 'number', t.number, 'code', t.code, 'topic', t.topic, 'subject', t.subject, 'status', t.status,
    'created_at', t.created_at, 'last_message_at', t.last_message_at, 'resolved_at', t.resolved_at, 'closed_at', t.closed_at,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'from_staff', m.from_staff, 'kind', m.kind, 'body', m.body, 'created_at', m.created_at) order by m.created_at, m.id)
                            from public.help_messages m where m.ticket_id = t.id and not m.internal), '[]'::jsonb));
end $$;

create or replace function public.help_mark_read(p_ticket uuid) returns void
language sql volatile security definer set search_path = '' as $$
  update public.help_tickets set user_read_at = now() where id = p_ticket and user_id = auth.uid()
$$;

-- ---------- HYBRD Staff (owner + moderator) ----------
-- p_status: active (open + in_progress) | open | in_progress | resolved | closed | all. p_assignee: me | none | null.
-- p_q: a ticket number (HYB-000123, #123, 123) or words from the subject, messages, username or name.
create or replace function public.admin_help_tickets(p_status text default 'active', p_q text default null, p_assignee text default null, p_limit integer default 200) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.staff_require(); q text := lower(nullif(btrim(coalesce(p_q, '')), '')); num bigint := public.help_parse_number(p_q);
begin
  return coalesce((select jsonb_agg(z.x order by z.lm desc) from (
    select jsonb_build_object('id', t.id, 'number', t.number, 'code', t.code, 'user', public.admin_person(t.user_id), 'topic', t.topic, 'subject', t.subject,
             'status', t.status, 'priority', t.priority, 'assignee', public.admin_person(t.assignee_id), 'created_at', t.created_at, 'last_message_at', t.last_message_at,
             'unread', coalesce(t.last_user_message_at > coalesce(t.staff_read_at, '-infinity'::timestamptz), false),
             'last_from', case when coalesce(t.last_staff_message_at, '-infinity'::timestamptz) >= coalesce(t.last_user_message_at, '-infinity'::timestamptz) then 'staff' else 'user' end,
             'preview', (select left(m.body, 140) from public.help_messages m where m.ticket_id = t.id and m.kind = 'message' and not m.internal order by m.created_at desc limit 1),
             'messages', (select count(*) from public.help_messages m where m.ticket_id = t.id and m.kind = 'message' and not m.internal)) x,
           t.last_message_at lm
      from public.help_tickets t
     where (p_status = 'all' or (p_status = 'active' and t.status in ('open', 'in_progress')) or t.status = p_status)
       and (p_assignee is null or (p_assignee = 'me' and t.assignee_id = me) or (p_assignee = 'none' and t.assignee_id is null))
       and (q is null or (num is not null and t.number = num)
            or lower(t.code || ' ' || t.subject || ' ' || coalesce((select p.username || ' ' || p.display_name from public.social_profiles p where p.id = t.user_id), '')) like '%' || q || '%'
            or exists (select 1 from public.help_messages m where m.ticket_id = t.id and lower(m.body) like '%' || q || '%'))
     order by t.last_message_at desc
     limit greatest(1, least(coalesce(p_limit, 200), 500))) z), '[]'::jsonb);
end $$;

-- One ticket with the full conversation (internal notes included, with staff names) and the person's other tickets.
-- Opening it marks the person's messages as read by staff.
create or replace function public.admin_help_ticket(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := public.staff_require(); t public.help_tickets;
begin
  select * into t from public.help_tickets x where x.id = p_id;
  if t.id is null then raise exception 'help_not_found: ticket not found' using errcode = 'P0001'; end if;
  update public.help_tickets set staff_read_at = now() where id = t.id;
  return jsonb_build_object('id', t.id, 'number', t.number, 'code', t.code, 'user', public.admin_person(t.user_id), 'user_status', public.admin_user_status(t.user_id),
    'topic', t.topic, 'subject', t.subject, 'status', t.status, 'priority', t.priority, 'assignee', public.admin_person(t.assignee_id), 'context', t.context,
    'created_at', t.created_at, 'last_message_at', t.last_message_at, 'resolved_at', t.resolved_at, 'closed_at', t.closed_at,
    'unread', false, 'last_from', case when coalesce(t.last_staff_message_at, '-infinity'::timestamptz) >= coalesce(t.last_user_message_at, '-infinity'::timestamptz) then 'staff' else 'user' end,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'from_staff', m.from_staff, 'internal', m.internal, 'kind', m.kind, 'body', m.body,
                    'author', public.admin_person(m.author_id), 'created_at', m.created_at) order by m.created_at, m.id)
                    from public.help_messages m where m.ticket_id = t.id), '[]'::jsonb),
    'other_tickets', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'code', o.code, 'subject', o.subject, 'status', o.status, 'last_message_at', o.last_message_at) order by o.last_message_at desc)
                    from (select * from public.help_tickets o where o.user_id = t.user_id and o.id <> t.id order by o.last_message_at desc limit 10) o), '[]'::jsonb));
end $$;

-- Reply to the person (they see "HYBRD Staff"), or add an internal note (p_internal). The first reply on an open ticket
-- moves it to in_progress and assigns it to whoever replied if nobody had it.
create or replace function public.admin_help_reply(p_id uuid, p_body text, p_internal boolean default false) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := public.staff_require(); b text := btrim(coalesce(p_body, '')); t public.help_tickets;
begin
  select * into t from public.help_tickets x where x.id = p_id for update;
  if t.id is null then raise exception 'help_not_found: ticket not found' using errcode = 'P0001'; end if;
  if char_length(b) < 1 or char_length(b) > 2000 then raise exception 'help_body: write 1 to 2,000 characters' using errcode = 'P0001'; end if;
  insert into public.help_messages (ticket_id, author_id, from_staff, internal, body) values (t.id, me, true, coalesce(p_internal, false), b);
  if coalesce(p_internal, false) then
    update public.help_tickets set staff_read_at = now(), updated_at = now() where id = t.id;
  else
    update public.help_tickets set last_message_at = now(), last_staff_message_at = now(), staff_read_at = now(), updated_at = now(),
           status = case when status = 'open' then 'in_progress' else status end, assignee_id = coalesce(assignee_id, me)
     where id = t.id;
  end if;
end $$;

-- Change status and / or assignee. Status changes add a line the person sees ("Marked resolved"); assignment changes add
-- an internal line only staff see.
create or replace function public.admin_help_update(p_id uuid, p_status text default null, p_assignee uuid default null, p_unassign boolean default false) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := public.staff_require(); t public.help_tickets;
begin
  select * into t from public.help_tickets x where x.id = p_id for update;
  if t.id is null then raise exception 'help_not_found: ticket not found' using errcode = 'P0001'; end if;
  if p_status is not null and p_status not in ('open', 'in_progress', 'resolved', 'closed') then raise exception 'help_invalid: status' using errcode = 'P0001'; end if;
  if p_assignee is not null and not exists (select 1 from public.staff_members s where s.user_id = p_assignee) then raise exception 'help_invalid: assignee must be staff' using errcode = 'P0001'; end if;
  if p_status is not null and p_status <> t.status then
    update public.help_tickets set status = p_status, updated_at = now(),
           resolved_at = case when p_status = 'resolved' then now() when p_status in ('open', 'in_progress') then null else resolved_at end,
           closed_at = case when p_status = 'closed' then now() else null end
     where id = t.id;
    insert into public.help_messages (ticket_id, author_id, from_staff, kind, body)
    values (t.id, me, true, 'status', case p_status when 'resolved' then 'Marked resolved' when 'closed' then 'Ticket closed' when 'open' then 'Reopened' else 'In progress' end);
  end if;
  if p_unassign and t.assignee_id is not null then
    update public.help_tickets set assignee_id = null, updated_at = now() where id = t.id;
    insert into public.help_messages (ticket_id, author_id, from_staff, internal, kind, body) values (t.id, me, true, true, 'status', 'Unassigned');
  elsif p_assignee is not null and p_assignee is distinct from t.assignee_id then
    update public.help_tickets set assignee_id = p_assignee, updated_at = now() where id = t.id;
    insert into public.help_messages (ticket_id, author_id, from_staff, internal, kind, body)
    values (t.id, me, true, true, 'status', 'Assigned to ' || coalesce(public.admin_person(p_assignee)->>'name', 'staff'));
  end if;
end $$;

-- Badge counts for the staff console navigation.
create or replace function public.admin_help_counts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.staff_require();
begin
  return jsonb_build_object(
    'open', (select count(*) from public.help_tickets where status = 'open'),
    'in_progress', (select count(*) from public.help_tickets where status = 'in_progress'),
    'unread', (select count(*) from public.help_tickets where status in ('open', 'in_progress') and coalesce(last_user_message_at > coalesce(staff_read_at, '-infinity'::timestamptz), false)),
    'mine', (select count(*) from public.help_tickets where status in ('open', 'in_progress') and assignee_id = me));
end $$;

revoke execute on function public.help_open(text, text, text, jsonb), public.help_send(uuid, text), public.help_my_tickets(), public.help_ticket_thread(uuid),
  public.help_mark_read(uuid), public.admin_help_tickets(text, text, text, integer), public.admin_help_ticket(uuid), public.admin_help_reply(uuid, text, boolean),
  public.admin_help_update(uuid, text, uuid, boolean), public.admin_help_counts(), public.help_status_label(text), public.help_parse_number(text) from public, anon;
grant execute on function public.help_open(text, text, text, jsonb), public.help_send(uuid, text), public.help_my_tickets(), public.help_ticket_thread(uuid),
  public.help_mark_read(uuid), public.admin_help_tickets(text, text, text, integer), public.admin_help_ticket(uuid), public.admin_help_reply(uuid, text, boolean),
  public.admin_help_update(uuid, text, uuid, boolean), public.admin_help_counts(), public.help_status_label(text), public.help_parse_number(text) to authenticated;

-- ---------- HELP CHAT PROFILE PICTURES (added 16 Dec 2026, local only; migration 20261217010000_help_chat_avatars.sql) ----------
-- Profile pictures in the Help Center chat and staff Help tickets (LOCAL ONLY, not applied to the live project).
-- Safe to re-run. Adds the member's Friends & Stories profile photo path (social_profiles.avatar_path, the opt-in
-- public copy of their profile photo) to the staff ticket view, and lets HYBRD Staff sign those avatar files even when
-- the staff account has no Friends & Stories profile or the member's profile is friends-only.
-- The member's own Help chat needs no change: the app already knows the member's own photo.
-- Members still never receive staff names or staff photos (replies show the HYBRD mark).

create or replace function public.admin_help_ticket(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := public.staff_require(); t public.help_tickets;
begin
  select * into t from public.help_tickets x where x.id = p_id;
  if t.id is null then raise exception 'help_not_found: ticket not found' using errcode = 'P0001'; end if;
  update public.help_tickets set staff_read_at = now() where id = t.id;
  return jsonb_build_object('id', t.id, 'number', t.number, 'code', t.code,
    'user', public.admin_person(t.user_id) || jsonb_build_object('avatar_path', (select p.avatar_path from public.social_profiles p where p.id = t.user_id)),
    'user_status', public.admin_user_status(t.user_id),
    'topic', t.topic, 'subject', t.subject, 'status', t.status, 'priority', t.priority, 'assignee', public.admin_person(t.assignee_id), 'context', t.context,
    'created_at', t.created_at, 'last_message_at', t.last_message_at, 'resolved_at', t.resolved_at, 'closed_at', t.closed_at,
    'unread', false, 'last_from', case when coalesce(t.last_staff_message_at, '-infinity'::timestamptz) >= coalesce(t.last_user_message_at, '-infinity'::timestamptz) then 'staff' else 'user' end,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'from_staff', m.from_staff, 'internal', m.internal, 'kind', m.kind, 'body', m.body,
                    'author', public.admin_person(m.author_id), 'created_at', m.created_at) order by m.created_at, m.id)
                    from public.help_messages m where m.ticket_id = t.id), '[]'::jsonb),
    'other_tickets', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'code', o.code, 'subject', o.subject, 'status', o.status, 'last_message_at', o.last_message_at) order by o.last_message_at desc)
                    from (select * from public.help_tickets o where o.user_id = t.user_id and o.id <> t.id order by o.last_message_at desc limit 10) o), '[]'::jsonb));
end $$;
revoke execute on function public.admin_help_ticket(uuid) from public, anon;
grant execute on function public.admin_help_ticket(uuid) to authenticated;

-- Storage: staff may read (sign) profile-photo copies in the social-media bucket. Only files that are a profile's
-- current avatar_path, never posts, stories or private user-media.
create or replace function public.help_staff_can_view_avatar(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_staff()
    and array_length(string_to_array(p_name, '/'), 1) = 2
    and split_part(p_name, '/', 2) like 'avatar%'
    and exists (select 1 from public.social_profiles p where p.avatar_path = p_name)
$$;
revoke execute on function public.help_staff_can_view_avatar(text) from public, anon;
grant execute on function public.help_staff_can_view_avatar(text) to authenticated;

drop policy if exists "social_media_select_staff_avatars" on storage.objects;
create policy "social_media_select_staff_avatars" on storage.objects for select to authenticated
  using (bucket_id = 'social-media' and public.help_staff_can_view_avatar(name));

-- =====================================================================================================================
-- BOT & SCAM WATCH (v2.1, added 17 Dec 2026 — safe to re-run; SETUP.md §20). Powers HYBRD Staff › Bot & scam watch
-- (/hybrd/admin/bots): risk signals that point staff at accounts that may be bots, spammers or scammers, a review queue
-- sorted by risk score, actions that reuse the existing decisions (warn, restrict messaging, suspend, terminate), and
-- server-side limits that slow down new accounts.
--   * A risk score is a set of SIGNALS for a person to review. It is never proof and nothing is removed automatically.
--     The only automatic step is a soft limit on friend requests / message requests for new accounts (and, if the owner
--     leaves it on, for accounts with a high open score). Real people barely notice it; mass-messaging bots hit it.
--   * Privacy: staff never see private messages here. Message text is pattern-checked inside the database ONLY for
--     message requests (a person who is not your friend messaging you before you accept), and only the category is
--     stored (contact / phone / payment / crypto / link), never the words. Accepted chats and chats between friends are
--     never checked. Owners can switch this off (botguard_settings.dm_scan = 'off'), which also deletes stored events.
--     Staff see the actual words only when a member reports them (the existing report snapshot).
--   * Removing an account = the existing terminate decision (owners only) + cancel its pending friend requests, hide its
--     unanswered message requests, sign it out everywhere, and (optional) block its email from signing up again
--     (stored as a SHA-256 hash of the normalized address). The person can still sign in to see the decision, appeal it
--     and download their data, like every termination. Reinstating or a reversed appeal removes the email block.
--   * Every staff action is written to moderation_actions (the Moderation log).
-- =====================================================================================================================

-- ---------- settings (one row; owners change it from the console) ----------
create table if not exists public.botguard_settings (
  id                            smallint primary key default 1,
  queue_threshold               smallint not null default 30,   -- score that puts an account in the review queue
  high_threshold                smallint not null default 60,   -- "High" score
  new_account_days              smallint not null default 7,    -- accounts younger than this get the new-account limits
  new_requests_per_hour         smallint not null default 5,    -- message requests (people who aren't friends)
  new_requests_per_day          smallint not null default 15,
  new_friend_requests_per_hour  smallint not null default 10,
  new_friend_requests_per_day   smallint not null default 30,
  throttle_high_risk            boolean not null default true,  -- also apply those limits to accounts with an open High score
  dm_scan                       text not null default 'requests', -- 'requests' (message requests only, categories only) | 'off'
  updated_by                    uuid references auth.users (id) on delete set null,
  updated_at                    timestamptz not null default now()
);
alter table public.botguard_settings drop constraint if exists botguard_settings_one_row;
alter table public.botguard_settings add constraint botguard_settings_one_row check (id = 1);
alter table public.botguard_settings drop constraint if exists botguard_settings_values_chk;
alter table public.botguard_settings add constraint botguard_settings_values_chk check (
  queue_threshold between 10 and 90 and high_threshold between 20 and 100 and high_threshold > queue_threshold
  and new_account_days between 0 and 60
  and new_requests_per_hour between 1 and 50 and new_requests_per_day between 1 and 200 and new_requests_per_day >= new_requests_per_hour
  and new_friend_requests_per_hour between 1 and 50 and new_friend_requests_per_day between 1 and 200 and new_friend_requests_per_day >= new_friend_requests_per_hour
  and dm_scan in ('requests', 'off'));
create index if not exists botguard_settings_updated_by_idx on public.botguard_settings (updated_by);
insert into public.botguard_settings (id) values (1) on conflict (id) do nothing;

-- ---------- the review queue: one row per account that crossed the threshold ----------
create table if not exists public.risk_flags (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  score             smallint not null default 0,
  level             text not null default 'low',
  signals           jsonb not null default '[]'::jsonb,
  status            text not null default 'open',      -- open | cleared (marked as a real person) | actioned
  first_flagged_at  timestamptz not null default now(),
  last_scored_at    timestamptz not null default now(),
  reviewed_at       timestamptz,
  reviewed_by       uuid references auth.users (id) on delete set null,
  cleared_score     smallint,                          -- score when marked as a real person (re-opens only on clearly new signals)
  decision_id       uuid references public.moderation_actions (id) on delete set null,
  reopened_at       timestamptz,
  reopen_reason     text
);
alter table public.risk_flags drop constraint if exists risk_flags_status_chk;
alter table public.risk_flags add constraint risk_flags_status_chk check (status in ('open', 'cleared', 'actioned'));
alter table public.risk_flags drop constraint if exists risk_flags_level_chk;
alter table public.risk_flags add constraint risk_flags_level_chk check (level in ('low', 'review', 'high'));
alter table public.risk_flags drop constraint if exists risk_flags_score_chk;
alter table public.risk_flags add constraint risk_flags_score_chk check (score between 0 and 100);
create index if not exists risk_flags_queue_idx on public.risk_flags (status, score desc);
create index if not exists risk_flags_reviewed_by_idx on public.risk_flags (reviewed_by);
create index if not exists risk_flags_decision_idx on public.risk_flags (decision_id);

-- Pattern hits in message requests: categories only (never the text), and who received it so we can count people.
create table if not exists public.risk_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  kind        text not null default 'dm_pattern',
  cats        text[] not null default '{}',
  other_id    uuid,
  created_at  timestamptz not null default now()
);
alter table public.risk_events drop constraint if exists risk_events_kind_chk;
alter table public.risk_events add constraint risk_events_kind_chk check (kind in ('dm_pattern'));
create index if not exists risk_events_user_idx on public.risk_events (user_id, created_at desc);
create index if not exists risk_events_created_idx on public.risk_events (created_at);

-- Emails of removed accounts that may not sign up again: SHA-256 of the normalized address, never the address itself.
-- No foreign key on user_id, so the block outlives the account being purged.
create table if not exists public.signup_blocks (
  email_hash  text primary key,
  user_id     uuid,
  reason      text,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists signup_blocks_user_idx on public.signup_blocks (user_id);
create index if not exists signup_blocks_created_by_idx on public.signup_blocks (created_by);

-- Well-known throwaway inbox providers (a weak signal on its own; never blocks sign-up).
create table if not exists public.disposable_email_domains (domain text primary key);
insert into public.disposable_email_domains (domain) values
  ('mailinator.com'), ('guerrillamail.com'), ('guerrillamail.net'), ('guerrillamail.org'), ('guerrillamailblock.com'), ('sharklasers.com'),
  ('grr.la'), ('pokemail.net'), ('spam4.me'), ('10minutemail.com'), ('10minutemail.net'), ('temp-mail.org'), ('temp-mail.io'),
  ('tempmail.com'), ('tempmail.net'), ('tempmailo.com'), ('tmpmail.org'), ('tmpmail.net'), ('yopmail.com'), ('yopmail.net'),
  ('trashmail.com'), ('trashmail.de'), ('getnada.com'), ('nada.email'), ('dispostable.com'), ('maildrop.cc'), ('throwawaymail.com'),
  ('fakeinbox.com'), ('mintemail.com'), ('mohmal.com'), ('emailondeck.com'), ('tempr.email'), ('discard.email'), ('mailnesia.com'),
  ('spamgourmet.com'), ('moakt.com'), ('mailcatch.com'), ('getairmail.com'), ('tempinbox.com'), ('burnermail.io'), ('mail.tm'),
  ('inboxkitten.com'), ('mailpoof.com'), ('emailfake.com'), ('minuteinbox.com'), ('mytemp.email')
on conflict (domain) do nothing;

alter table public.botguard_settings enable row level security;
alter table public.risk_flags enable row level security;
alter table public.risk_events enable row level security;
alter table public.signup_blocks enable row level security;
alter table public.disposable_email_domains enable row level security;
-- No table grants for app users at all: staff read everything through the admin_risk_* RPCs below. The staff-only
-- policies are defence in depth (and keep the "RLS enabled, no policy" advisor quiet).
revoke all on public.botguard_settings, public.risk_flags, public.risk_events, public.signup_blocks, public.disposable_email_domains from public, anon, authenticated;
drop policy if exists "botguard_settings_select_staff" on public.botguard_settings;
create policy "botguard_settings_select_staff" on public.botguard_settings for select to authenticated using ((select public.is_staff()));
drop policy if exists "risk_flags_select_staff" on public.risk_flags;
create policy "risk_flags_select_staff" on public.risk_flags for select to authenticated using ((select public.is_staff()));
drop policy if exists "risk_events_select_staff" on public.risk_events;
create policy "risk_events_select_staff" on public.risk_events for select to authenticated using ((select public.is_staff()));
drop policy if exists "signup_blocks_select_staff" on public.signup_blocks;
create policy "signup_blocks_select_staff" on public.signup_blocks for select to authenticated using ((select public.is_staff()));
drop policy if exists "disposable_email_domains_select_staff" on public.disposable_email_domains;
create policy "disposable_email_domains_select_staff" on public.disposable_email_domains for select to authenticated using ((select public.is_staff()));

-- ---------- decisions log + report reason ----------
alter table public.moderation_actions drop constraint if exists moderation_actions_action_chk;
alter table public.moderation_actions add constraint moderation_actions_action_chk check (action in
  ('dismiss', 'review', 'remove_content', 'restore_content', 'restrict_messaging', 'suspend', 'appeal_reviewing', 'appeal_upheld', 'appeal_reversed',
   'warn', 'terminate', 'lift', 'reinstate', 'verify', 'unverify', 'staff_add', 'staff_remove', 'staff_role',
   'risk_clear', 'risk_reopen', 'risk_remove', 'risk_settings'));
-- "Fake account or bot" joins the member report reasons (profiles, posts, messages, chats).
alter table public.reports drop constraint if exists reports_reason_chk;
alter table public.reports add constraint reports_reason_chk check (reason in ('spam', 'harassment', 'hate', 'sexual', 'minor', 'self_harm', 'impersonation', 'scam', 'violence', 'other',
  'fake', 'nudity', 'misinformation', 'underage'));
alter table public.message_reports drop constraint if exists message_reports_reason_chk;
alter table public.message_reports add constraint message_reports_reason_chk check (reason in ('spam', 'harassment', 'hate', 'sexual', 'minor', 'self_harm', 'impersonation', 'scam', 'violence', 'other',
  'fake', 'nudity', 'misinformation', 'underage'));

-- ---------- pure helpers ----------
-- Categories of off-platform / money patterns in a piece of text. Used on public bios and names, and on message requests.
create or replace function public.botguard_text_flags(t text) returns text[]
language sql immutable set search_path = '' as $$
  select array_remove(array[
    case when x ~ '(whats ?app|wa\.me/|telegram|\mt\.me/|snap ?chat|\msnap:|\mkik\M|signal app|wechat|\mline id|viber|discord\.gg|text me (at|on)|(dm|message|add|hit) me (on|at) (ig|insta|instagram|snap|tg|wa)|\mmy (ig|insta|snap|tg|wa)\M)' then 'contact' end,
    case when x ~ '(\+\d{1,3}[\s.-]?)?\(?\m\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\M' or x ~ '\+\d{9,15}\M' then 'phone' end,
    case when x ~ '(cash ?app|\$[a-z][a-z0-9_]{2,}|venmo|zelle|paypal|western union|moneygram|gift ?cards?|wire (me|transfer)|send (me )?(money|cash)|bank details|routing number)' then 'payment' end,
    case when x ~ '(bitcoin|\mbtc\M|usdt|ethereum|\meth\M|crypto|forex|binance|coinbase|metamask|trust ?wallet|seed phrase|investment (plan|platform|opportunity)|double your|guaranteed (profit|returns?)|passive income)'
           or coalesce(t, '') ~ '\m(bc1[a-z0-9]{25,59}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|0x[0-9a-fA-F]{40}|T[1-9A-HJ-NP-Za-km-z]{33})\M' then 'crypto' end,
    case when x ~ '(https?://|www\.|\m[a-z0-9-]{2,}\.(com|net|org|io|xyz|top|click|link|ly|co|app|site|online|shop|live|info|biz|vip)(/|\M))' then 'link' end
  ], null)
  from (select lower(coalesce(t, '')) as x) s
$$;
-- Normalized email: lowercase, no +tag; Gmail also ignores dots (so a.b+x@gmail.com = ab@gmail.com).
create or replace function public.botguard_email_norm(e text) returns text
language sql immutable set search_path = '' as $$
  select case when position('@' in x) = 0 then x else
    (case when split_part(x, '@', 2) in ('gmail.com', 'googlemail.com') then replace(split_part(split_part(x, '@', 1), '+', 1), '.', '')
          else split_part(split_part(x, '@', 1), '+', 1) end)
    || '@' || (case when split_part(x, '@', 2) = 'googlemail.com' then 'gmail.com' else split_part(x, '@', 2) end) end
  from (select lower(btrim(coalesce(e, ''))) as x) s
$$;
create or replace function public.botguard_email_hash(e text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(public.botguard_email_norm(e), 'UTF8')), 'hex')
$$;
create or replace function public.botguard_sig(k text, pts integer, label text, detail text default null) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('key', k, 'points', pts, 'label', label, 'detail', detail)
$$;
create or replace function public.botguard_level(score integer) returns text
language sql stable security definer set search_path = '' as $$
  select case when score >= coalesce((select s.high_threshold from public.botguard_settings s where s.id = 1), 60) then 'high'
              when score >= coalesce((select s.queue_threshold from public.botguard_settings s where s.id = 1), 30) then 'review' else 'low' end
$$;

-- ---------- the score ----------
-- Adds up signals (positive = risk, negative = trust). Each signal carries a plain-English label and detail for the
-- reviewer. Counts only: no message text ever leaves this function.
create or replace function public.botguard_score(u uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  cfg public.botguard_settings;
  sig jsonb := '[]'::jsonb;
  total integer;
  usr record; prof record;
  age_days numeric; is_new boolean; scan boolean;
  rep integer := 0; rep_other integer := 0;
  fr24 integer := 0; fr14 integer := 0; fr_acc integer := 0; fr_answered integer := 0;
  rq24 integer := 0; rq30 integer := 0; rq_dec integer := 0;
  p_contact integer := 0; p_pay integer := 0; p_crypto integer := 0; p_link integer := 0; same integer := 0;
  work integer := 0; flags text[]; stem text; dom text; n integer; hit boolean := false; prior integer := 0;
begin
  select * into cfg from public.botguard_settings s where s.id = 1;
  select x.id, x.email, x.created_at into usr from auth.users x where x.id = u;
  if usr.id is null then return jsonb_build_object('score', 0, 'level', 'low', 'signals', '[]'::jsonb, 'facts', '{}'::jsonb); end if;
  select p.username, p.display_name, p.public_bio, p.is_verified, p.friend_count, p.created_at into prof from public.social_profiles p where p.id = u;
  age_days := extract(epoch from (now() - coalesce(usr.created_at, now()))) / 86400.0;
  is_new := age_days < coalesce(cfg.new_account_days, 7);
  scan := coalesce(cfg.dm_scan, 'requests') <> 'off';

  -- 1. member reports for spam / scam / fake account / impersonation (distinct people, not dismissed, 60 days)
  select count(distinct z.reporter_id) filter (where z.bot), count(distinct z.reporter_id) filter (where not z.bot) into rep, rep_other from (
    select r.reporter_id, r.reason in ('spam', 'scam', 'fake', 'impersonation') as bot from public.reports r
     where r.target_user_id = u and r.status <> 'dismissed' and r.created_at > now() - interval '60 days'
    union all
    select r.reporter_id, r.reason in ('spam', 'scam', 'fake', 'impersonation') from public.message_reports r
     where r.target_user_id = u and r.status <> 'dismissed' and r.created_at > now() - interval '60 days') z
   where z.reporter_id is not null and z.reporter_id <> u;
  if rep > 0 then sig := sig || public.botguard_sig('reports', least(45, rep * 15), 'Reported for spam, scam or a fake account',
    rep || case when rep = 1 then ' person' else ' people' end || ' reported this account in the last 60 days'); end if;
  if rep_other >= 2 then sig := sig || public.botguard_sig('reports_other', 10, 'Other reports', rep_other || ' people reported this account for other reasons'); end if;

  -- 2. friend requests: bursts and low acceptance
  select count(*) filter (where f.created_at > now() - interval '24 hours'), count(*),
         count(*) filter (where f.status = 'accepted'),
         count(*) filter (where f.status in ('accepted', 'declined') or (f.status = 'pending' and f.created_at < now() - interval '2 days'))
    into fr24, fr14, fr_acc, fr_answered
    from public.friend_requests f where f.sender_id = u and f.created_at > now() - interval '14 days';
  if fr24 >= 20 then sig := sig || public.botguard_sig('friend_burst', 20, 'Many friend requests in 24 hours', fr24 || ' sent');
  elsif fr24 >= 10 then sig := sig || public.botguard_sig('friend_burst', 10, 'Many friend requests in 24 hours', fr24 || ' sent'); end if;
  if fr_answered >= 8 and fr_acc * 4 < fr_answered then
    sig := sig || public.botguard_sig('friend_ignored', 15, 'Most friend requests are not accepted', fr_acc || ' of ' || fr_answered || ' accepted in 14 days'); end if;

  -- 3. message requests (people who aren't friends) and how they were received
  select count(*) filter (where m.joined_at > now() - interval '24 hours'), count(*), count(*) filter (where m.state = 'declined')
    into rq24, rq30, rq_dec
    from public.conversation_members m where m.added_by = u and m.user_id <> u and m.state in ('request', 'declined') and m.joined_at > now() - interval '30 days';
  if rq24 >= 15 then sig := sig || public.botguard_sig('request_burst', 20, 'Many message requests to people who aren''t friends', rq24 || ' in 24 hours');
  elsif rq24 >= 5 then sig := sig || public.botguard_sig('request_burst', 10, 'Many message requests to people who aren''t friends', rq24 || ' in 24 hours'); end if;
  if rq_dec >= 8 then sig := sig || public.botguard_sig('requests_deleted', 20, 'People deleted their message requests', rq_dec || ' in 30 days');
  elsif rq_dec >= 3 then sig := sig || public.botguard_sig('requests_deleted', 10, 'People deleted their message requests', rq_dec || ' in 30 days'); end if;

  -- 4. reached the new-account limits
  if is_new then
    hit := fr24 >= cfg.new_friend_requests_per_day or rq24 >= cfg.new_requests_per_day
      or exists (select 1 from public.friend_requests f where f.sender_id = u and f.created_at > now() - interval '24 hours'
                 group by date_trunc('hour', f.created_at) having count(*) >= cfg.new_friend_requests_per_hour)
      or exists (select 1 from public.conversation_members m where m.added_by = u and m.user_id <> u and m.state in ('request', 'declined') and m.joined_at > now() - interval '24 hours'
                 group by date_trunc('hour', m.joined_at) having count(*) >= cfg.new_requests_per_hour);
    if hit then sig := sig || public.botguard_sig('hit_limits', 10, 'Reached the new-account limits', 'Sent as many friend or message requests as a new account is allowed'); end if;
  end if;

  -- 5. what message requests contained (categories only; message requests only) + the same text to many people
  if scan then
    select count(distinct e.other_id) filter (where e.cats && array['contact', 'phone']), count(distinct e.other_id) filter (where 'payment' = any(e.cats)),
           count(distinct e.other_id) filter (where 'crypto' = any(e.cats)), count(distinct e.other_id) filter (where 'link' = any(e.cats))
      into p_contact, p_pay, p_crypto, p_link
      from public.risk_events e where e.user_id = u and e.kind = 'dm_pattern' and e.created_at > now() - interval '30 days';
    if p_contact > 0 then sig := sig || public.botguard_sig('dm_contact', case when p_contact >= 3 then 20 else 10 end, 'Asked people to move to another app or shared a phone number', 'In message requests to ' || p_contact || case when p_contact = 1 then ' person' else ' people' end); end if;
    if p_pay > 0 then sig := sig || public.botguard_sig('dm_payment', case when p_pay >= 3 then 25 else 15 end, 'Mentioned payments (Cash App, Venmo, gift cards…)', 'In message requests to ' || p_pay || case when p_pay = 1 then ' person' else ' people' end); end if;
    if p_crypto > 0 then sig := sig || public.botguard_sig('dm_crypto', case when p_crypto >= 3 then 25 else 15 end, 'Mentioned crypto, investing or a wallet address', 'In message requests to ' || p_crypto || case when p_crypto = 1 then ' person' else ' people' end); end if;
    if p_link >= 3 then sig := sig || public.botguard_sig('dm_links', 10, 'Sent links to people who aren''t friends', 'In message requests to ' || p_link || ' people'); end if;
    select coalesce(max(z.c), 0) into same from (
      select count(distinct x.conversation_id) as c from public.messages x
        join public.conversation_members o on o.conversation_id = x.conversation_id and o.user_id <> u and o.added_by = u and o.state in ('request', 'declined')
       where x.sender_id = u and x.kind = 'text' and x.deleted_at is null and char_length(x.body) >= 15 and x.created_at > now() - interval '7 days'
       group by md5(lower(regexp_replace(btrim(x.body), '\s+', ' ', 'g')))) z;
    if same >= 8 then sig := sig || public.botguard_sig('same_message', 25, 'Sent the same message to many people', 'Identical message requests to ' || same || ' people in 7 days');
    elsif same >= 3 then sig := sig || public.botguard_sig('same_message', 15, 'Sent the same message to many people', 'Identical message requests to ' || same || ' people in 7 days'); end if;
  end if;

  -- 6. public profile text (bio + display name are public)
  flags := public.botguard_text_flags(coalesce(prof.public_bio, '') || ' ' || coalesce(prof.display_name, ''));
  n := (case when flags && array['contact', 'phone'] then 10 else 0 end) + (case when 'payment' = any(flags) then 10 else 0 end) + (case when 'crypto' = any(flags) then 10 else 0 end);
  if n > 0 then sig := sig || public.botguard_sig('profile_text', least(n, 20), 'Public bio or name points people elsewhere or to money',
    'Mentions ' || array_to_string(array(select case f when 'contact' then 'another app' when 'phone' then 'a phone number' when 'payment' then 'payments' when 'crypto' then 'crypto or investing' end
                                         from unnest(flags) f where f <> 'link'), ', ')); end if;

  -- 7. lots of outreach, no training
  select (select count(*) from public.workouts w where w.user_id = u and not w.deleted) + (select count(*) from public.gps_routes g where g.user_id = u and not g.deleted) into work;
  if work = 0 and age_days >= 1 and (fr14 >= 8 or rq30 >= 8) then
    sig := sig || public.botguard_sig('no_training', 10, 'Lots of outreach, no workouts logged', 'No synced workouts or routes'); end if;

  -- 8. brand-new account reaching out fast
  if is_new and fr24 + rq24 >= 5 then
    sig := sig || public.botguard_sig('new_and_fast', 10, 'New account reaching out fast', 'Account is ' || floor(age_days)::int || case when floor(age_days) = 1 then ' day' else ' days' end || ' old'); end if;

  -- 9. throwaway email provider
  dom := lower(split_part(coalesce(usr.email, ''), '@', 2));
  if dom <> '' and exists (select 1 from public.disposable_email_domains d where d.domain = dom) then
    sig := sig || public.botguard_sig('disposable_email', 10, 'Throwaway email address', dom); end if;

  -- 10. look-alike accounts created together, 11. auto-generated looking username
  if prof.username is not null then
    stem := regexp_replace(prof.username, '[0-9_.]+$', '');
    if char_length(stem) >= 3 then
      select count(*) into n from public.social_profiles p
       where p.id <> u and p.created_at between prof.created_at - interval '30 minutes' and prof.created_at + interval '30 minutes'
         and regexp_replace(p.username, '[0-9_.]+$', '') = stem;
      if n >= 2 then sig := sig || public.botguard_sig('lookalikes', 15, 'Similar accounts joined at the same time', n || ' other accounts named "' || stem || '…" joined within 30 minutes'); end if;
    end if;
    if prof.username ~ '^[a-z._]+[0-9]{4,}$' then sig := sig || public.botguard_sig('numbered_name', 5, 'Username ends in a long number', '@' || prof.username); end if;
  end if;

  -- 12. earlier spam / fake-account decisions still standing
  select count(*) into prior from public.moderation_actions a where a.target_user_id = u and a.action in ('warn', 'restrict_messaging', 'suspend')
     and a.guideline in ('spam', 'authentic') and a.reversed_at is null and a.created_at > now() - interval '180 days';
  if prior > 0 then sig := sig || public.botguard_sig('prior_decision', 15, 'Earlier spam or fake-account decision', prior || case when prior = 1 then ' decision' else ' decisions' end || ' in 180 days'); end if;

  -- trust signals (lower the score)
  if coalesce(prof.is_verified, false) then sig := sig || public.botguard_sig('verified', -25, 'Verified by HYBRD staff', null); end if;
  if work >= 5 then sig := sig || public.botguard_sig('trains', -10, 'Logs workouts', work || ' synced workouts and routes'); end if;
  if coalesce(prof.friend_count, 0) >= 5 then sig := sig || public.botguard_sig('friends', -5, 'Has accepted friendships', prof.friend_count || ' friends'); end if;
  if age_days >= 60 and rep = 0 then sig := sig || public.botguard_sig('established', -5, 'Account older than 60 days', null); end if;

  select coalesce(sum((e->>'points')::int), 0) into total from jsonb_array_elements(sig) e;
  total := greatest(0, least(100, total));
  select coalesce(jsonb_agg(e order by (e->>'points')::int desc), '[]'::jsonb) into sig from jsonb_array_elements(sig) e;
  return jsonb_build_object('score', total, 'level', public.botguard_level(total), 'signals', sig,
    'facts', jsonb_build_object('age_days', floor(age_days)::int, 'new_account', is_new, 'text_signals', scan,
      'friend_requests_24h', fr24, 'friend_requests_14d', fr14, 'friend_requests_answered_14d', fr_answered, 'friend_requests_accepted_14d', fr_acc,
      'message_requests_24h', rq24, 'message_requests_30d', rq30, 'message_requests_deleted_30d', rq_dec,
      'pattern_people', jsonb_build_object('contact', p_contact, 'payment', p_pay, 'crypto', p_crypto, 'link', p_link), 'same_message_people', same,
      'workouts', work, 'friends', coalesce(prof.friend_count, 0), 'spam_reporters_60d', rep, 'other_reporters_60d', rep_other));
end $$;

-- Re-score one account and keep its queue row in step. Staff are never queued. An account marked as a real person
-- re-opens only when its score climbs 15+ points above the cleared score or a new spam / scam report arrives.
create or replace function public.botguard_rescore(u uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare j jsonb; sc integer; f public.risk_flags; th integer; new_rep boolean;
begin
  if u is null then return; end if;
  if exists (select 1 from public.staff_members s where s.user_id = u) then delete from public.risk_flags where user_id = u; return; end if;
  j := public.botguard_score(u);
  sc := (j->>'score')::int;
  th := coalesce((select s.queue_threshold from public.botguard_settings s where s.id = 1), 30);
  select * into f from public.risk_flags x where x.user_id = u;
  if f.user_id is null then
    if sc >= th then insert into public.risk_flags (user_id, score, level, signals) values (u, sc, j->>'level', j->'signals') on conflict (user_id) do nothing; end if;
    return;
  end if;
  if f.status = 'cleared' and sc >= th then
    new_rep := exists (select 1 from public.reports r where r.target_user_id = u and r.reason in ('spam', 'scam', 'fake', 'impersonation') and r.created_at > coalesce(f.reviewed_at, f.first_flagged_at))
            or exists (select 1 from public.message_reports r where r.target_user_id = u and r.reason in ('spam', 'scam', 'fake', 'impersonation') and r.created_at > coalesce(f.reviewed_at, f.first_flagged_at));
    if new_rep or sc >= coalesce(f.cleared_score, 0) + 15 then
      update public.risk_flags set status = 'open', reopened_at = now(),
        reopen_reason = case when new_rep then 'New spam or scam report after being marked as a real person' else 'Score rose after being marked as a real person' end
       where user_id = u;
    end if;
  end if;
  update public.risk_flags set score = sc, level = j->>'level', signals = j->'signals', last_scored_at = now() where user_id = u;
end $$;

-- Re-score everyone with recent activity (cheap at beta scale; called when staff open the queue). Also drops pattern
-- events older than 90 days.
create or replace function public.botguard_refresh() returns integer
language plpgsql security definer set search_path = '' as $$
declare u uuid; n integer := 0;
begin
  delete from public.risk_events where created_at < now() - interval '90 days';
  for u in
    select distinct x.id from (
      select f.sender_id as id from public.friend_requests f where f.created_at > now() - interval '14 days'
      union select m.added_by from public.conversation_members m where m.state in ('request', 'declined') and m.joined_at > now() - interval '30 days' and m.added_by is not null
      union select e.user_id from public.risk_events e where e.created_at > now() - interval '30 days'
      union select r.target_user_id from public.reports r where r.created_at > now() - interval '60 days' and r.target_user_id is not null
      union select r.target_user_id from public.message_reports r where r.created_at > now() - interval '60 days' and r.target_user_id is not null
      union select a.id from auth.users a where a.created_at > now() - interval '14 days'
      union select k.user_id from public.risk_flags k where k.status <> 'actioned') x
    where x.id is not null
    limit 2000
  loop
    perform public.botguard_rescore(u); n := n + 1;
  end loop;
  return n;
end $$;

-- Limits apply to: accounts younger than new_account_days, and (if on) accounts with an open High score. Never to staff
-- or verified accounts.
create or replace function public.botguard_limit_kind(u uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when u is null or exists (select 1 from public.staff_members s where s.user_id = u)
      or coalesce((select p.is_verified from public.social_profiles p where p.id = u), false) then null
    when (select x.created_at from auth.users x where x.id = u) > now() - make_interval(days => coalesce((select s.new_account_days from public.botguard_settings s where s.id = 1), 7)) then 'new'
    when coalesce((select s.throttle_high_risk from public.botguard_settings s where s.id = 1), true)
      and exists (select 1 from public.risk_flags f where f.user_id = u and f.status = 'open'
                  and f.score >= coalesce((select s.high_threshold from public.botguard_settings s where s.id = 1), 60)) then 'flagged'
    else null end
$$;

-- ---------- server-side limits (triggers) ----------
create or replace function public.botguard_friend_requests_throttle() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text := public.botguard_limit_kind(new.sender_id); cfg public.botguard_settings; w text;
begin
  if k is null then return new; end if;
  select * into cfg from public.botguard_settings s where s.id = 1;
  w := case when k = 'new' then ' for new accounts' else ' right now' end;
  perform public.social_rate_check((select count(*) from public.friend_requests f where f.sender_id = new.sender_id and f.created_at > now() - interval '1 hour'), cfg.new_friend_requests_per_hour, 'friend requests an hour' || w);
  perform public.social_rate_check((select count(*) from public.friend_requests f where f.sender_id = new.sender_id and f.created_at > now() - interval '1 day'), cfg.new_friend_requests_per_day, 'friend requests a day' || w);
  return new;
end $$;
drop trigger if exists botguard_friend_requests_throttle on public.friend_requests;
create trigger botguard_friend_requests_throttle before insert on public.friend_requests for each row execute function public.botguard_friend_requests_throttle();

-- Message requests = someone added to a chat in state 'request' (not friends, not accepted yet).
create or replace function public.botguard_requests_throttle() returns trigger
language plpgsql security definer set search_path = '' as $$
declare me uuid := new.added_by; k text; cfg public.botguard_settings; w text;
begin
  if new.state <> 'request' or me is null or me = new.user_id then return new; end if;
  k := public.botguard_limit_kind(me);
  if k is null then return new; end if;
  select * into cfg from public.botguard_settings s where s.id = 1;
  w := case when k = 'new' then ' for new accounts' else ' right now' end;
  perform public.social_rate_check((select count(*) from public.conversation_members m where m.added_by = me and m.user_id <> me and m.state in ('request', 'declined') and m.joined_at > now() - interval '1 hour'), cfg.new_requests_per_hour, 'message requests an hour' || w);
  perform public.social_rate_check((select count(*) from public.conversation_members m where m.added_by = me and m.user_id <> me and m.state in ('request', 'declined') and m.joined_at > now() - interval '1 day'), cfg.new_requests_per_day, 'message requests a day' || w);
  return new;
end $$;
drop trigger if exists botguard_requests_throttle on public.conversation_members;
create trigger botguard_requests_throttle before insert on public.conversation_members for each row execute function public.botguard_requests_throttle();

-- Pattern check on message REQUESTS only (recipient hasn't accepted). Stores categories, never text. Never blocks or
-- slows a message: any error is swallowed.
create or replace function public.botguard_messages_scan() returns trigger
language plpgsql security definer set search_path = '' as $$
declare cats text[]; other uuid;
begin
  if new.sender_id is null or char_length(coalesce(new.body, '')) < 3 then return null; end if;
  if coalesce((select s.dm_scan from public.botguard_settings s where s.id = 1), 'requests') <> 'requests' then return null; end if;
  select m.user_id into other from public.conversation_members m join public.conversations c on c.id = m.conversation_id
   where m.conversation_id = new.conversation_id and c.kind = 'direct' and m.user_id <> new.sender_id and m.state in ('request', 'declined') limit 1;
  if other is null then return null; end if;
  cats := public.botguard_text_flags(new.body);
  if coalesce(cardinality(cats), 0) > 0 then
    insert into public.risk_events (user_id, kind, cats, other_id) values (new.sender_id, 'dm_pattern', cats, other);
  end if;
  return null;
exception when others then return null;
end $$;
drop trigger if exists botguard_messages_scan on public.messages;
create trigger botguard_messages_scan after insert on public.messages for each row when (new.kind = 'text') execute function public.botguard_messages_scan();

-- A new report re-scores the reported account right away (never blocks the report).
create or replace function public.botguard_after_report() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin perform public.botguard_rescore(new.target_user_id); exception when others then null; end;
  return null;
end $$;
drop trigger if exists botguard_after_report on public.reports;
create trigger botguard_after_report after insert on public.reports for each row when (new.target_user_id is not null) execute function public.botguard_after_report();
drop trigger if exists botguard_after_report on public.message_reports;
create trigger botguard_after_report after insert on public.message_reports for each row when (new.target_user_id is not null) execute function public.botguard_after_report();

-- Undo path: reinstating an account, a reversed appeal or a lifted decision clears the queue row and the email block.
create or replace function public.botguard_after_decision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- only when the decision being undone is a termination (a reversed appeal of a warning keeps the block)
  if new.action in ('reinstate', 'appeal_reversed')
     and exists (select 1 from public.moderation_actions d where d.id = new.decision_id and d.action = 'terminate') then
    delete from public.signup_blocks where user_id = new.target_user_id;
  end if;
  update public.risk_flags set status = 'cleared', cleared_score = score, reviewed_at = now(), reviewed_by = new.moderator_id, decision_id = null
   where user_id = new.target_user_id and status = 'actioned' and decision_id is not distinct from new.decision_id;
  return null;
end $$;
drop trigger if exists botguard_after_decision on public.moderation_actions;
create trigger botguard_after_decision after insert on public.moderation_actions for each row
  when (new.action in ('reinstate', 'appeal_reversed', 'lift') and new.target_user_id is not null) execute function public.botguard_after_decision();

-- Removed accounts' emails can't sign up again (or be switched to). The check is one indexed lookup.
create or replace function public.botguard_signup_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email is not null and (tg_op = 'INSERT' or new.email is distinct from old.email)
     and exists (select 1 from public.signup_blocks b where b.email_hash = public.botguard_email_hash(new.email)) then
    raise exception 'signup_blocked: this email can''t be used for a HYBRD account' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists botguard_signup_guard on auth.users;
create trigger botguard_signup_guard before insert or update of email on auth.users for each row execute function public.botguard_signup_guard();

-- ---------- staff RPCs ----------
create or replace function public.admin_risk_counts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.staff_require();
begin
  return jsonb_build_object(
    'open', (select count(*) from public.risk_flags f where f.status = 'open'),
    'high', (select count(*) from public.risk_flags f where f.status = 'open' and f.level = 'high'),
    'cleared_30d', (select count(*) from public.risk_flags f where f.status = 'cleared' and f.reviewed_at > now() - interval '30 days'),
    'actioned_30d', (select count(*) from public.risk_flags f where f.status = 'actioned' and f.reviewed_at > now() - interval '30 days'),
    'last_scored_at', (select max(f.last_scored_at) from public.risk_flags f));
end $$;

-- The queue. p_status: open | high | cleared | actioned | all. Re-scores recent activity first unless p_refresh = false.
create or replace function public.admin_risk_queue(p_status text default 'open', p_q text default null, p_refresh boolean default true, p_limit integer default 100) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := public.staff_require(); q text := lower(btrim(coalesce(p_q, ''))); n integer := 0;
begin
  if p_status not in ('open', 'high', 'cleared', 'actioned', 'all') then raise exception 'admin_invalid: status' using errcode = 'P0001'; end if;
  if p_refresh then n := public.botguard_refresh(); end if;
  return jsonb_build_object('refreshed', n, 'at', now(), 'rows', coalesce((select jsonb_agg(r order by (r->>'score')::int desc, r->>'first_flagged_at' desc) from (
    select jsonb_build_object('user', public.admin_person(f.user_id) || jsonb_build_object('avatar_path', p.avatar_path),
      'score', f.score, 'level', f.level, 'status', f.status, 'signals', f.signals, 'first_flagged_at', f.first_flagged_at, 'last_scored_at', f.last_scored_at,
      'reviewed_at', f.reviewed_at, 'reviewed_by', public.admin_person(f.reviewed_by), 'reopened_at', f.reopened_at, 'reopen_reason', f.reopen_reason,
      'joined_at', u.created_at, 'user_status', public.admin_user_status(f.user_id)) as r
      from public.risk_flags f join auth.users u on u.id = f.user_id left join public.social_profiles p on p.id = f.user_id
     where (p_status = 'all' or (p_status = 'high' and f.status = 'open' and f.level = 'high') or f.status = p_status)
       and (q = '' or p.username ilike '%' || q || '%' or p.display_name ilike '%' || q || '%')
     order by f.score desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) z), '[]'::jsonb));
end $$;

-- One account: fresh score, signals, counts, public profile text, reports against them (links into the existing report
-- cases, where reported content is visible), decisions, and the queue row. Never private message text.
create or replace function public.admin_risk_case(p_user uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := public.staff_require(); j jsonb; f public.risk_flags; usr record; prof record;
begin
  select x.id, x.email, x.created_at, x.last_sign_in_at into usr from auth.users x where x.id = p_user;
  if usr.id is null then raise exception 'admin_not_found: account not found' using errcode = 'P0001'; end if;
  perform public.botguard_rescore(p_user);
  j := public.botguard_score(p_user);
  select * into f from public.risk_flags x where x.user_id = p_user;
  select p.public_bio, p.display_name, p.avatar_path, p.created_at, p.privacy into prof from public.social_profiles p where p.id = p_user;
  return jsonb_build_object(
    'user', public.admin_person(p_user) || jsonb_build_object('avatar_path', prof.avatar_path),
    'user_status', public.admin_user_status(p_user),
    'staff_role', (select s.role from public.staff_members s where s.user_id = p_user),
    'email', case when public.is_owner() then usr.email else null end,
    'email_domain', lower(split_part(coalesce(usr.email, ''), '@', 2)),
    'joined_at', usr.created_at, 'last_sign_in_at', usr.last_sign_in_at, 'profile_created_at', prof.created_at,
    'public_bio', prof.public_bio, 'profile_flags', to_jsonb(public.botguard_text_flags(coalesce(prof.public_bio, '') || ' ' || coalesce(prof.display_name, ''))),
    'score', j->'score', 'level', j->'level', 'signals', j->'signals', 'facts', j->'facts',
    'flag', case when f.user_id is null then null else jsonb_build_object('status', f.status, 'first_flagged_at', f.first_flagged_at, 'reviewed_at', f.reviewed_at,
      'reviewed_by', public.admin_person(f.reviewed_by), 'cleared_score', f.cleared_score, 'decision_id', f.decision_id, 'reopened_at', f.reopened_at, 'reopen_reason', f.reopen_reason) end,
    'signup_blocked', exists (select 1 from public.signup_blocks b where b.user_id = p_user),
    'reports', coalesce((select jsonb_agg(r order by r->>'created_at' desc) from (
        select jsonb_build_object('store', 'social', 'id', r.id, 'reason', r.reason, 'target_type', r.target_type, 'status', public.admin_status_of('social', r.status), 'created_at', r.created_at) as r
          from public.reports r where r.target_user_id = p_user and r.created_at > now() - interval '180 days'
        union all
        select jsonb_build_object('store', 'messages', 'id', r.id, 'reason', r.reason, 'target_type', r.target_type, 'status', public.admin_status_of('messages', r.status), 'created_at', r.created_at)
          from public.message_reports r where r.target_user_id = p_user and r.created_at > now() - interval '180 days'
        limit 50) z), '[]'::jsonb),
    'decisions', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'guideline', a.guideline, 'note', a.note, 'internal', a.internal_note,
        'ends_at', a.ends_at, 'reversed_at', a.reversed_at, 'created_at', a.created_at, 'moderator', public.admin_person(a.moderator_id)) order by a.created_at desc)
        from (select * from public.moderation_actions a where a.target_user_id = p_user order by a.created_at desc limit 30) a), '[]'::jsonb));
end $$;

-- Staff actions. clear = "Real person" (stays out of the queue unless clearly new signals) · reopen · warn ·
-- restrict_messaging · suspend (through admin_enforce: same rules, notes, appeals) · remove (owners: terminate +
-- clean-up + optional email block). Returns {decision_id, ...counts}.
create or replace function public.admin_risk_act(p_user uuid, p_action text, p_note text default null, p_internal text default null, p_days integer default null,
  p_guideline text default null, p_block_email boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.staff_require(); my_role text := public.staff_role(); their_role text; aid uuid; j jsonb; sc integer;
  n_fr integer := 0; n_rq integer := 0; n_sess integer := 0; blocked boolean := false; em text;
begin
  if p_action not in ('clear', 'reopen', 'warn', 'restrict_messaging', 'suspend', 'remove') then raise exception 'admin_invalid: action' using errcode = 'P0001'; end if;
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then raise exception 'admin_not_found: account not found' using errcode = 'P0001'; end if;
  if p_user = me then raise exception 'mod_self: you can''t take action on your own account' using errcode = 'P0001'; end if;
  select s.role into their_role from public.staff_members s where s.user_id = p_user;
  if their_role is not null then raise exception 'staff_target: staff accounts aren''t part of Bot & scam watch' using errcode = 'P0001'; end if;
  if p_internal is not null and char_length(p_internal) > 1000 then raise exception 'admin_note: the internal note is too long' using errcode = 'P0001'; end if;
  j := public.botguard_score(p_user); sc := (j->>'score')::int;
  insert into public.risk_flags (user_id, score, level, signals) values (p_user, sc, j->>'level', j->'signals') on conflict (user_id) do nothing;

  if p_action = 'clear' then
    update public.risk_flags set status = 'cleared', cleared_score = sc, score = sc, level = j->>'level', signals = j->'signals', reviewed_at = now(), reviewed_by = me,
      reopened_at = null, reopen_reason = null, last_scored_at = now() where user_id = p_user;
    insert into public.moderation_actions (moderator_id, target_user_id, action, internal_note) values (me, p_user, 'risk_clear', left(nullif(btrim(coalesce(p_internal, '')), ''), 1000)) returning id into aid;
    return jsonb_build_object('decision_id', aid);
  end if;
  if p_action = 'reopen' then
    update public.risk_flags set status = 'open', reopened_at = now(), reopen_reason = 'Re-opened by staff', reviewed_at = now(), reviewed_by = me where user_id = p_user;
    insert into public.moderation_actions (moderator_id, target_user_id, action, internal_note) values (me, p_user, 'risk_reopen', left(nullif(btrim(coalesce(p_internal, '')), ''), 1000)) returning id into aid;
    return jsonb_build_object('decision_id', aid);
  end if;

  if p_action = 'remove' then
    if my_role <> 'owner' then raise exception 'owner_only: only an owner can remove an account' using errcode = 'P0001'; end if;
    aid := public.admin_enforce(p_user, 'terminate', coalesce(p_guideline, 'authentic'), p_note, p_internal, null, null, null);
    update public.friend_requests set status = 'cancelled', responded_at = now() where sender_id = p_user and status = 'pending';
    get diagnostics n_fr = row_count;
    update public.conversation_members m set state = 'declined' from public.conversations c
     where c.id = m.conversation_id and m.added_by = p_user and m.user_id <> p_user and m.state = 'request';
    get diagnostics n_rq = row_count;
    if to_regclass('auth.sessions') is not null then
      execute 'delete from auth.sessions where user_id = $1' using p_user;
      get diagnostics n_sess = row_count;
    end if;
    if coalesce(p_block_email, true) then
      select x.email into em from auth.users x where x.id = p_user;
      if em is not null and em <> '' then
        insert into public.signup_blocks (email_hash, user_id, reason, created_by) values (public.botguard_email_hash(em), p_user, left(btrim(p_note), 500), me)
        on conflict (email_hash) do update set user_id = excluded.user_id, reason = excluded.reason, created_by = excluded.created_by, created_at = now();
        blocked := true;
      end if;
    end if;
    insert into public.moderation_actions (moderator_id, target_user_id, action, decision_id, internal_note)
    values (me, p_user, 'risk_remove', aid, 'Bot & scam watch clean-up: ' || n_fr || ' pending friend requests cancelled, ' || n_rq || ' message requests hidden, '
      || n_sess || ' sessions signed out' || case when blocked then ', email blocked from signing up again' else '' end || '.');
  else
    aid := public.admin_enforce(p_user, p_action, coalesce(p_guideline, 'spam'), p_note, p_internal, p_days, null, null);
  end if;
  update public.risk_flags set status = 'actioned', decision_id = aid, score = sc, level = j->>'level', signals = j->'signals', reviewed_at = now(), reviewed_by = me,
    last_scored_at = now() where user_id = p_user;
  return jsonb_build_object('decision_id', aid, 'friend_requests_cancelled', n_fr, 'message_requests_hidden', n_rq, 'sessions_revoked', n_sess, 'email_blocked', blocked);
end $$;

create or replace function public.admin_risk_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.staff_require(); s public.botguard_settings;
begin
  select * into s from public.botguard_settings x where x.id = 1;
  return jsonb_build_object('queue_threshold', s.queue_threshold, 'high_threshold', s.high_threshold, 'new_account_days', s.new_account_days,
    'new_requests_per_hour', s.new_requests_per_hour, 'new_requests_per_day', s.new_requests_per_day,
    'new_friend_requests_per_hour', s.new_friend_requests_per_hour, 'new_friend_requests_per_day', s.new_friend_requests_per_day,
    'throttle_high_risk', s.throttle_high_risk, 'dm_scan', s.dm_scan, 'updated_at', s.updated_at, 'updated_by', public.admin_person(s.updated_by),
    'signup_blocks', (select count(*) from public.signup_blocks));
end $$;

-- Owners only. Keys not given keep their value. Turning text checks off deletes every stored pattern event.
create or replace function public.admin_risk_set_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.staff_require(true); before public.botguard_settings; after public.botguard_settings;
begin
  select * into before from public.botguard_settings x where x.id = 1;
  begin
    update public.botguard_settings set
      queue_threshold = coalesce((p->>'queue_threshold')::smallint, queue_threshold),
      high_threshold = coalesce((p->>'high_threshold')::smallint, high_threshold),
      new_account_days = coalesce((p->>'new_account_days')::smallint, new_account_days),
      new_requests_per_hour = coalesce((p->>'new_requests_per_hour')::smallint, new_requests_per_hour),
      new_requests_per_day = coalesce((p->>'new_requests_per_day')::smallint, new_requests_per_day),
      new_friend_requests_per_hour = coalesce((p->>'new_friend_requests_per_hour')::smallint, new_friend_requests_per_hour),
      new_friend_requests_per_day = coalesce((p->>'new_friend_requests_per_day')::smallint, new_friend_requests_per_day),
      throttle_high_risk = coalesce((p->>'throttle_high_risk')::boolean, throttle_high_risk),
      dm_scan = coalesce(p->>'dm_scan', dm_scan),
      updated_by = me, updated_at = now()
     where id = 1 returning * into after;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'admin_invalid: those settings are out of range' using errcode = 'P0001';
  end;
  if before.dm_scan = 'requests' and after.dm_scan = 'off' then delete from public.risk_events where kind = 'dm_pattern'; end if;
  insert into public.moderation_actions (moderator_id, target_user_id, action, internal_note)
  values (me, null, 'risk_settings', left('Bot & scam watch settings changed: ' || (
    select coalesce(string_agg(k || ' ' || (to_jsonb(before)->>k) || ' → ' || (to_jsonb(after)->>k), ', '), 'no change')
      from jsonb_object_keys(to_jsonb(after) - 'updated_at' - 'updated_by' - 'id') k where (to_jsonb(before)->>k) is distinct from (to_jsonb(after)->>k)), 1000));
  return public.admin_risk_settings();
end $$;

-- ---------- grants ----------
revoke execute on function public.botguard_text_flags(text), public.botguard_email_norm(text), public.botguard_email_hash(text), public.botguard_sig(text, integer, text, text),
  public.botguard_level(integer), public.botguard_score(uuid), public.botguard_rescore(uuid), public.botguard_refresh(), public.botguard_limit_kind(uuid),
  public.botguard_friend_requests_throttle(), public.botguard_requests_throttle(), public.botguard_messages_scan(), public.botguard_after_report(),
  public.botguard_after_decision(), public.botguard_signup_guard() from public, anon, authenticated;
revoke execute on function public.admin_risk_counts(), public.admin_risk_queue(text, text, boolean, integer), public.admin_risk_case(uuid),
  public.admin_risk_act(uuid, text, text, text, integer, text, boolean), public.admin_risk_settings(), public.admin_risk_set_settings(jsonb) from public, anon;
grant execute on function public.admin_risk_counts(), public.admin_risk_queue(text, text, boolean, integer), public.admin_risk_case(uuid),
  public.admin_risk_act(uuid, text, text, text, integer, text, boolean), public.admin_risk_settings(), public.admin_risk_set_settings(jsonb) to authenticated;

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

-- =====================================================================================================================
-- OWNER AUDIENCE INSIGHTS (HYBRD Staff › Insights) — added 24 Dec 2026, LOCAL ONLY until Jose approves.
-- Safe to re-run (idempotent).
--
-- What already exists and is REUSED (nothing is duplicated):
--   • age / sex: profiles.data (the synced app profile JSON: age, sex, optional dob, onboarded)
--   • date of birth: profiles.data->>'dob', else social_private.birth_date (Friends & Stories 13+ gate)
--   • activities: public.workouts (day + data->>'type'; deleted / sample / rest-day rows are skipped)
-- What this adds:
--   • public.audience_presence — ONE row per signed-in account: a coarse country code (ISO 3166-1 alpha-2) worked out on
--     the device from its time zone / language region, plus when the account was last seen. No IP address, no GPS
--     coordinates and no time zone name are stored.
--   • public.audience_touch(country, source) — the signed-in app reports its own coarse country (own row only).
--   • public.admin_audience_insights(days) — OWNER-ONLY aggregates (counts only, never individual rows or PII).
-- =====================================================================================================================

create table if not exists public.audience_presence (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  country_code   text,
  country_source text,
  first_seen_at  timestamptz not null default now(),
  last_seen_at   timestamptz not null default now()
);
alter table public.audience_presence drop constraint if exists audience_presence_country_chk;
alter table public.audience_presence add constraint audience_presence_country_chk check (country_code is null or country_code ~ '^[A-Z]{2}$');
alter table public.audience_presence drop constraint if exists audience_presence_source_chk;
alter table public.audience_presence add constraint audience_presence_source_chk check (country_source is null or country_source in ('timezone', 'locale'));
create index if not exists audience_presence_country_idx on public.audience_presence (country_code);
create index if not exists audience_presence_seen_idx on public.audience_presence (last_seen_at);

-- RLS on, and NO policies + NO grants: nobody can read or write the table through the API. The two SECURITY DEFINER
-- functions below are the only way in (audience_touch writes the caller's own row; admin_audience_insights returns counts).
alter table public.audience_presence enable row level security;
revoke all on public.audience_presence from public, anon, authenticated;

-- Signed-in app: remember my coarse country and that I opened HYBRD. Writes at most once every 10 minutes per account.
create or replace function public.audience_touch(p_country text default null, p_source text default null) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); cc text := upper(nullif(btrim(coalesce(p_country, '')), '')); src text := lower(nullif(btrim(coalesce(p_source, '')), ''));
begin
  if me is null then raise exception 'not_signed_in: sign in first' using errcode = 'P0001'; end if;
  if cc is not null and cc !~ '^[A-Z]{2}$' then cc := null; end if;          -- ignore junk instead of failing the app
  if cc is null or src is null or src not in ('timezone', 'locale') then src := case when cc is null then null else 'timezone' end; end if;
  insert into public.audience_presence as a (user_id, country_code, country_source)
    values (me, cc, src)
  on conflict (user_id) do update
    set country_code = coalesce(excluded.country_code, a.country_code),
        country_source = case when excluded.country_code is not null then excluded.country_source else a.country_source end,
        last_seen_at = now()
    where a.last_seen_at < now() - interval '10 minutes'
       or (excluded.country_code is not null and excluded.country_code is distinct from a.country_code);
end $$;

-- Owner-only aggregates for HYBRD Staff › Insights. p_days is one of 7, 14, 30, 90 (anything else → 30).
create or replace function public.admin_audience_insights(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  d integer := case when p_days in (7, 14, 30, 90) then p_days else 30 end;
  today date := (now() at time zone 'utc')::date;
  start_day date;
  result jsonb;
begin
  perform public.staff_require(true);   -- owners only (same check as the Code section); moderators get owner_only
  start_day := today - (d - 1);

  with members as (
    select u.id,
           u.last_sign_in_at,
           ap.country_code,
           ap.last_seen_at,
           p.data as pdata,
           sp.birth_date as social_birth
      from auth.users u
      left join public.audience_presence ap on ap.user_id = u.id
      left join public.profiles p on p.id = u.id
      left join public.social_private sp on sp.id = u.id
  ),
  ages as (
    select m.id,
           case
             when m.pdata->>'dob' ~ '^\d{4}-\d{2}-\d{2}' then extract(year from age(today, left(m.pdata->>'dob', 10)::date))::int
             when m.social_birth is not null then extract(year from age(today, m.social_birth))::int
             -- The app profile starts with default age 30 / sex 'male' before onboarding, so only trust them once onboarded.
             when m.pdata->>'onboarded' = 'true' and m.pdata->>'age' ~ '^\d{1,3}(\.\d+)?$' then floor((m.pdata->>'age')::numeric)::int
           end as age,
           case when m.pdata->>'onboarded' = 'true' then lower(nullif(btrim(m.pdata->>'sex'), '')) end as sex
      from members m
  ),
  ages2 as (
    select id, case when age between 13 and 120 then age end as age, sex from ages
  ),
  acts as (
    select w.user_id, coalesce(w.day, case when w.data->>'date' ~ '^\d{4}-\d{2}-\d{2}' then left(w.data->>'date', 10)::date end) as day,
           coalesce(nullif(w.data->>'type', ''), 'other') as type
      from public.workouts w
     where not w.deleted
       and coalesce(w.data->>'sample', 'false') <> 'true'
       and coalesce(w.data->>'source', '') <> 'sample'
       and w.id not like 'sample%'
       and coalesce(w.data->>'type', '') <> 'rest'
  ),
  acts_range as (
    select * from acts where day between start_day and today
  ),
  active as (   -- active in range = opened HYBRD, signed in, or logged an activity in the range
    select m.id from members m
     where (m.last_seen_at at time zone 'utc')::date >= start_day
        or (m.last_sign_in_at at time zone 'utc')::date >= start_day
        or exists (select 1 from acts_range a where a.user_id = m.id)
  ),
  countries as (
    select coalesce(m.country_code, 'Unknown') as code,
           count(*)::int as users_count,
           count(*) filter (where m.id in (select id from active))::int as active_users_count
      from members m
     group by 1
  ),
  days as (
    select gs::date as day from generate_series(start_day, today, interval '1 day') gs
  ),
  daily as (
    select dd.day, count(a.user_id)::int as activities_count, count(distinct a.user_id)::int as active_users_count
      from days dd left join acts_range a on a.day = dd.day
     group by dd.day
  ),
  types as (
    select a.type, count(*)::int as count, count(distinct a.user_id)::int as users_count
      from acts_range a group by a.type
  ),
  peak as (
    select day, activities_count from daily where activities_count > 0 order by activities_count desc, day desc limit 1
  )
  select jsonb_build_object(
    'days', d, 'from', start_day, 'to', today, 'generated_at', now(),
    'totals', jsonb_build_object(
      'members', (select count(*) from members),
      'active_in_range', (select count(*) from active),
      'countries', (select count(*) from countries where code <> 'Unknown'),
      'country_known', (select count(*) from members where country_code is not null),
      'activities', (select count(*) from acts_range),
      'avg_activities_per_day', round((select count(*) from acts_range)::numeric / d, 1)),
    'countries', coalesce((select jsonb_agg(jsonb_build_object('country_code', code, 'users_count', users_count, 'active_users_count', active_users_count)
                            order by (code = 'Unknown'), users_count desc, code) from countries), '[]'::jsonb),
    'age', jsonb_build_object(
      'buckets', (select jsonb_agg(jsonb_build_object('bucket', b.bucket, 'count', (select count(*) from ages2 x where
                     case when x.age is null then 'Not set'
                          when x.age <= 17 then '13–17' when x.age <= 24 then '18–24' when x.age <= 34 then '25–34'
                          when x.age <= 44 then '35–44' when x.age <= 54 then '45–54' else '55+' end = b.bucket)) order by b.ord)
                  from (values (1, '13–17'), (2, '18–24'), (3, '25–34'), (4, '35–44'), (5, '45–54'), (6, '55+'), (7, 'Not set')) b(ord, bucket)),
      'known', (select count(*) from ages2 where age is not null),
      'average', (select round(avg(age)::numeric, 1) from ages2 where age is not null)),
    'gender', (select jsonb_agg(jsonb_build_object('label', g.label, 'count', (select count(*) from ages2 x where
                  case when x.sex is null then 'Not set' when x.sex in ('male', 'm', 'man') then 'Male'
                       when x.sex in ('female', 'f', 'woman') then 'Female' else 'Other / Prefer not to say' end = g.label)) order by g.ord)
               from (values (1, 'Male'), (2, 'Female'), (3, 'Other / Prefer not to say'), (4, 'Not set')) g(ord, label)),
    'daily', (select jsonb_agg(jsonb_build_object('day', day, 'activities_count', activities_count, 'active_users_count', active_users_count) order by day) from daily),
    'types', coalesce((select jsonb_agg(jsonb_build_object('type', type, 'count', count, 'users_count', users_count) order by count desc, type) from types), '[]'::jsonb),
    'peak_day', (select day from peak),
    'peak_count', coalesce((select activities_count from peak), 0)
  ) into result;
  return result;
end $$;

revoke all on function public.audience_touch(text, text) from public, anon;
grant execute on function public.audience_touch(text, text) to authenticated;
revoke all on function public.admin_audience_insights(integer) from public, anon;
grant execute on function public.admin_audience_insights(integer) to authenticated;
