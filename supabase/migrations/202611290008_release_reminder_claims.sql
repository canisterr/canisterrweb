alter table public.movie_logs
  add column if not exists release_reminder_claimed_at timestamptz;

create index if not exists movie_logs_release_reminders_due_idx
  on public.movie_logs(release_date_snapshot, release_reminder_claimed_at)
  where watch_later = true and release_notify = true and release_reminded_at is null;
