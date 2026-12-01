create or replace function public.delete_log_comment(
  p_log_id uuid,
  p_comment_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  deleted_count integer;
begin
  if actor_id is null then
    raise exception 'Authentication required to delete a comment.'
      using errcode = '42501';
  end if;

  delete from public.log_comments as comment_row
  using public.movie_logs as target_log
  where comment_row.id = p_comment_id
    and comment_row.log_id = p_log_id
    and target_log.id = comment_row.log_id
    and (
      comment_row.user_id = actor_id
      or target_log.user_id = actor_id
    );

  get diagnostics deleted_count = row_count;
  if deleted_count = 0 then
    raise exception 'Only the comment author or the log owner can delete this comment.'
      using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.delete_log_comment(uuid, uuid) from public, anon;
grant execute on function public.delete_log_comment(uuid, uuid) to authenticated;
