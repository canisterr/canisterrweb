create table if not exists public.user_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_user_id uuid not null references public.users(id) on delete cascade,
  reported_user_id uuid not null references public.users(id) on delete cascade,
  target_type text not null check (target_type in ('profile', 'log', 'list', 'comment', 'share_comment')),
  target_id text not null,
  target_label text not null default '',
  target_url text not null default '',
  reason text not null check (reason in ('harassment', 'hate', 'spam', 'inappropriate', 'other')),
  details text not null default '',
  status text not null default 'pending' check (status in ('pending', 'resolved', 'dismissed')),
  action text check (action in ('warn', 'block')),
  moderator_note text not null default '',
  resolved_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_reports_status_created_idx
  on public.user_reports(status, created_at desc);
create unique index if not exists user_reports_one_pending_per_reporter_target_idx
  on public.user_reports(reporter_user_id, target_type, target_id) where status = 'pending';

alter table public.user_reports enable row level security;
revoke all on public.user_reports from anon, authenticated;
grant all on public.user_reports to service_role;
