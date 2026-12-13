-- Private computed results. Activity revisions invalidate them without TTL races.
create table if not exists public.user_activity_versions (
  user_id uuid primary key references public.users(id) on delete cascade,
  revision bigint not null default 0
);
create table if not exists public.user_computation_cache (
  user_id uuid not null references public.users(id) on delete cascade,
  cache_key text not null,
  revision bigint not null,
  expires_at timestamptz not null,
  payload jsonb not null,
  primary key (user_id, cache_key)
);
alter table public.user_activity_versions enable row level security;
alter table public.user_computation_cache enable row level security;
revoke all on public.user_activity_versions, public.user_computation_cache from public, anon, authenticated;
grant all on public.user_activity_versions, public.user_computation_cache to service_role;

create or replace function public.invalidate_user_computations()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  old_row jsonb := case when TG_OP <> 'INSERT' then to_jsonb(OLD) else '{}'::jsonb end;
  new_row jsonb := case when TG_OP <> 'DELETE' then to_jsonb(NEW) else '{}'::jsonb end;
  target uuid;
begin
  for target in
    select distinct value::uuid from unnest(array[
      coalesce(old_row->>'user_id',old_row->>'follower_id',old_row->>'id'),
      coalesce(new_row->>'user_id',new_row->>'follower_id',new_row->>'id')
    ]) value where value is not null
  loop
    -- A deleted parent is already being cascaded out.
    if exists(select 1 from public.users where id = target) then
      insert into public.user_activity_versions(user_id,revision) values(target,1)
      on conflict(user_id) do update set revision = user_activity_versions.revision + 1;
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function public.invalidate_user_computations() from public, anon, authenticated;

create trigger computation_logs_changed after insert or update or delete on public.movie_logs
for each row execute function public.invalidate_user_computations();
create trigger computation_tastes_changed after insert or update or delete on public.user_tastes
for each row execute function public.invalidate_user_computations();
create trigger computation_metadata_changed after insert or update or delete on public.watched_movies_meta
for each row execute function public.invalidate_user_computations();
create trigger computation_follows_changed after insert or update or delete on public.follows
for each row execute function public.invalidate_user_computations();
create trigger computation_profile_changed after update of settings, created_at, bio on public.users
for each row execute function public.invalidate_user_computations();

create trigger computation_pins_changed after update of pins on public.honours
for each row when (OLD.pins is distinct from NEW.pins)
execute function public.invalidate_user_computations();

-- Own-profile stats only. Never expose cached payloads through a public policy.
create or replace function public.read_own_profile_stats()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
select jsonb_build_object(
 'revision', coalesce((select revision from public.user_activity_versions where user_id=auth.uid()),0),
 'payload', (select c.payload from public.user_computation_cache c
   where c.user_id=auth.uid() and c.cache_key='profile-stats-v1'
   and c.revision=coalesce((select revision from public.user_activity_versions where user_id=auth.uid()),0)
   and c.expires_at>now())
) where auth.uid() is not null;
$$;
create or replace function public.save_own_profile_stats(p_revision bigint, p_payload jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
 if auth.uid() is null or jsonb_typeof(p_payload)<>'object' or pg_column_size(p_payload)>1000000 then return; end if;
 insert into public.user_activity_versions(user_id,revision) values(auth.uid(),0) on conflict do nothing;
 perform 1 from public.user_activity_versions where user_id=auth.uid() and revision=p_revision for update;
 if not found then return; end if;
 insert into public.user_computation_cache(user_id,cache_key,revision,expires_at,payload)
 values(auth.uid(),'profile-stats-v1',p_revision,date_trunc('day',now())+interval '1 day',p_payload)
 on conflict(user_id,cache_key) do update set revision=excluded.revision,expires_at=excluded.expires_at,payload=excluded.payload;
end;
$$;
revoke all on function public.read_own_profile_stats(), public.save_own_profile_stats(bigint,jsonb) from public, anon;
grant execute on function public.read_own_profile_stats(), public.save_own_profile_stats(bigint,jsonb) to authenticated;

-- Match the actual watched feed and reminder predicates.
create index if not exists movie_logs_content_watched_idx
 on public.movie_logs(content_type,content_id,watched_date desc,created_at desc)
 where watch_later=false and watched_date is not null;
create index if not exists movie_logs_release_due_idx
 on public.movie_logs(release_date_snapshot)
 where content_type='movie' and watch_later=true and release_notify=true and release_reminded_at is null;
create index if not exists follows_accepted_feed_idx
 on public.follows(follower_id,following_id) where status='accepted';
create index if not exists lists_public_updated_idx
 on public.lists(updated_at desc) where privacy='public';
