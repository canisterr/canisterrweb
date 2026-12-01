-- Remove the unused ticket-photo feature. Empty/delete the Storage bucket through
-- the Supabase Storage API before applying this migration; Postgres protects its
-- storage tables from direct row deletion.
drop policy if exists "Users read their own ticket images" on storage.objects;
drop policy if exists "Users can view ticket images" on storage.objects;
drop policy if exists "Users upload their own ticket images" on storage.objects;
drop policy if exists "Users update their own ticket images" on storage.objects;
drop policy if exists "Users delete their own ticket images" on storage.objects;

alter table public.movie_logs drop column if exists ticket_image_url;
