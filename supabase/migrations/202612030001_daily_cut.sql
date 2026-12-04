create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create table if not exists public.daily_cut_editions (
  id uuid primary key default gen_random_uuid(),
  edition_date date not null unique,
  edition_number integer unique,
  headline text not null,
  introduction text not null default '',
  content jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check (status in ('draft', 'published', 'partial', 'failed')),
  model text,
  generated_at timestamptz,
  published_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists daily_cut_editions_published_date_idx
  on public.daily_cut_editions(edition_date desc) where status in ('published', 'partial');

create table if not exists public.daily_cut_events (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('on_this_day', 'inside_the_movie', 'born_today', 'release_anniversary', 'did_you_know', 'hidden_gem')),
  title text not null,
  description text not null default '',
  event_year integer,
  event_month smallint check (event_month between 1 and 12),
  event_day smallint check (event_day between 1 and 31),
  original_language text,
  tmdb_movie_id bigint,
  tmdb_person_id bigint,
  source_urls text[] not null default '{}',
  evidence jsonb not null default '{}'::jsonb,
  verification_status text not null default 'pending' check (verification_status in ('verified', 'pending', 'rejected')),
  contains_spoilers boolean not null default false,
  fingerprint text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists daily_cut_events_month_day_idx on public.daily_cut_events(event_month, event_day);
create index if not exists daily_cut_events_category_idx on public.daily_cut_events(category);
create index if not exists daily_cut_events_verification_idx on public.daily_cut_events(verification_status, updated_at desc);

create table if not exists public.daily_cut_generation_logs (
  id uuid primary key default gen_random_uuid(),
  edition_date date not null,
  attempt_number integer not null default 0,
  status text not null check (status in ('started', 'succeeded', 'failed', 'skipped')),
  model text,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  total_tokens integer not null default 0,
  duration_ms integer,
  error_code text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists daily_cut_generation_logs_date_idx
  on public.daily_cut_generation_logs(edition_date desc, created_at desc);

create table if not exists public.daily_cut_usage (
  singleton boolean primary key default true check (singleton),
  daily_period date not null default (now() at time zone 'Asia/Kolkata')::date,
  daily_ai_attempts integer not null default 0 check (daily_ai_attempts >= 0),
  monthly_period date not null default date_trunc('month', now() at time zone 'Asia/Kolkata')::date,
  monthly_ai_attempts integer not null default 0 check (monthly_ai_attempts >= 0),
  monthly_tokens bigint not null default 0 check (monthly_tokens >= 0),
  active_generation_lease uuid,
  active_lease_until timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.daily_cut_usage(singleton) values (true) on conflict (singleton) do nothing;

create table if not exists public.daily_cut_hidden_gems (
  id uuid primary key default gen_random_uuid(),
  tmdb_movie_id bigint not null,
  recommendation_date date not null unique,
  original_language text,
  editorial_reason text not null,
  source_record_id uuid references public.daily_cut_events(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists daily_cut_hidden_gems_recent_idx
  on public.daily_cut_hidden_gems(recommendation_date desc, tmdb_movie_id);

alter table public.daily_cut_editions enable row level security;
alter table public.daily_cut_events enable row level security;
alter table public.daily_cut_generation_logs enable row level security;
alter table public.daily_cut_usage enable row level security;
alter table public.daily_cut_hidden_gems enable row level security;

revoke all on public.daily_cut_editions, public.daily_cut_events, public.daily_cut_generation_logs,
  public.daily_cut_usage, public.daily_cut_hidden_gems from anon, authenticated;
grant select on public.daily_cut_editions to anon, authenticated;
grant all on public.daily_cut_editions, public.daily_cut_events, public.daily_cut_generation_logs,
  public.daily_cut_usage, public.daily_cut_hidden_gems to service_role;

drop policy if exists "Public can read published Daily Cut editions" on public.daily_cut_editions;
create policy "Public can read published Daily Cut editions" on public.daily_cut_editions
  for select to anon, authenticated using (status in ('published', 'partial'));

create or replace function public.daily_cut_acquire_lease(p_token uuid, p_lease_seconds integer default 180)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare acquired boolean := false;
begin
  update public.daily_cut_usage
  set active_generation_lease = p_token,
      active_lease_until = now() + make_interval(secs => greatest(30, least(p_lease_seconds, 600))),
      updated_at = now()
  where singleton = true
    and (active_generation_lease is null or active_lease_until is null or active_lease_until <= now())
  returning true into acquired;
  return coalesce(acquired, false);
end;
$$;

create or replace function public.daily_cut_reserve_ai_attempt(
  p_edition_date date, p_token uuid, p_max_daily integer default 3, p_max_monthly integer default 93
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  current_daily integer;
  current_monthly integer;
  current_month date := date_trunc('month', p_edition_date)::date;
begin
  update public.daily_cut_usage
  set daily_period = p_edition_date,
      daily_ai_attempts = case when daily_period <> p_edition_date then 0 else daily_ai_attempts end,
      monthly_period = current_month,
      monthly_ai_attempts = case when monthly_period <> current_month then 0 else monthly_ai_attempts end,
      monthly_tokens = case when monthly_period <> current_month then 0 else monthly_tokens end,
      updated_at = now()
  where singleton = true
    and active_generation_lease = p_token
    and active_lease_until > now();

  if not found then return jsonb_build_object('allowed', false, 'reason', 'lease_lost'); end if;

  select daily_ai_attempts, monthly_ai_attempts into current_daily, current_monthly
  from public.daily_cut_usage where singleton = true for update;

  if current_daily >= greatest(0, least(p_max_daily, 3)) then
    return jsonb_build_object('allowed', false, 'reason', 'daily_limit');
  end if;
  if current_monthly >= greatest(0, least(p_max_monthly, 93)) then
    return jsonb_build_object('allowed', false, 'reason', 'monthly_limit');
  end if;

  update public.daily_cut_usage
  set daily_ai_attempts = daily_ai_attempts + 1,
      monthly_ai_attempts = monthly_ai_attempts + 1,
      updated_at = now()
  where singleton = true;
  return jsonb_build_object('allowed', true, 'daily', current_daily + 1, 'monthly', current_monthly + 1);
end;
$$;

create or replace function public.daily_cut_record_tokens(p_token uuid, p_tokens integer)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare recorded boolean := false;
begin
  update public.daily_cut_usage
  set monthly_tokens = monthly_tokens + greatest(0, least(p_tokens, 1000000)), updated_at = now()
  where singleton = true and active_generation_lease = p_token
  returning true into recorded;
  return coalesce(recorded, false);
end;
$$;

create or replace function public.daily_cut_release_lease(p_token uuid)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.daily_cut_usage set active_generation_lease = null, active_lease_until = null, updated_at = now()
  where singleton = true and active_generation_lease = p_token;
$$;

create or replace function public.daily_cut_publish_edition(
  p_edition jsonb, p_lease_token uuid, p_hidden_gem jsonb default null
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare result_id uuid;
begin
  if not exists (
    select 1 from public.daily_cut_usage
    where singleton = true and active_generation_lease = p_lease_token and active_lease_until > now()
    for update
  ) then raise exception 'daily_cut_lease_lost'; end if;

  insert into public.daily_cut_editions(
    edition_date, edition_number, headline, introduction, content, status, model, generated_at, published_at, updated_at
  ) values (
    (p_edition->>'edition_date')::date,
    nullif(p_edition->>'edition_number', '')::integer,
    p_edition->>'headline', coalesce(p_edition->>'introduction', ''), coalesce(p_edition->'content', '{}'::jsonb),
    p_edition->>'status', nullif(p_edition->>'model', ''), nullif(p_edition->>'generated_at', '')::timestamptz,
    nullif(p_edition->>'published_at', '')::timestamptz, now()
  )
  on conflict (edition_date) do update set
    edition_number = excluded.edition_number,
    headline = excluded.headline,
    introduction = excluded.introduction,
    content = excluded.content,
    status = excluded.status,
    model = excluded.model,
    generated_at = excluded.generated_at,
    published_at = excluded.published_at,
    updated_at = now()
  returning id into result_id;

  if p_hidden_gem is not null then
    insert into public.daily_cut_hidden_gems(tmdb_movie_id, recommendation_date, original_language, editorial_reason, source_record_id)
    values (
      (p_hidden_gem->>'tmdb_movie_id')::bigint,
      (p_hidden_gem->>'recommendation_date')::date,
      p_hidden_gem->>'original_language',
      p_hidden_gem->>'editorial_reason',
      nullif(p_hidden_gem->>'source_record_id', '')::uuid
    ) on conflict (recommendation_date) do nothing;
  end if;

  return result_id;
end;
$$;

revoke all on function public.daily_cut_acquire_lease(uuid, integer) from public, anon, authenticated;
revoke all on function public.daily_cut_reserve_ai_attempt(date, uuid, integer, integer) from public, anon, authenticated;
revoke all on function public.daily_cut_record_tokens(uuid, integer) from public, anon, authenticated;
revoke all on function public.daily_cut_release_lease(uuid) from public, anon, authenticated;
revoke all on function public.daily_cut_publish_edition(jsonb, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.daily_cut_acquire_lease(uuid, integer) to service_role;
grant execute on function public.daily_cut_reserve_ai_attempt(date, uuid, integer, integer) to service_role;
grant execute on function public.daily_cut_record_tokens(uuid, integer) to service_role;
grant execute on function public.daily_cut_release_lease(uuid) to service_role;
grant execute on function public.daily_cut_publish_edition(jsonb, uuid, jsonb) to service_role;

-- Calls are inert until all three named secrets are placed in Vault. AI generation
-- remains independently disabled by DAILY_CUT_AI_ENABLED=false in the Edge Function.
select cron.unschedule(jobid) from cron.job where jobname = 'generate-daily-cut';
select cron.schedule(
  'generate-daily-cut',
  '25 0 * * *',
  $$
    select net.http_post(
      url := secrets.project_url || '/functions/v1/generate-daily-cut',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', secrets.edge_apikey,
        'Authorization', 'Bearer ' || secrets.cron_secret
      ),
      body := '{}'::jsonb
    )
    from (
      select
        max(decrypted_secret) filter (where name = 'daily_cut_project_url') as project_url,
        max(decrypted_secret) filter (where name = 'daily_cut_edge_apikey') as edge_apikey,
        max(decrypted_secret) filter (where name = 'daily_cut_cron_secret') as cron_secret
      from vault.decrypted_secrets
      where name in ('daily_cut_project_url', 'daily_cut_edge_apikey', 'daily_cut_cron_secret')
    ) as secrets
    where secrets.project_url is not null and secrets.edge_apikey is not null and secrets.cron_secret is not null;
  $$
);
