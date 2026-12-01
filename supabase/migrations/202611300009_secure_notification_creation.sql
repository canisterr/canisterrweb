create or replace function public.create_notification(
  p_user_id uuid,
  p_type text,
  p_data jsonb default '{}'::jsonb,
  p_id text default null
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  actor_profile public.users%rowtype;
  notification_id text := coalesce(nullif(p_id, ''), gen_random_uuid()::text);
  event_id uuid;
  authorized boolean := false;
begin
  if actor_id is null then
    raise exception 'Authentication required';
  end if;
  if p_user_id is null or p_type is null or jsonb_typeof(coalesce(p_data, '{}'::jsonb)) <> 'object' then
    raise exception 'Invalid notification';
  end if;

  select * into actor_profile from public.users where id = actor_id;

  if p_type = 'follow_request' then
    select exists(select 1 from public.follows f where (f.follower_id = actor_id and f.following_id = p_user_id) or (f.follower_id = p_user_id and f.following_id = actor_id)) into authorized;
  elsif p_type = 'collaboration_request' then
    select exists(
      select 1 from public.lists l
      join public.list_collaborators c on c.list_id = l.id and c.user_id = p_user_id
      where l.id::text = p_data->>'listId' and l.owner_id = actor_id
    ) into authorized;
  elsif p_type = 'share_received' then
    select exists(select 1 from public.shares s where s.id::text = p_data->>'shareId' and s.sender_id = actor_id and s.receiver_id = p_user_id) into authorized;
  elsif p_type = 'share_reply' then
    select exists(
      select 1 from public.share_replies r join public.shares s on s.id = r.share_id
      where r.id::text = p_data->>'commentId' and r.sender_id = actor_id
        and p_user_id in (s.sender_id, s.receiver_id) and p_user_id <> actor_id
    ) into authorized;
  elsif p_type = 'like' then
    select exists(
      select 1 from public.log_likes k join public.movie_logs l on l.id = k.log_id
      where k.log_id::text = p_data->>'logId' and k.user_id = actor_id and l.user_id = p_user_id
    ) into authorized;
  elsif p_type = 'log_created' then
    select exists(
      select 1 from public.movie_logs l join public.follows f on f.following_id = l.user_id and f.follower_id = p_user_id
      where l.id::text = p_data->>'logId' and l.user_id = actor_id and f.status = 'accepted'
    ) into authorized;
  elsif p_type in ('log_comment', 'log_comment_reply', 'log_comment_like') then
    begin event_id := nullif(p_data->>'commentId', '')::uuid; exception when others then event_id := null; end;
    if p_type = 'log_comment' then
      select exists(
        select 1 from public.log_comments c join public.movie_logs l on l.id = c.log_id
        where c.id = event_id and c.user_id = actor_id and l.user_id = p_user_id and c.log_id::text = p_data->>'logId'
      ) into authorized;
    elsif p_type = 'log_comment_reply' then
      select exists(
        select 1 from public.log_comments c
        where c.id = event_id and c.user_id = actor_id and c.log_id::text = p_data->>'logId'
          and (exists(select 1 from public.movie_logs l where l.id = c.log_id and l.user_id = p_user_id)
            or exists(select 1 from public.log_comments parent where parent.id = c.parent_id and parent.user_id = p_user_id))
      ) into authorized;
    else
      select exists(
        select 1 from public.log_comment_likes k join public.log_comments c on c.id = k.comment_id
        where k.comment_id = event_id and k.user_id = actor_id and c.user_id = p_user_id and c.log_id::text = p_data->>'logId'
      ) into authorized;
    end if;
  end if;

  if not authorized then
    raise exception 'Notification does not match an authorized event';
  end if;

  insert into public.notifications(id, user_id, from_user_id, type, data, read)
  values (
    notification_id,
    p_user_id,
    actor_id,
    p_type,
    coalesce(p_data, '{}'::jsonb) || jsonb_build_object('fromUser', jsonb_build_object(
      'id', actor_id,
      'username', coalesce(actor_profile.username, actor_id::text),
      'name', coalesce(actor_profile.name, actor_profile.username, 'User'),
      'avatar_url', actor_profile.avatar_url
    )),
    false
  )
  on conflict (id) do update set
    user_id = excluded.user_id,
    from_user_id = excluded.from_user_id,
    type = excluded.type,
    data = excluded.data,
    read = false;

  return notification_id;
end;
$$;

revoke all on function public.create_notification(uuid, text, jsonb, text) from public, anon;
grant execute on function public.create_notification(uuid, text, jsonb, text) to authenticated;
