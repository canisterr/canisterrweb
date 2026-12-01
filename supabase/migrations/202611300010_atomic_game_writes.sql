-- Keep game cooldown and scheduling writes atomic under concurrent requests.

create or replace function public.record_game_movie_cooldowns(p_entries jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if jsonb_typeof(coalesce(p_entries, '{}'::jsonb)) <> 'object' then
    raise exception 'Game cooldown entries must be a JSON object';
  end if;

  insert into public.game_movie_cooldown(content_id, used_at)
  -- The compatibility boundary receives expiry timestamps; store the original use time.
  select entry.key::bigint,
         to_timestamp((entry.value #>> '{}')::numeric / 1000) - interval '90 days'
    from jsonb_each(p_entries) as entry
   where entry.key ~ '^[1-9][0-9]*$'
     and jsonb_typeof(entry.value) = 'number'
  on conflict (content_id) do update
    set used_at = greatest(public.game_movie_cooldown.used_at, excluded.used_at);

  delete from public.game_movie_cooldown
   where used_at < now() - interval '90 days';
end;
$$;

revoke all on function public.record_game_movie_cooldowns(jsonb) from public, anon, authenticated;
grant execute on function public.record_game_movie_cooldowns(jsonb) to service_role;

create or replace function public.schedule_game_puzzle(
  p_game_date date,
  p_category text,
  p_kind text,
  p_data jsonb,
  p_movie_ids bigint[]
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  other_movie_ids bigint[];
begin
  if p_kind not in ('reveal', 'connection') or p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'Invalid game puzzle';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_game_date::text, 0));

  select coalesce(array_agg(distinct candidate.movie_id), '{}'::bigint[])
    into other_movie_ids
    from public.game_daily daily
    cross join lateral (
      select (daily.data ->> 'answerTmdbId')::bigint as movie_id
       where daily.data ->> 'answerMediaType' = 'movie'
         and daily.data ->> 'answerTmdbId' ~ '^[1-9][0-9]*$'
      union all
      select (pair.value ->> 'tmdbId')::bigint as movie_id
        from jsonb_array_elements(coalesce(daily.data -> 'pair', '[]'::jsonb)) pair(value)
       where pair.value ->> 'mediaType' = 'movie'
         and pair.value ->> 'tmdbId' ~ '^[1-9][0-9]*$'
    ) candidate
   where daily.game_date = p_game_date
     and not (daily.category = p_category and daily.kind = p_kind);

  if coalesce(p_movie_ids, '{}'::bigint[]) && other_movie_ids then
    return false;
  end if;
  if exists (
    select 1 from public.game_movie_cooldown cooldown
     where cooldown.content_id = any(coalesce(p_movie_ids, '{}'::bigint[]))
       and cooldown.used_at >= now() - interval '90 days'
  ) then
    return false;
  end if;

  insert into public.game_daily(game_date, category, kind, data)
  values (p_game_date, p_category, p_kind, p_data)
  on conflict (game_date, category, kind) do update set data = excluded.data;

  insert into public.game_movie_cooldown(content_id, used_at)
  select distinct movie_id, now() from unnest(coalesce(p_movie_ids, '{}'::bigint[])) movie_id
  where movie_id > 0
  on conflict (content_id) do update
    set used_at = greatest(public.game_movie_cooldown.used_at, excluded.used_at);

  delete from public.game_movie_cooldown
   where used_at < now() - interval '90 days';

  return true;
end;
$$;

revoke all on function public.schedule_game_puzzle(date, text, text, jsonb, bigint[]) from public, anon, authenticated;
grant execute on function public.schedule_game_puzzle(date, text, text, jsonb, bigint[]) to service_role;

create or replace function public.record_game_streak(
  p_user_id uuid,
  p_kind text,
  p_game_date date
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  result_data jsonb;
begin
  if p_kind not in ('reveal', 'connection', 'grid') then
    raise exception 'Invalid game streak kind';
  end if;

  insert into public.game_streaks(user_id, kind, data, updated_at)
  values (p_user_id, p_kind, jsonb_build_object('current', 1, 'best', 1, 'lastPlayedDate', p_game_date::text), now())
  on conflict (user_id, kind) do update
    set data = case
      when public.game_streaks.data ->> 'lastPlayedDate' = p_game_date::text
        then public.game_streaks.data
      else jsonb_build_object(
        'current', case
          when public.game_streaks.data ->> 'lastPlayedDate' = (p_game_date - 1)::text
            then greatest(0, coalesce((public.game_streaks.data ->> 'current')::integer, 0)) + 1
          else 1
        end,
        'best', greatest(
          coalesce((public.game_streaks.data ->> 'best')::integer, 0),
          case
            when public.game_streaks.data ->> 'lastPlayedDate' = (p_game_date - 1)::text
              then greatest(0, coalesce((public.game_streaks.data ->> 'current')::integer, 0)) + 1
            else 1
          end
        ),
        'lastPlayedDate', p_game_date::text
      )
    end,
    updated_at = now()
  returning data into result_data;

  return result_data;
end;
$$;

revoke all on function public.record_game_streak(uuid, text, date) from public, anon, authenticated;
grant execute on function public.record_game_streak(uuid, text, date) to service_role;
