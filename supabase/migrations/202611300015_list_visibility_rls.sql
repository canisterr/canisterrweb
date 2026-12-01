-- Enforce account-level list visibility for every PostgREST query, including
-- direct list, item, and collaborator reads that bypass the list API route.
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

revoke all on function public.can_access_list(uuid) from public, anon;
grant execute on function public.can_access_list(uuid) to authenticated;
