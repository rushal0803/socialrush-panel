-- REVIEW ONLY. Apply after 001 and 002 in a disposable fixture.
alter table socialrush_ai.generation_reservations add column mock_content text
  check (mock_content is null or (left(mock_content,11)='[MOCK ONLY]' and char_length(mock_content)<=4000));

-- One row per identity plus a global singleton. Fixed UTC minute windows.
-- Counts authenticated attempts including malformed payloads, blocked accounts,
-- replays and insufficient-credit requests when the adapter calls this first.
create table socialrush_ai.request_attempts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  minute_start timestamptz not null,
  attempts integer not null check(attempts between 1 and 20)
);
create table socialrush_ai.global_request_attempts (
  singleton boolean primary key check(singleton),
  minute_start timestamptz not null,
  attempts integer not null check(attempts between 1 and 300)
);
alter table socialrush_ai.request_attempts enable row level security;
alter table socialrush_ai.global_request_attempts enable row level security;
revoke all on socialrush_ai.request_attempts,socialrush_ai.global_request_attempts from public,anon,authenticated,service_role;
grant select,insert,update on socialrush_ai.request_attempts,socialrush_ai.global_request_attempts to service_role;
create policy ai_request_attempt_service on socialrush_ai.request_attempts for all to service_role using(true) with check(true);
create policy ai_global_attempt_service on socialrush_ai.global_request_attempts for all to service_role using(true) with check(true);

create function socialrush_ai.record_mock_attempt(p_user_id uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
declare v_min timestamptz; v_count integer;
begin
  if p_user_id is null then raise exception 'INVALID_ATTEMPT' using errcode='22023'; end if;
  -- Global lock then individual lock; never combines with a credit transaction.
  v_min:=date_trunc('minute',clock_timestamp());
  insert into socialrush_ai.global_request_attempts(singleton,minute_start,attempts)
    values(true,v_min,1) on conflict(singleton) do update
    set minute_start=excluded.minute_start,
        attempts=case when socialrush_ai.global_request_attempts.minute_start<excluded.minute_start then 1 else socialrush_ai.global_request_attempts.attempts+1 end
    where socialrush_ai.global_request_attempts.minute_start<excluded.minute_start
      or (socialrush_ai.global_request_attempts.minute_start=excluded.minute_start and socialrush_ai.global_request_attempts.attempts<300)
    returning attempts into v_count;
  if not found then return false; end if;
  insert into socialrush_ai.request_attempts(user_id,minute_start,attempts)
    values(p_user_id,v_min,1) on conflict(user_id) do update
    set minute_start=excluded.minute_start,
        attempts=case when socialrush_ai.request_attempts.minute_start<excluded.minute_start then 1 else socialrush_ai.request_attempts.attempts+1 end
    where socialrush_ai.request_attempts.minute_start<excluded.minute_start
      or (socialrush_ai.request_attempts.minute_start=excluded.minute_start and socialrush_ai.request_attempts.attempts<20)
    returning attempts into v_count;
  return found;
end $$;

-- Finalization and saved result are one transaction, under the same account lock
-- as the lifecycle functions. Never overwrite an already completed result.
create function socialrush_ai.finalize_mock_result(p_user_id uuid,p_request_id text,p_content text)
returns text language plpgsql security invoker set search_path='' as $$
declare v_state text; v_prior text; v_saved text;
begin
  if p_content is null or left(p_content,11)<>'[MOCK ONLY]' or char_length(p_content)>4000 then
    raise exception 'INVALID_MOCK_OUTPUT' using errcode='22023';
  end if;
  perform 1 from socialrush_ai.credit_accounts where user_id=p_user_id for update;
  select state,mock_content into v_prior,v_saved from socialrush_ai.generation_reservations
    where user_id=p_user_id and request_id=p_request_id for update;
  if not found then raise exception 'GENERATION_NOT_FOUND' using errcode='22023'; end if;
  if v_prior='completed' then
    if v_saved is distinct from p_content then raise exception 'RESULT_CONFLICT' using errcode='22023'; end if;
    return v_prior;
  end if;
  v_state:=socialrush_ai.finish_mock_generation(p_user_id,p_request_id,'complete');
  if v_state='completed' then
    update socialrush_ai.generation_reservations set mock_content=p_content where user_id=p_user_id and request_id=p_request_id;
  end if;
  return v_state;
end $$;

-- Read only through trusted adapter with verified identity; no client-supplied actor.
create function socialrush_ai.read_mock_generation(p_user_id uuid,p_request_id text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('requestId',request_id,'tool',tool,'state',state,'units',units,'content',mock_content,'createdAt',created_at)
  from socialrush_ai.generation_reservations where user_id=p_user_id and request_id=p_request_id
$$;
create function socialrush_ai.list_mock_history(p_user_id uuid,p_limit integer)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t."createdAt" desc,t."requestId" desc),'[]'::jsonb)
  from (select request_id as "requestId",tool,state,units,mock_content as content,created_at as "createdAt"
    from socialrush_ai.generation_reservations where user_id=p_user_id
    order by created_at desc,request_id desc limit greatest(1,least(coalesce(p_limit,20),50))) t
$$;
revoke all on function socialrush_ai.record_mock_attempt(uuid),socialrush_ai.finalize_mock_result(uuid,text,text),
  socialrush_ai.read_mock_generation(uuid,text),socialrush_ai.list_mock_history(uuid,integer)
  from public,anon,authenticated,service_role;
grant execute on function socialrush_ai.record_mock_attempt(uuid),socialrush_ai.finalize_mock_result(uuid,text,text),
  socialrush_ai.read_mock_generation(uuid,text),socialrush_ai.list_mock_history(uuid,integer) to service_role;
