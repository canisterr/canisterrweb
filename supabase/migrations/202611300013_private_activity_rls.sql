-- Apply the existing profile visibility controls at the database boundary.
-- The app also filters these surfaces, but direct PostgREST requests must
-- enforce the same policy.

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
    when coalesce((
      select settings #>> array['privacy', visibility_setting]
      from public.users where id = target_user_id
    ), 'public') = 'public' then true
    when coalesce((
      select settings #>> array['privacy', visibility_setting]
      from public.users where id = target_user_id
    ), 'public') = 'followers' then exists (
      select 1 from public.follows
      where follower_id = (select auth.uid())
        and following_id = target_user_id
        and status = 'accepted'
    )
    else false
  end;
$$;
revoke all on function public.can_view_user_surface(uuid, text) from public, anon;
grant execute on function public.can_view_user_surface(uuid, text) to authenticated;

drop policy if exists "Authenticated users can view watch logs" on public.movie_logs;
create policy "Users view logs allowed by owner privacy settings" on public.movie_logs
for select to authenticated
using (public.can_view_user_surface(user_id, 'logVisibility'));

drop policy if exists "Authenticated users can view watched titles" on public.watched_movies;
create policy "Users view watched titles allowed by owner privacy settings" on public.watched_movies
for select to authenticated
using (public.can_view_user_surface(user_id, 'logVisibility'));

drop policy if exists "Authenticated users can view user tastes" on public.user_tastes;
create policy "Users view tastes allowed by owner privacy settings" on public.user_tastes
for select to authenticated
using (public.can_view_user_surface(user_id, 'logVisibility'));

drop policy if exists "Authenticated users can view follows" on public.follows;
create policy "Users view accepted follows or their own requests" on public.follows
for select to authenticated
using (
  follower_id = (select auth.uid())
  or following_id = (select auth.uid())
  or (
    status = 'accepted'
    and public.can_view_user_surface(following_id, 'profileVisibility')
  )
);

drop policy if exists "Authenticated users can view comments" on public.log_comments;
create policy "Users view comments on accessible logs" on public.log_comments
for select to authenticated
using (exists (
  select 1 from public.movie_logs log
  where log.id = log_id
    and public.can_view_user_surface(log.user_id, 'logVisibility')
));
drop policy if exists "Users create comments" on public.log_comments;
create policy "Users comment on accessible logs" on public.log_comments
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.movie_logs log
    where log.id = log_id
      and public.can_view_user_surface(log.user_id, 'logVisibility')
  )
);

drop policy if exists "Authenticated users can view log likes" on public.log_likes;
create policy "Users view likes on accessible logs" on public.log_likes
for select to authenticated
using (exists (
  select 1 from public.movie_logs log
  where log.id = log_id
    and public.can_view_user_surface(log.user_id, 'logVisibility')
));
drop policy if exists "Users manage their log likes" on public.log_likes;
drop policy if exists "Users manage likes on accessible logs" on public.log_likes;
create policy "Users add likes to accessible logs" on public.log_likes
for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.movie_logs log where log.id = log_id
    and public.can_view_user_surface(log.user_id, 'logVisibility'))
);
create policy "Users update likes on accessible logs" on public.log_likes
for update to authenticated using (
  user_id = (select auth.uid())
  and exists (select 1 from public.movie_logs log where log.id = log_id
    and public.can_view_user_surface(log.user_id, 'logVisibility'))
) with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.movie_logs log where log.id = log_id
    and public.can_view_user_surface(log.user_id, 'logVisibility'))
);
create policy "Users delete their log likes" on public.log_likes
for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Authenticated users can view log saves" on public.log_saves;
create policy "Users view saves on accessible logs" on public.log_saves
for select to authenticated
using (exists (
  select 1 from public.movie_logs log
  where log.id = log_id
    and public.can_view_user_surface(log.user_id, 'logVisibility')
));
drop policy if exists "Users manage their log saves" on public.log_saves;
drop policy if exists "Users manage saves on accessible logs" on public.log_saves;
create policy "Users add saves to accessible logs" on public.log_saves
for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.movie_logs log where log.id = log_id
    and public.can_view_user_surface(log.user_id, 'logVisibility'))
);
create policy "Users update saves on accessible logs" on public.log_saves
for update to authenticated using (
  user_id = (select auth.uid())
  and exists (select 1 from public.movie_logs log where log.id = log_id
    and public.can_view_user_surface(log.user_id, 'logVisibility'))
) with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.movie_logs log where log.id = log_id
    and public.can_view_user_surface(log.user_id, 'logVisibility'))
);
create policy "Users delete their log saves" on public.log_saves
for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Authenticated users can view comment likes" on public.log_comment_likes;
create policy "Users view likes on accessible comments" on public.log_comment_likes
for select to authenticated
using (exists (
  select 1 from public.log_comments comment_row
  join public.movie_logs log on log.id = comment_row.log_id
  where comment_row.id = comment_id
    and public.can_view_user_surface(log.user_id, 'logVisibility')
));
drop policy if exists "Users manage their comment likes" on public.log_comment_likes;
drop policy if exists "Users manage likes on accessible comments" on public.log_comment_likes;
create policy "Users add likes to accessible comments" on public.log_comment_likes
for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.log_comments comment_row
    join public.movie_logs log on log.id = comment_row.log_id
    where comment_row.id = comment_id
      and public.can_view_user_surface(log.user_id, 'logVisibility'))
);
create policy "Users update likes on accessible comments" on public.log_comment_likes
for update to authenticated using (
  user_id = (select auth.uid())
  and exists (select 1 from public.log_comments comment_row
    join public.movie_logs log on log.id = comment_row.log_id
    where comment_row.id = comment_id
      and public.can_view_user_surface(log.user_id, 'logVisibility'))
) with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.log_comments comment_row
    join public.movie_logs log on log.id = comment_row.log_id
    where comment_row.id = comment_id
      and public.can_view_user_surface(log.user_id, 'logVisibility'))
);
create policy "Users delete their comment likes" on public.log_comment_likes
for delete to authenticated using (user_id = (select auth.uid()));
