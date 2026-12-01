create or replace function public.submit_game_guess(
  p_user_id uuid,
  p_guest_id text,
  p_session_date date,
  p_category text,
  p_kind text,
  p_guess text,
  p_guess_normalized text,
  p_accepted_normalized text[],
  p_points_per_solve integer,
  p_attempt_limit integer
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_data jsonb;
  next_data jsonb;
  current_attempts integer;
  current_answers jsonb;
  current_normalized_answers jsonb;
  did_win boolean;
  is_complete boolean;
  next_attempts integer;
  is_duplicate boolean;
  existing_id uuid;
  next_score integer;
  result_conflict text;
begin
  if (p_user_id is null) = (p_guest_id is null) then
    raise exception 'Exactly one game owner is required';
  end if;
  if p_kind not in ('reveal', 'connection') or p_attempt_limit not between 1 and 10 then
    raise exception 'Invalid game kind or attempt limit';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    coalesce(p_user_id::text, p_guest_id) || ':' || p_session_date::text || ':' || p_category || ':' || p_kind,
    0
  ));

  if p_user_id is not null then
    select id, data into existing_id, current_data from public.game_sessions
      where user_id = p_user_id and session_date = p_session_date and category = p_category and kind = p_kind
      for update;
  else
    select id, data into existing_id, current_data from public.game_sessions
      where guest_id = p_guest_id and session_date = p_session_date and category = p_category and kind = p_kind
      for update;
  end if;

  current_data := coalesce(current_data, '{}'::jsonb);
  current_attempts := coalesce((current_data ->> 'attempts')::integer, 0);
  current_answers := coalesce(current_data -> 'answers', '[]'::jsonb);
  current_normalized_answers := coalesce(current_data -> 'normalizedAnswers', '[]'::jsonb);
  if coalesce((current_data ->> 'complete')::boolean, false) or current_attempts >= p_attempt_limit then
    return jsonb_build_object('conflict', 'complete', 'session', current_data);
  end if;

  is_duplicate := p_guess <> '__skip__' and (
    current_normalized_answers ? p_guess_normalized or exists (
      select 1 from jsonb_array_elements_text(current_answers) answer
      where regexp_replace(lower(answer), '[^a-z0-9]+', ' ', 'g') = p_guess_normalized
    )
  );
  if is_duplicate then
    return jsonb_build_object('conflict', 'duplicate', 'session', current_data);
  end if;

  next_attempts := current_attempts + 1;
  did_win := p_guess <> '__skip__' and p_guess_normalized <> '' and p_guess_normalized = any(coalesce(p_accepted_normalized, array[]::text[]));
  is_complete := did_win or next_attempts >= p_attempt_limit;
  next_score := case when did_win then greatest(100, (p_attempt_limit - next_attempts + 1) * greatest(1, p_points_per_solve)) else 0 end;
  next_data := jsonb_build_object(
    'attempts', next_attempts,
    'complete', is_complete,
    'won', did_win,
    'score', next_score,
    'answers', case when p_guess = '__skip__' then current_answers else current_answers || jsonb_build_array(p_guess) end,
    'normalizedAnswers', case when p_guess = '__skip__' then current_normalized_answers else current_normalized_answers || jsonb_build_array(p_guess_normalized) end,
    'completedAt', case when is_complete then floor(extract(epoch from clock_timestamp()) * 1000)::bigint else null end
  );

  if existing_id is null then
    insert into public.game_sessions(user_id, guest_id, session_date, category, kind, data, updated_at)
    values (p_user_id, p_guest_id, p_session_date, p_category, p_kind, next_data, now());
  else
    update public.game_sessions set data = next_data, updated_at = now() where id = existing_id;
  end if;

  return jsonb_build_object('conflict', null, 'session', next_data);
end;
$$;

revoke all on function public.submit_game_guess(uuid, text, date, text, text, text, text, text[], integer, integer) from public, anon, authenticated;
grant execute on function public.submit_game_guess(uuid, text, date, text, text, text, text, text[], integer, integer) to service_role;
