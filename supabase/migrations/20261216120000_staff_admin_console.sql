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
