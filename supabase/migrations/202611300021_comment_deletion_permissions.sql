drop policy if exists "Authors delete comments" on public.log_comments;
drop policy if exists "Comment authors and log owners delete comments" on public.log_comments;

create policy "Comment authors and log owners delete comments"
on public.log_comments
for delete
to authenticated
using (
  user_id = (select auth.uid())
  or exists (
    select 1
    from public.movie_logs as target_log
    where target_log.id = log_comments.log_id
      and target_log.user_id = (select auth.uid())
  )
);
