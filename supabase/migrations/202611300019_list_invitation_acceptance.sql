-- List invites remain pending until the invited person accepts them.
alter table public.list_collaborators
  add column if not exists status text not null default 'accepted';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'list_collaborators_status_check'
      and conrelid = 'public.list_collaborators'::regclass
  ) then
    alter table public.list_collaborators
      add constraint list_collaborators_status_check
      check (status in ('pending', 'accepted'));
  end if;
end;
$$;

create or replace function public.can_access_list(target_list_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.lists list_row
    where list_row.id = target_list_id
      and (
        list_row.owner_id = (select auth.uid())
        or exists (
          select 1 from public.list_collaborators collaborator
          where collaborator.list_id = list_row.id
            and collaborator.user_id = (select auth.uid())
            and collaborator.status = 'accepted'
        )
        or (
          list_row.privacy = 'public'
          and exists (
            select 1 from public.users profile_row
            where profile_row.id = list_row.owner_id
              and coalesce((profile_row.settings #>> '{social,shareListsPublicly}')::boolean, true)
              and coalesce(profile_row.settings #>> '{privacy,listVisibility}', 'public') in ('public', 'followers')
              and (
                coalesce(profile_row.settings #>> '{privacy,listVisibility}', 'public') = 'public'
                or exists (
                  select 1 from public.follows follow
                  where follow.follower_id = (select auth.uid())
                    and follow.following_id = list_row.owner_id
                    and follow.status = 'accepted'
                )
              )
          )
        )
      )
  );
$$;

create or replace function public.can_edit_list(target_list_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.lists list_row
    where list_row.id = target_list_id
      and (
        list_row.owner_id = (select auth.uid())
        or exists (
          select 1 from public.list_collaborators collaborator
          where collaborator.list_id = list_row.id
            and collaborator.user_id = (select auth.uid())
            and collaborator.status = 'accepted'
        )
      )
  );
$$;

revoke all on function public.can_access_list(uuid) from public, anon;
grant execute on function public.can_access_list(uuid) to authenticated;
revoke all on function public.can_edit_list(uuid) from public, anon;
grant execute on function public.can_edit_list(uuid) to authenticated;

create or replace function public.respond_to_list_invitation(p_list_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invitation_status text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select status into invitation_status
  from public.list_collaborators
  where list_id = p_list_id
    and user_id = auth.uid()
    and role = 'collaborator'
  for update;

  if not found then
    raise exception 'List invitation not found';
  end if;

  if invitation_status = 'accepted' and p_accept then
    return;
  end if;
  if invitation_status <> 'pending' then
    raise exception 'List invitation is no longer pending';
  end if;

  if p_accept then
    update public.list_collaborators
    set status = 'accepted', joined_at = now()
    where list_id = p_list_id and user_id = auth.uid();
  else
    delete from public.list_collaborators
    where list_id = p_list_id and user_id = auth.uid();
  end if;
end;
$$;

create or replace function public.leave_shared_list(p_list_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  delete from public.list_collaborators
  where list_id = p_list_id
    and user_id = auth.uid()
    and role = 'collaborator'
    and status = 'accepted';

  if not found then
    raise exception 'You are not an accepted collaborator on this list';
  end if;
end;
$$;

revoke all on function public.respond_to_list_invitation(uuid, boolean) from public, anon;
grant execute on function public.respond_to_list_invitation(uuid, boolean) to authenticated;
revoke all on function public.leave_shared_list(uuid) from public, anon;
grant execute on function public.leave_shared_list(uuid) to authenticated;
