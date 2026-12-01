-- Treat the legacy "followers" visibility choice as visible to any signed-in
-- visitor. Only the explicit "private" setting should hide these surfaces.
-- This matches the profile UI, where following an account is not required to
-- view its public profile, stats, activity, and public lists.

create or replace view public.user_profiles
with (security_invoker = false)
as
select
  profile.id,
  profile.username,
  profile.name,
  profile.avatar_url,
  profile.avatar_scale,
  profile.bio,
  profile.mood_tags,
  profile.mood_tags_updated_at,
  profile.display_list_id,
  profile.created_at,
  profile.updated_at
from public.users profile
where coalesce(profile.settings #>> '{privacy,profileVisibility}', 'public') in ('public', 'followers')
   or profile.id = auth.uid();

grant select on public.user_profiles to anon, authenticated, service_role;

create or replace function public.can_view_user_surface(
  target_user_id uuid,
  visibility_setting text
) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when target_user_id is null then false
    when visibility_setting is null or visibility_setting not in ('profileVisibility', 'logVisibility') then false
    when target_user_id = (select auth.uid()) then true
    else coalesce((
      select settings #>> array['privacy', visibility_setting]
      from public.users where id = target_user_id
    ), 'public') in ('public', 'followers')
  end;
$$;

revoke all on function public.can_view_user_surface(uuid, text) from public, anon;
grant execute on function public.can_view_user_surface(uuid, text) to authenticated;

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
          )
        )
      )
  );
$$;

revoke all on function public.can_access_list(uuid) from public, anon;
grant execute on function public.can_access_list(uuid) to authenticated;
