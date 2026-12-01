-- Game API storage is in Supabase Postgres.
alter table public.game_sessions add column if not exists guest_id text;

do $$ begin
  if not exists (
    select 1 from pg_constraint where conname = 'game_sessions_guest_unique'
      and conrelid = 'public.game_sessions'::regclass
  ) then
    alter table public.game_sessions add constraint game_sessions_guest_unique
      unique (guest_id, session_date, category, kind);
  end if;
end $$;

alter table public.game_grids alter column id drop default;
alter table public.game_grids alter column id type text using id::text;
