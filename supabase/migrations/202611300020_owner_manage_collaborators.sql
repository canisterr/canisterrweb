-- Let list owners remove an active collaborator or cancel an outstanding invite.
-- Also clear the matching invite notification so recipients cannot accept a
-- cancelled invitation from a stale notification.
create or replace function public.remove_list_collaborator(
  p_list_id uuid,
  p_collaborator_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  collaborator_user_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not exists (
    select 1 from public.lists
    where id = p_list_id and owner_id = auth.uid()
  ) then
    raise exception 'Only the list owner can manage collaborators';
  end if;

  select user_id into collaborator_user_id
  from public.list_collaborators
  where id = p_collaborator_id
    and list_id = p_list_id
    and role = 'collaborator';

  if collaborator_user_id is null then
    raise exception 'Collaborator not found';
  end if;

  delete from public.notifications
  where user_id = collaborator_user_id
    and type = 'collaboration_request'
    and data->>'listId' = p_list_id::text;

  delete from public.list_collaborators
  where id = p_collaborator_id and list_id = p_list_id;
end;
$$;

revoke all on function public.remove_list_collaborator(uuid, uuid) from public, anon;
grant execute on function public.remove_list_collaborator(uuid, uuid) to authenticated;
