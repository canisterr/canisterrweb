-- Watchlist rows are not watches, so they must not need a fabricated watched date.
alter table public.movie_logs
  alter column watched_date drop not null;
