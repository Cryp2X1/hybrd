-- Allow PostgREST upserts (ON CONFLICT DO UPDATE SET kind, message_id, user_id).
-- authenticated already had UPDATE (kind) only, which failed those upserts.
-- Tightens write policies so a user may add, change, or remove only their own
-- reaction on a message they can read in a conversation where they are active.
-- SELECT policy and anon grants are unchanged. anon still has no privileges.

grant update (message_id, user_id, kind) on public.message_reactions to authenticated;

drop policy if exists "message_reactions_insert_own" on public.message_reactions;
drop policy if exists "message_reactions_update_own" on public.message_reactions;
drop policy if exists "message_reactions_delete_own" on public.message_reactions;

create policy "message_reactions_insert_own" on public.message_reactions
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.dm_can_read_message(message_id)
    and coalesce((select public.dm_is_active(x.conversation_id) from public.messages x where x.id = message_id), false)
  );

create policy "message_reactions_update_own" on public.message_reactions
  for update to authenticated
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

create policy "message_reactions_delete_own" on public.message_reactions
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and public.dm_can_read_message(message_id)
    and coalesce((select public.dm_is_active(x.conversation_id) from public.messages x where x.id = message_id), false)
  );
