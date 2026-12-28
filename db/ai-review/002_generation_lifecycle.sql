-- Phase 1D REVIEW ONLY: disposable PostgreSQL, mock provider, no hosted migration.
-- Apply after 001_credit_ledger.sql. No existing wallet or checkout dependencies.
create table socialrush_ai.generation_reservations (
  user_id uuid not null references socialrush_ai.credit_accounts(user_id) on delete cascade,
  request_id text not null check (request_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  tool text not null check (tool in ('caption','bio','reel-script','content-calendar','growth-plan')),
  units integer not null check (units in (1,2,5,10)),
  estimated_paise integer not null check (estimated_paise > 0),
  state text not null check (state in ('reserved','completed','refunded')),
  created_at timestamptz not null,
  expires_at timestamptz not null,
  finished_at timestamptz,
  primary key(user_id,request_id),
  check ((state='reserved') = (finished_at is null))
);
create index ai_reservation_rate_idx on socialrush_ai.generation_reservations(user_id,created_at);
create index ai_reservation_recovery_idx on socialrush_ai.generation_reservations(expires_at,user_id,request_id) where state='reserved';

-- No policy row means admissions are disabled. Only the database owner sets limits.
create table socialrush_ai.mock_budget_policy (
  singleton boolean primary key default true check (singleton),
  daily_paise_cap integer not null check(daily_paise_cap between 0 and 10000000),
  daily_attempt_cap integer not null check(daily_attempt_cap between 0 and 100000)
);
create table socialrush_ai.mock_daily_budget (
  utc_day date primary key,
  estimated_paise bigint not null default 0 check(estimated_paise>=0),
  attempts integer not null default 0 check(attempts>=0)
);
alter table socialrush_ai.generation_reservations enable row level security;
alter table socialrush_ai.mock_budget_policy enable row level security;
alter table socialrush_ai.mock_daily_budget enable row level security;
revoke all on socialrush_ai.generation_reservations,socialrush_ai.mock_budget_policy,socialrush_ai.mock_daily_budget from public,anon,authenticated,service_role;
grant select,insert,update on socialrush_ai.generation_reservations,socialrush_ai.mock_daily_budget to service_role;
grant select on socialrush_ai.mock_budget_policy to service_role;
create policy ai_reservation_service on socialrush_ai.generation_reservations for all to service_role using(true) with check(true);
create policy ai_budget_service on socialrush_ai.mock_daily_budget for all to service_role using(true) with check(true);
create policy ai_budget_policy_service on socialrush_ai.mock_budget_policy for select to service_role using(true);

-- Preserve headroom for a future refund even if the existing grant function
-- runs while a reservation is open. The account row serializes changes.
create function socialrush_ai.check_credit_headroom() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.balance + coalesce((select sum(r.units) from socialrush_ai.generation_reservations r
    where r.user_id=new.user_id and r.state='reserved'),0) > 100000 then
    raise exception 'AI_CREDIT_HEADROOM' using errcode='22023';
  end if;
  return new;
end $$;
revoke all on function socialrush_ai.check_credit_headroom() from public,anon,authenticated,service_role;
grant execute on function socialrush_ai.check_credit_headroom() to service_role;
create trigger ai_credit_headroom before update of balance on socialrush_ai.credit_accounts
for each row execute function socialrush_ai.check_credit_headroom();

-- Trust boundary: only verified server identity may supply user_id.
-- A new admission claims work exactly once. An identical replay NEVER claims work.
-- Cost ceilings are synthetic paise estimates, NOT real provider prices or charges.
create function socialrush_ai.reserve_mock_generation(
  p_user_id uuid,p_request_id text,p_fingerprint text,p_tool text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_units integer; v_balance integer; v_est integer;
  v_now timestamptz; v_day date;
  v_prior socialrush_ai.generation_reservations%rowtype;
  v_policy socialrush_ai.mock_budget_policy%rowtype;
  v_budget socialrush_ai.mock_daily_budget%rowtype;
begin
  v_units:=case p_tool when 'caption' then 1 when 'bio' then 1 when 'reel-script' then 2 when 'content-calendar' then 5 when 'growth-plan' then 10 else null end;
  if p_user_id is null or p_request_id is null or p_request_id !~ '^[A-Za-z0-9_-]{1,64}$'
    or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' or v_units is null then
    raise exception 'INVALID_GENERATION' using errcode='22023';
  end if;
  select balance into v_balance from socialrush_ai.credit_accounts where user_id=p_user_id for update;
  if not found then raise exception 'INSUFFICIENT_AI_CREDITS' using errcode='22023'; end if;
  select * into v_prior from socialrush_ai.generation_reservations where user_id=p_user_id and request_id=p_request_id;
  if found then
    if v_prior.fingerprint<>p_fingerprint or v_prior.tool<>p_tool then
      raise exception 'GENERATION_CONFLICT' using errcode='22023';
    end if;
    return jsonb_build_object('state',v_prior.state,'claimed',false,'units',v_prior.units);
  end if;
  v_now:=clock_timestamp();
  if (select count(*) from socialrush_ai.generation_reservations where user_id=p_user_id
    and created_at>v_now-interval '60 seconds')>=10 then
    raise exception 'AI_RATE_LIMIT' using errcode='22023';
  end if;
  if v_balance<v_units then raise exception 'INSUFFICIENT_AI_CREDITS' using errcode='22023'; end if;
  select * into v_policy from socialrush_ai.mock_budget_policy where singleton=true;
  if not found then raise exception 'AI_BUDGET_DISABLED' using errcode='22023'; end if;
  v_day:=(v_now at time zone 'UTC')::date;
  v_est:=v_units; -- fixture-only estimate: one paise per credit
  insert into socialrush_ai.mock_daily_budget(utc_day) values(v_day) on conflict do nothing;
  select * into strict v_budget from socialrush_ai.mock_daily_budget where utc_day=v_day for update;
  if v_budget.estimated_paise+v_est>v_policy.daily_paise_cap or v_budget.attempts>=v_policy.daily_attempt_cap then
    raise exception 'AI_GLOBAL_BUDGET' using errcode='22023';
  end if;
  update socialrush_ai.mock_daily_budget set estimated_paise=estimated_paise+v_est,attempts=attempts+1 where utc_day=v_day;
  update socialrush_ai.credit_accounts set balance=balance-v_units,updated_at=v_now where user_id=p_user_id;
  insert into socialrush_ai.generation_reservations(user_id,request_id,fingerprint,tool,units,estimated_paise,state,created_at,expires_at)
    values(p_user_id,p_request_id,p_fingerprint,p_tool,v_units,v_est,'reserved',v_now,v_now+interval '2 minutes');
  insert into socialrush_ai.credit_ledger(user_id,event_key,event_kind,units,balance_after)
    values(p_user_id,'reserve_'||p_request_id,'consume',v_units,v_balance-v_units);
  return jsonb_build_object('state','reserved','claimed',true,'units',v_units);
end $$;

-- Account first, reservation second: consistent locking order across workers.
-- Expired work is refunded, including a late completion. Terminal replays are no-ops.
-- Budget estimates stay charged even on refund (conservative exposure accounting).
create function socialrush_ai.finish_mock_generation(p_user_id uuid,p_request_id text,p_action text)
returns text language plpgsql security invoker set search_path='' as $$
declare
  v_balance integer; v_row socialrush_ai.generation_reservations%rowtype;
  v_state text; v_now timestamptz;
begin
  if p_user_id is null or p_request_id is null or p_request_id !~ '^[A-Za-z0-9_-]{1,64}$'
    or p_action is null or p_action not in ('complete','refund','recover') then
    raise exception 'INVALID_GENERATION_FINISH' using errcode='22023';
  end if;
  select balance into v_balance from socialrush_ai.credit_accounts where user_id=p_user_id for update;
  if not found then raise exception 'GENERATION_NOT_FOUND' using errcode='22023'; end if;
  select * into v_row from socialrush_ai.generation_reservations where user_id=p_user_id and request_id=p_request_id for update;
  if not found then raise exception 'GENERATION_NOT_FOUND' using errcode='22023'; end if;
  if v_row.state<>'reserved' then return v_row.state; end if;
  v_now:=clock_timestamp();
  if p_action='recover' and v_row.expires_at>v_now then return 'reserved'; end if;
  v_state:=case when p_action='complete' and v_row.expires_at>v_now then 'completed' else 'refunded' end;
  update socialrush_ai.generation_reservations set state=v_state,finished_at=v_now
    where user_id=p_user_id and request_id=p_request_id;
  if v_state='refunded' then
    update socialrush_ai.credit_accounts set balance=balance+v_row.units,updated_at=v_now where user_id=p_user_id;
    insert into socialrush_ai.credit_ledger(user_id,event_key,event_kind,units,balance_after)
      values(p_user_id,'refund_'||p_request_id,'grant',v_row.units,v_balance+v_row.units);
  end if;
  return v_state;
end $$;

-- One candidate per transaction; safe to repeat from another worker after interruption.
-- No scheduler is installed. A future trusted worker must call this with bounded batches.
create function socialrush_ai.recover_one_mock_generation() returns text
language plpgsql security invoker set search_path='' as $$
declare v_user uuid; v_id text;
begin
  select user_id,request_id into v_user,v_id from socialrush_ai.generation_reservations
    where state='reserved' and expires_at<=clock_timestamp()
    order by expires_at,user_id,request_id limit 1;
  if not found then return 'none'; end if;
  return socialrush_ai.finish_mock_generation(v_user,v_id,'recover');
end $$;
revoke all on function socialrush_ai.reserve_mock_generation(uuid,text,text,text),
  socialrush_ai.finish_mock_generation(uuid,text,text),socialrush_ai.recover_one_mock_generation()
  from public,anon,authenticated,service_role;
grant execute on function socialrush_ai.reserve_mock_generation(uuid,text,text,text),
  socialrush_ai.finish_mock_generation(uuid,text,text),socialrush_ai.recover_one_mock_generation() to service_role;
