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
