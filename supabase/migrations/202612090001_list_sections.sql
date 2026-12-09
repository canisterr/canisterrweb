create table if not exists public.list_sections (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 100),
  description text,
  position integer not null default 0,
  created_by_user_id uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.list_items
  add column if not exists section_id uuid references public.list_sections(id) on delete set null;

create index if not exists list_sections_list_position_idx
  on public.list_sections(list_id, position, created_at);
create index if not exists list_items_list_section_position_idx
  on public.list_items(list_id, section_id, position);

alter table public.list_sections enable row level security;
grant select, insert, update, delete on public.list_sections to authenticated;

drop policy if exists "Users view accessible list sections" on public.list_sections;
create policy "Users view accessible list sections" on public.list_sections
  for select to authenticated using (public.can_access_list(list_id));

drop policy if exists "Collaborators manage list sections" on public.list_sections;
create policy "Collaborators manage list sections" on public.list_sections
  for all to authenticated
  using (public.can_edit_list(list_id))
  with check (public.can_edit_list(list_id));
