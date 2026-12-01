-- Canisterr's clean Supabase schema; Supabase Auth UUIDs own user data.

create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  username text unique,
  name text not null default '',
  avatar_url text,
  avatar_scale numeric not null default 1,
  bio text,
  display_list_id uuid,
  mood_tags text[] not null default '{}',
  mood_tags_updated_at timestamptz,
  settings jsonb not null default '{}'::jsonb,
  legal_acceptance jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint users_username_format check (username is null or username ~ '^[a-z0-9_]{3,30}$')
);
create unique index if not exists users_username_lower_unique on public.users (lower(username)) where username is not null;

create or replace function public.is_username_available(input_username text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select not exists (select 1 from public.users where lower(username) = lower(trim(input_username)));
$$;
revoke all on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;

create table if not exists public.movies (
  id bigint primary key,
  title text not null,
  title_lower text generated always as (lower(title)) stored,
  poster_url text,
  backdrop_url text,
  genres text[] not null default '{}',
  platforms text[] not null default '{}',
  director text,
  actors text[] not null default '{}',
  cast_names text[] not null default '{}',
  language text,
  country text,
  countries text[] not null default '{}',
  keywords text[] not null default '{}',
  studios text[] not null default '{}',
  release_date date,
  overview text,
  runtime integer,
  rating numeric,
  metadata jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists movies_title_lower_idx on public.movies(title_lower);

create table if not exists public.tv_shows (
  id bigint primary key,
  title text not null,
  title_lower text generated always as (lower(title)) stored,
  poster_url text,
  genres text[] not null default '{}',
  director text,
  actors text[] not null default '{}',
  cast_names text[] not null default '{}',
  language text,
  country text,
  keywords text[] not null default '{}',
  studios text[] not null default '{}',
  status text,
  release_date date,
  overview text,
  runtime integer,
  rating numeric,
  source text,
  tmdb_id bigint,
  tvmaze_id bigint,
  metadata jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists tv_shows_title_lower_idx on public.tv_shows(title_lower);

create table if not exists public.movie_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  content_id bigint not null,
  content_type text not null check (content_type in ('movie','tv')),
  watched_date date not null,
  reaction numeric check (reaction is null or reaction in (0,1,1.5,2)),
  notes text not null default '',
  contains_spoiler boolean not null default false,
  mood text,
  watch_later boolean not null default false,
  release_date_snapshot date,
  countdown_date date,
  title_snapshot text,
  poster_url_snapshot text,
  release_notify boolean,
  release_reminded_at timestamptz,
  season integer,
  episode integer,
  episode_title text,
  context_log jsonb not null default '{}'::jsonb,
  imported_from_csv boolean not null default false,
  content_summary jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists movie_logs_user_watched_idx on public.movie_logs(user_id, watched_date desc, created_at desc);
create index if not exists movie_logs_content_idx on public.movie_logs(content_type, content_id);
create index if not exists movie_logs_watch_later_idx on public.movie_logs(user_id, watch_later) where watch_later;

create table if not exists public.watched_movies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  content_id bigint not null,
  content_type text not null check (content_type in ('movie','tv')),
  logged boolean not null default false,
  list_marked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, content_type, content_id)
);

create table if not exists public.watched_movies_meta (
  user_id uuid primary key references public.users(id) on delete cascade,
  story_details jsonb not null default '{}'::jsonb,
  seeded_from_logs_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.user_tastes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  content_id bigint not null,
  content_type text not null check (content_type in ('movie','tv')),
  reaction numeric check (reaction is null or reaction in (0,1,1.5,2)),
  notes text,
  added_at timestamptz not null default now(),
  unique(user_id, content_type, content_id)
);

create table if not exists public.taste_signatures (
  user_id uuid primary key references public.users(id) on delete cascade,
  signature jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.follows (
  id uuid primary key default gen_random_uuid(),
  follower_id uuid not null references public.users(id) on delete cascade,
  following_id uuid not null references public.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz not null default now(),
  unique(follower_id, following_id),
  check (follower_id <> following_id)
);
create index if not exists follows_following_status_idx on public.follows(following_id, status);

create table if not exists public.shares (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.users(id) on delete cascade,
  receiver_id uuid not null references public.users(id) on delete cascade,
  content_id bigint not null,
  content_type text not null check (content_type in ('movie','tv')),
  note text,
  watched boolean not null default false,
  watched_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists shares_receiver_created_idx on public.shares(receiver_id, created_at desc);
create index if not exists shares_sender_created_idx on public.shares(sender_id, created_at desc);

create table if not exists public.share_replies (
  id uuid primary key default gen_random_uuid(),
  share_id uuid not null references public.shares(id) on delete cascade,
  sender_id uuid not null references public.users(id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null references public.users(id) on delete cascade,
  from_user_id uuid references public.users(id) on delete set null,
  type text not null,
  data jsonb not null default '{}'::jsonb,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_created_idx on public.notifications(user_id, created_at desc);

create table if not exists public.lists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.users(id) on delete cascade,
  name text not null,
  description text,
  privacy text not null default 'private' check (privacy in ('private','public')),
  is_ranked boolean not null default false,
  view_type text not null default 'grid' check (view_type in ('grid','list')),
  show_unwatched_first boolean not null default false,
  cover_type text not null default 'grid' check (cover_type in ('grid','custom')),
  cover_image_url text,
  editorial_source text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists lists_owner_updated_idx on public.lists(owner_id, updated_at desc);

create table if not exists public.list_collaborators (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role text not null default 'collaborator' check (role in ('owner','collaborator')),
  joined_at timestamptz not null default now(),
  unique(list_id, user_id)
);

create table if not exists public.list_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists(id) on delete cascade,
  content_id bigint not null,
  content_type text not null check (content_type in ('movie','tv')),
  added_by_user_id uuid not null references public.users(id) on delete cascade,
  position integer not null default 0,
  watched_by uuid[] not null default '{}',
  poster_url_snapshot text,
  content_summary jsonb,
  added_at timestamptz not null default now()
);
create index if not exists list_items_list_position_idx on public.list_items(list_id, position, added_at);

create or replace function public.can_access_list(target_list_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.lists l
    where l.id = target_list_id
      and (l.privacy = 'public' or l.owner_id = (select auth.uid())
        or exists (select 1 from public.list_collaborators c where c.list_id = l.id and c.user_id = (select auth.uid())))
  );
$$;
create or replace function public.can_edit_list(target_list_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.lists l
    where l.id = target_list_id
      and (l.owner_id = (select auth.uid())
        or exists (select 1 from public.list_collaborators c where c.list_id = l.id and c.user_id = (select auth.uid())))
  );
$$;
revoke all on function public.can_access_list(uuid) from public;
grant execute on function public.can_access_list(uuid) to authenticated;
revoke all on function public.can_edit_list(uuid) from public;
grant execute on function public.can_edit_list(uuid) to authenticated;

create table if not exists public.log_comments (
  id uuid primary key default gen_random_uuid(),
  log_id uuid not null references public.movie_logs(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  parent_id uuid references public.log_comments(id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists log_comments_log_created_idx on public.log_comments(log_id, created_at);

create table if not exists public.log_likes (
  log_id uuid not null references public.movie_logs(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(log_id, user_id)
);
create table if not exists public.log_saves (
  log_id uuid not null references public.movie_logs(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(log_id, user_id)
);
create table if not exists public.log_comment_likes (
  comment_id uuid not null references public.log_comments(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(comment_id, user_id)
);

create table if not exists public.honour_definitions (
  id text primary key,
  data jsonb not null default '{}'::jsonb
);
create table if not exists public.honours (
  user_id uuid primary key references public.users(id) on delete cascade,
  achievements jsonb not null default '{}'::jsonb,
  pins text[] not null default '{}',
  updated_at timestamptz not null default now()
);
create table if not exists public.honour_unlocks (
  honour_id text not null,
  user_id uuid not null references public.users(id) on delete cascade,
  unlocked_at timestamptz not null default now(),
  primary key(honour_id, user_id)
);
create table if not exists public.honour_stats (
  honour_id text primary key,
  unlocked_count bigint not null default 0,
  metadata jsonb not null default '{}'::jsonb
);

create table if not exists public.home_featured_lists (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.game_catalogue (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.game_daily (
  game_date date not null,
  category text not null,
  kind text not null,
  data jsonb not null default '{}'::jsonb,
  primary key(game_date, category, kind)
);
create table if not exists public.game_movie_cooldown (
  content_id bigint primary key,
  used_at timestamptz not null default now()
);
create table if not exists public.game_grids (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create table if not exists public.game_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete cascade,
  guest_id text,
  session_date date not null,
  category text not null,
  kind text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique(user_id, session_date, category, kind),
  unique(guest_id, session_date, category, kind)
);
create table if not exists public.game_streaks (
  user_id uuid not null references public.users(id) on delete cascade,
  kind text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key(user_id, kind)
);
create table if not exists public.match_history (
  user_low uuid not null references public.users(id) on delete cascade,
  user_high uuid not null references public.users(id) on delete cascade,
  match_date date not null,
  data jsonb not null default '{}'::jsonb,
  primary key(user_low, user_high, match_date),
  check (user_low < user_high)
);

-- Minimal profile row after signup. The app fills username/name during signup.
create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.users(id, email, username, name, avatar_url, legal_acceptance)
  values(
    new.id,
    new.email,
    nullif(lower(new.raw_user_meta_data ->> 'username'), ''),
    coalesce(new.raw_user_meta_data ->> 'name', new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture'),
    coalesce(new.raw_user_meta_data -> 'legal_acceptance', '{}'::jsonb)
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_auth_user();

-- All user-owned data is protected at the database. Public catalogues are read-only.
alter table public.users enable row level security;
alter table public.movies enable row level security;
alter table public.tv_shows enable row level security;
alter table public.movie_logs enable row level security;
alter table public.watched_movies enable row level security;
alter table public.watched_movies_meta enable row level security;
alter table public.user_tastes enable row level security;
alter table public.taste_signatures enable row level security;
alter table public.follows enable row level security;
alter table public.shares enable row level security;
alter table public.share_replies enable row level security;
alter table public.notifications enable row level security;
alter table public.lists enable row level security;
alter table public.list_collaborators enable row level security;
alter table public.list_items enable row level security;
alter table public.log_comments enable row level security;
alter table public.log_likes enable row level security;
alter table public.log_saves enable row level security;
alter table public.log_comment_likes enable row level security;
alter table public.honour_definitions enable row level security;
alter table public.honours enable row level security;
alter table public.honour_unlocks enable row level security;
alter table public.honour_stats enable row level security;
alter table public.home_featured_lists enable row level security;
alter table public.site_settings enable row level security;
alter table public.game_catalogue enable row level security;
alter table public.game_daily enable row level security;
alter table public.game_movie_cooldown enable row level security;
alter table public.game_grids enable row level security;
alter table public.game_sessions enable row level security;
alter table public.game_streaks enable row level security;
alter table public.match_history enable row level security;

drop policy if exists "Authenticated users can view profiles" on public.users;
create policy "Authenticated users can view profiles" on public.users for select to authenticated using (true);
drop policy if exists "Users insert their own profile" on public.users;
create policy "Users insert their own profile" on public.users for insert to authenticated with check (id = (select auth.uid()));
drop policy if exists "Users update their own profile" on public.users;
create policy "Users update their own profile" on public.users for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
drop policy if exists "Authenticated users can view movie catalogue" on public.movies;
create policy "Authenticated users can view movie catalogue" on public.movies for select to authenticated using (true);
drop policy if exists "Authenticated users can view TV catalogue" on public.tv_shows;
create policy "Authenticated users can view TV catalogue" on public.tv_shows for select to authenticated using (true);

drop policy if exists "Authenticated users can view watch logs" on public.movie_logs;
create policy "Authenticated users can view watch logs" on public.movie_logs for select to authenticated using (true);
drop policy if exists "Users create their own logs" on public.movie_logs;
create policy "Users create their own logs" on public.movie_logs for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "Users update their own logs" on public.movie_logs;
create policy "Users update their own logs" on public.movie_logs for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Users delete their own logs" on public.movie_logs;
create policy "Users delete their own logs" on public.movie_logs for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Authenticated users can view watched titles" on public.watched_movies;
create policy "Authenticated users can view watched titles" on public.watched_movies for select to authenticated using (true);
drop policy if exists "Users manage their watched titles" on public.watched_movies;
create policy "Users manage their watched titles" on public.watched_movies for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Users manage their watch metadata" on public.watched_movies_meta;
create policy "Users manage their watch metadata" on public.watched_movies_meta for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Authenticated users can view user tastes" on public.user_tastes;
create policy "Authenticated users can view user tastes" on public.user_tastes for select to authenticated using (true);
drop policy if exists "Users manage their own tastes" on public.user_tastes;
create policy "Users manage their own tastes" on public.user_tastes for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Users manage their taste signature" on public.taste_signatures;
create policy "Users manage their taste signature" on public.taste_signatures for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "Authenticated users can view follows" on public.follows;
create policy "Authenticated users can view follows" on public.follows for select to authenticated using (true);
drop policy if exists "Users create follows" on public.follows;
create policy "Users create follows" on public.follows for insert to authenticated with check (follower_id = (select auth.uid()));
drop policy if exists "Follow participants update or delete" on public.follows;
create policy "Follow participants update or delete" on public.follows for update to authenticated using (follower_id = (select auth.uid()) or following_id = (select auth.uid())) with check (follower_id = (select auth.uid()) or following_id = (select auth.uid()));
drop policy if exists "Follow participants delete follows" on public.follows;
create policy "Follow participants delete follows" on public.follows for delete to authenticated using (follower_id = (select auth.uid()) or following_id = (select auth.uid()));

drop policy if exists "Share participants can view shares" on public.shares;
create policy "Share participants can view shares" on public.shares for select to authenticated using (sender_id = (select auth.uid()) or receiver_id = (select auth.uid()));
drop policy if exists "Users create shares" on public.shares;
create policy "Users create shares" on public.shares for insert to authenticated with check (sender_id = (select auth.uid()));
drop policy if exists "Share participants update shares" on public.shares;
create policy "Share participants update shares" on public.shares for update to authenticated using (sender_id = (select auth.uid()) or receiver_id = (select auth.uid())) with check (sender_id = (select auth.uid()) or receiver_id = (select auth.uid()));
drop policy if exists "Share participants delete shares" on public.shares;
create policy "Share participants delete shares" on public.shares for delete to authenticated using (sender_id = (select auth.uid()) or receiver_id = (select auth.uid()));
drop policy if exists "Share participants view replies" on public.share_replies;
create policy "Share participants view replies" on public.share_replies for select to authenticated using (exists(select 1 from public.shares s where s.id = share_id and (s.sender_id = (select auth.uid()) or s.receiver_id = (select auth.uid()))));
drop policy if exists "Share participants create replies" on public.share_replies;
create policy "Share participants create replies" on public.share_replies for insert to authenticated with check (sender_id = (select auth.uid()) and exists(select 1 from public.shares s where s.id = share_id and (s.sender_id = (select auth.uid()) or s.receiver_id = (select auth.uid()))));
drop policy if exists "Reply authors delete replies" on public.share_replies;
create policy "Reply authors delete replies" on public.share_replies for delete to authenticated using (sender_id = (select auth.uid()));
drop policy if exists "Users manage their notifications" on public.notifications;
create policy "Users manage their notifications" on public.notifications for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Keep the notifications bell live with one filtered Supabase Realtime channel.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

drop policy if exists "Users view accessible lists" on public.lists;
create policy "Users view accessible lists" on public.lists for select to authenticated using (public.can_access_list(id));
drop policy if exists "Owners create lists" on public.lists;
create policy "Owners create lists" on public.lists for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists "Owners update lists" on public.lists;
create policy "Owners update lists" on public.lists for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists "Owners delete lists" on public.lists;
create policy "Owners delete lists" on public.lists for delete to authenticated using (owner_id = (select auth.uid()));
drop policy if exists "Users view accessible list collaborators" on public.list_collaborators;
create policy "Users view accessible list collaborators" on public.list_collaborators for select to authenticated using (user_id = (select auth.uid()) or public.can_access_list(list_id));
drop policy if exists "List owners manage collaborators" on public.list_collaborators;
create policy "List owners manage collaborators" on public.list_collaborators for all to authenticated using (exists(select 1 from public.lists l where l.id = list_id and l.owner_id = (select auth.uid()))) with check (exists(select 1 from public.lists l where l.id = list_id and l.owner_id = (select auth.uid())));
drop policy if exists "Users view accessible list items" on public.list_items;
create policy "Users view accessible list items" on public.list_items for select to authenticated using (public.can_access_list(list_id));
drop policy if exists "Collaborators add list items" on public.list_items;
create policy "Collaborators add list items" on public.list_items for insert to authenticated with check (added_by_user_id = (select auth.uid()) and public.can_edit_list(list_id));
drop policy if exists "Collaborators update list items" on public.list_items;
create policy "Collaborators update list items" on public.list_items for update to authenticated using (public.can_edit_list(list_id)) with check (public.can_edit_list(list_id));
drop policy if exists "Collaborators remove list items" on public.list_items;
create policy "Collaborators remove list items" on public.list_items for delete to authenticated using (public.can_edit_list(list_id));

drop policy if exists "Authenticated users can view comments" on public.log_comments;
create policy "Authenticated users can view comments" on public.log_comments for select to authenticated using (true);
drop policy if exists "Users create comments" on public.log_comments;
create policy "Users create comments" on public.log_comments for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "Authors update comments" on public.log_comments;
create policy "Authors update comments" on public.log_comments for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Authors delete comments" on public.log_comments;
create policy "Authors delete comments" on public.log_comments for delete to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Authenticated users can view log likes" on public.log_likes;
create policy "Authenticated users can view log likes" on public.log_likes for select to authenticated using (true);
drop policy if exists "Users manage their log likes" on public.log_likes;
create policy "Users manage their log likes" on public.log_likes for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Authenticated users can view log saves" on public.log_saves;
create policy "Authenticated users can view log saves" on public.log_saves for select to authenticated using (true);
drop policy if exists "Users manage their log saves" on public.log_saves;
create policy "Users manage their log saves" on public.log_saves for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Authenticated users can view comment likes" on public.log_comment_likes;
create policy "Authenticated users can view comment likes" on public.log_comment_likes for select to authenticated using (true);
drop policy if exists "Users manage their comment likes" on public.log_comment_likes;
create policy "Users manage their comment likes" on public.log_comment_likes for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "Authenticated users view honour definitions" on public.honour_definitions;
create policy "Authenticated users view honour definitions" on public.honour_definitions for select to authenticated using (true);
drop policy if exists "Users view their honours" on public.honours;
create policy "Users view their honours" on public.honours for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Users manage their honour pins" on public.honours;
create policy "Users manage their honour pins" on public.honours for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Authenticated users view honour unlock totals" on public.honour_stats;
create policy "Authenticated users view honour unlock totals" on public.honour_stats for select to authenticated using (true);
drop policy if exists "Authenticated users view featured lists" on public.home_featured_lists;
create policy "Authenticated users view featured lists" on public.home_featured_lists for select to authenticated using (true);
drop policy if exists "Authenticated users view games catalogue" on public.game_catalogue;
create policy "Authenticated users view games catalogue" on public.game_catalogue for select to authenticated using (true);
drop policy if exists "Authenticated users view daily games" on public.game_daily;
create policy "Authenticated users view daily games" on public.game_daily for select to authenticated using (true);
drop policy if exists "Authenticated users view game grids" on public.game_grids;
create policy "Authenticated users view game grids" on public.game_grids for select to authenticated using (true);
drop policy if exists "Users view their game sessions" on public.game_sessions;
create policy "Users view their game sessions" on public.game_sessions for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Users view their game streaks" on public.game_streaks;
create policy "Users view their game streaks" on public.game_streaks for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Users view their match history" on public.match_history;
create policy "Users view their match history" on public.match_history for select to authenticated using (user_low = (select auth.uid()) or user_high = (select auth.uid()));
drop policy if exists "Users record their match history" on public.match_history;
create policy "Users record their match history" on public.match_history for insert to authenticated with check (user_low = (select auth.uid()) or user_high = (select auth.uid()));
drop policy if exists "Users update their match history" on public.match_history;
create policy "Users update their match history" on public.match_history for update to authenticated using (user_low = (select auth.uid()) or user_high = (select auth.uid())) with check (user_low = (select auth.uid()) or user_high = (select auth.uid()));

-- Internal/admin data is intentionally service-role only: no client policies are
-- created for site_settings, game write tables, honour write tables, or cooldowns.
