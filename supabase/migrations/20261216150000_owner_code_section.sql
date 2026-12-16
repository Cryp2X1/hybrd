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
