-- Guarantee an in-app notification whenever a new accepted follow is created.
-- The client still sends a push notification when push is enabled; this trigger
-- keeps the inbox reliable even if the browser closes before the client RPC.

create or replace function public.notify_on_accepted_follow()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_profile public.users%rowtype;
begin
  if new.status <> 'accepted' or new.follower_id = new.following_id then
    return new;
  end if;

  if not public.should_deliver_notification(new.following_id, 'follow_request', new.follower_id) then
    return new;
  end if;

  select * into actor_profile from public.users where id = new.follower_id;
  if not found then
    return new;
  end if;

  insert into public.notifications(id, user_id, from_user_id, type, data, read)
  values (
    new.id::text,
    new.following_id,
    new.follower_id,
    'follow_request',
    jsonb_build_object(
      'followRequestState', 'accepted',
      'fromUser', jsonb_build_object(
        'id', new.follower_id,
        'username', coalesce(actor_profile.username, new.follower_id::text),
        'name', coalesce(actor_profile.name, actor_profile.username, 'User'),
        'avatar_url', actor_profile.avatar_url
      )
    ),
    false
  )
  on conflict (id) do update set
    user_id = excluded.user_id,
    from_user_id = excluded.from_user_id,
    type = excluded.type,
    data = excluded.data,
    read = false;

  return new;
end;
$$;

revoke all on function public.notify_on_accepted_follow() from public, anon, authenticated;

drop trigger if exists notify_on_accepted_follow on public.follows;
create trigger notify_on_accepted_follow
after insert on public.follows
for each row execute function public.notify_on_accepted_follow();
