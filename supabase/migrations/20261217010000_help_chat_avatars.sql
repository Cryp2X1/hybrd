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
