-- Keep private account fields (email, legal acceptance, full preferences) visible
-- only to the profile owner while exposing a filtered public profile projection.

drop policy if exists "Authenticated users can view profiles" on public.users;
drop policy if exists "Users can view own private profile" on public.users;
create policy "Users can view own private profile" on public.users
for select to authenticated
using (id = (select auth.uid()));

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
where coalesce(profile.settings #>> '{privacy,profileVisibility}', 'public') = 'public'
   or profile.id = auth.uid()
   or (
     coalesce(profile.settings #>> '{privacy,profileVisibility}', 'public') = 'followers'
     and exists (
       select 1 from public.follows follow
       where follow.follower_id = auth.uid()
         and follow.following_id = profile.id
         and follow.status = 'accepted'
     )
   );

grant select on public.user_profiles to anon, authenticated, service_role;

create or replace view public.user_profile_settings
with (security_invoker = false)
as
select
  profile.id,
  jsonb_build_object(
    'privacy', jsonb_build_object(
      'profileVisibility', coalesce(profile.settings #>> '{privacy,profileVisibility}', 'public'),
      'followRequests', coalesce(profile.settings #>> '{privacy,followRequests}', 'everyone'),
      'listVisibility', coalesce(profile.settings #>> '{privacy,listVisibility}', 'public'),
      'logVisibility', coalesce(profile.settings #>> '{privacy,logVisibility}', 'public'),
      'activityVisibility', coalesce(profile.settings #>> '{privacy,activityVisibility}', 'public')
    ),
    'social', jsonb_build_object(
      'shareListsPublicly', coalesce((profile.settings #>> '{social,shareListsPublicly}')::boolean, true),
      'showSharedMovies', coalesce((profile.settings #>> '{social,showSharedMovies}')::boolean, true),
      'allowCollaborations', coalesce((profile.settings #>> '{social,allowCollaborations}')::boolean, true)
    )
  ) as settings
from public.users profile;

grant select on public.user_profile_settings to authenticated, service_role;

create or replace function public.should_deliver_notification(
  p_user_id uuid,
  p_type text,
  p_source_user_id uuid default null
) returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  preferences jsonb;
  preference_key text;
begin
  select settings into preferences from public.users where id = p_user_id;
  preferences := coalesce(preferences, '{}'::jsonb);

  preference_key := case p_type
    when 'follow_request' then 'followRequests'
    when 'collaboration_request' then 'collaborationInvites'
    when 'like' then 'likeNotifications'
    when 'log_comment' then 'commentNotifications'
    when 'log_comment_reply' then 'commentNotifications'
    when 'log_comment_like' then 'likeNotifications'
    when 'share_received' then 'shareNotifications'
    when 'share_reply' then 'shareNotifications'
    when 'log_created' then 'logNotifications'
    when 'honour_unlocked' then 'logNotifications'
    when 'push_subscription' then 'pushNotifications'
    when 'release_reminder' then 'pushNotifications'
    when 'matcher_update' then 'matcherUpdates'
    else 'commentNotifications'
  end;

  if coalesce((preferences #>> array['notifications', preference_key])::boolean,
      preference_key not in ('logNotifications', 'pushNotifications')) then
    return true;
  end if;

  if p_source_user_id is null then return false; end if;
  if p_type in ('share_received', 'share_reply') then
    return coalesce(preferences #> '{notifications,shareNotificationUserIds}', '[]'::jsonb) ? p_source_user_id::text;
  end if;
  if p_type = 'log_created' then
    return coalesce(preferences #> '{notifications,logNotificationUserIds}', '[]'::jsonb) ? p_source_user_id::text;
  end if;
  return false;
end;
$$;

revoke all on function public.should_deliver_notification(uuid, text, uuid) from public, anon;
grant execute on function public.should_deliver_notification(uuid, text, uuid) to authenticated;

-- The browser may edit profile presentation and preferences, but auth email and
-- legal acceptance are managed by Auth and the server-side completion endpoint.
revoke insert, update on public.users from authenticated;
grant insert (id, name, avatar_url) on public.users to authenticated;
grant update (
  username,
  name,
  avatar_url,
  avatar_scale,
  bio,
  mood_tags,
  mood_tags_updated_at,
  settings,
  display_list_id,
  updated_at
) on public.users to authenticated;
