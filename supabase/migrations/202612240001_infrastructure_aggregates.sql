-- Additive, service-role-only read aggregates. Apply only after review; no data/auth/RLS changes.
-- Ordinary CREATE INDEX may wait for a write lock. Schedule for a quiet window;
-- for large tables, create these indexes CONCURRENTLY outside a transaction instead.
create index if not exists users_created_at_idx on public.users(created_at);
create index if not exists movie_logs_watched_user_idx on public.movie_logs(user_id, content_type, watched_date)
  where watch_later = false and watched_date is not null;
create index if not exists game_movie_cooldown_used_at_idx on public.game_movie_cooldown(used_at);

create or replace function public.admin_analytics_snapshot(p_since timestamptz)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with watched as (
    select user_id, content_type, watched_date from public.movie_logs
    where watch_later = false and watched_date is not null
  ), audience as (
    select user_id, bool_or(content_type = 'movie') as movie, bool_or(content_type = 'tv') as tv
    from watched group by user_id
  ), totals as (
    select count(*) as logs, count(*) filter (where content_type = 'movie') as movies,
      count(*) filter (where content_type = 'tv') as tv,
      count(distinct user_id) filter (where watched_date::timestamp at time zone 'UTC' >= p_since) as active
    from watched
  )
  select jsonb_build_object(
    'totals', jsonb_build_object('users', count(*), 'newUsers30d', count(*) filter (where u.created_at >= p_since),
      'activeUsers30d', (select active from totals), 'logs', (select logs from totals),
      'movieLogs', (select movies from totals), 'tvLogs', (select tv from totals)),
    'audience', jsonb_build_object('movieOnly', count(*) filter (where a.movie and not a.tv),
      'tvOnly', count(*) filter (where a.tv and not a.movie), 'both', count(*) filter (where a.movie and a.tv),
      'noLogs', count(*) filter (where a.user_id is null)),
    'generatedAt', now()
  ) from public.users u left join audience a on a.user_id = u.id;
$$;

create or replace function public.honour_population_snapshot(p_minimum_days integer[], p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if coalesce(array_length(p_minimum_days, 1), 0) > 16
    or exists (select 1 from unnest(p_minimum_days) d where d < 0 or d > 36500) then
    raise exception 'Invalid membership thresholds';
  end if;
  return jsonb_build_object(
    'eligible', coalesce((select jsonb_object_agg(days::text, eligible) from (
      select days, (select count(*) from public.users where created_at <= p_now - days * interval '1 day') as eligible
      from (select distinct unnest(p_minimum_days) as days) thresholds
    ) counts), '{}'::jsonb),
    'unlocked', coalesce((select jsonb_object_agg(honour_id, total) from (
      select honour_id, count(*) as total from public.honour_unlocks group by honour_id
    ) counts), '{}'::jsonb)
  );
end;
$$;

revoke all on function public.admin_analytics_snapshot(timestamptz) from public, anon, authenticated;
revoke all on function public.honour_population_snapshot(integer[], timestamptz) from public, anon, authenticated;
grant execute on function public.admin_analytics_snapshot(timestamptz) to service_role;
grant execute on function public.honour_population_snapshot(integer[], timestamptz) to service_role;
