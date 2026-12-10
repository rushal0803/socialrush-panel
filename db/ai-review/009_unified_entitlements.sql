-- REVIEW ONLY: unified monthly synthetic credits; never apply to hosted data.
-- Depends on 001–008. Legacy fixtures remain separate for regression testing.
create table socialrush_ai.unified_credit_operations(
 user_id uuid not null references socialrush_ai.mock_subscriptions(user_id),
 scope text not null check(scope in ('generation','growth') or scope ~ '^agency:[A-Za-z0-9_-]{1,64}$'),
 op_id text not null check(op_id ~ '^[A-Za-z0-9_-]{1,64}$'),
 cycle integer not null check(cycle between 0 and 120),
 units integer not null check(units in (1,2,5,10)),
 state text not null check(state in ('reserved','completed','refunded')),
 fingerprint text,
 tool text,
 content text check(content is null or (left(content,11)='[MOCK ONLY]' and char_length(content)<=4000)),
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz,
 primary key(user_id,scope,op_id),
 check((scope='generation' and fingerprint is not null and fingerprint ~ '^[0-9a-f]{64}$' and tool is not null and expires_at is not null and ((state='completed')=(content is not null))) or (scope<>'generation' and fingerprint is null and tool is null and expires_at is null and content is null and state='completed'))
);
create index unified_cycle_usage on socialrush_ai.unified_credit_operations(user_id,cycle) where state<>'refunded';
create index unified_expiry on socialrush_ai.unified_credit_operations(expires_at) where state='reserved';
alter table socialrush_ai.unified_credit_operations enable row level security;
revoke all on socialrush_ai.unified_credit_operations from public,anon,authenticated,service_role;
grant select,insert,update on socialrush_ai.unified_credit_operations to service_role;
create policy unified_service on socialrush_ai.unified_credit_operations for all to service_role using(true) with check(true);
-- All writes serialize on the subscription row. No automatic carryover or legacy credits.
create function socialrush_ai.unified_lock(p_user uuid) returns socialrush_ai.mock_subscriptions
language plpgsql security invoker set search_path='' as $$
declare s socialrush_ai.mock_subscriptions%rowtype;
begin
 if not exists(select 1 from socialrush_ai.mock_fixture_identities where user_id=p_user and role='customer' and not blocked and not anonymous) then raise exception 'ACCESS_DENIED';end if;
 insert into socialrush_ai.mock_subscriptions(user_id) values(p_user) on conflict do nothing;
 select * into strict s from socialrush_ai.mock_subscriptions where user_id=p_user for update;
 if s.used<>0 or exists(select 1 from socialrush_ai.mock_subscription_events where user_id=p_user and input->>'action'='consume') then raise exception 'UNIFIED_HISTORY_CONFLICT';end if;
 return s;
end $$;
create function socialrush_ai.unified_allowance(p_plan text) returns integer
language sql immutable security invoker set search_path='' as $$
 select case p_plan when 'free' then 10 when 'creator' then 150 when 'business' then 300 when 'agency' then 600 end
$$;
create function socialrush_ai.unified_usage(p_user uuid,p_cycle integer) returns integer
language sql stable security invoker set search_path='' as $$
 select coalesce(sum(units),0)::integer from socialrush_ai.unified_credit_operations where user_id=p_user and cycle=p_cycle and state<>'refunded'
$$;
create function socialrush_ai.unified_credits(p_user uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('planId',s.plan_id,'cycle',s.cycle,'allocation',socialrush_ai.unified_allowance(s.plan_id),'used',socialrush_ai.unified_usage(s.user_id,s.cycle),'remaining',socialrush_ai.unified_allowance(s.plan_id)-socialrush_ai.unified_usage(s.user_id,s.cycle))
 from socialrush_ai.mock_subscriptions s where user_id=p_user
$$;
create function socialrush_ai.unified_check(p_user uuid,p_plan text,p_cycle integer,p_units integer) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if socialrush_ai.unified_usage(p_user,p_cycle)+p_units>socialrush_ai.unified_allowance(p_plan) then raise exception 'INSUFFICIENT_AI_CREDITS';end if;
 if (select count(*) from socialrush_ai.unified_credit_operations where user_id=p_user)>=2000 then raise exception 'UNIFIED_OPERATION_LIMIT';end if;
end $$;
create function socialrush_ai.read_unified_subscription(p_user uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 perform socialrush_ai.unified_lock(p_user);
 return socialrush_ai.read_mock_subscription(p_user)||jsonb_build_object('unifiedCredits',socialrush_ai.unified_credits(p_user));
end $$;
create function socialrush_ai.apply_unified_subscription(p_user uuid,p_input jsonb,p_revision integer) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 perform socialrush_ai.unified_lock(p_user);
 if p_input->>'action'='consume' then raise exception 'USE_UNIFIED_TOOL';end if;
 perform socialrush_ai.apply_mock_subscription(p_user,p_input,p_revision);
 return socialrush_ai.read_unified_subscription(p_user);
end $$;
create function socialrush_ai.reserve_unified_generation(p_user uuid,p_id text,p_fingerprint text,p_tool text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare s socialrush_ai.mock_subscriptions%rowtype; o socialrush_ai.unified_credit_operations%rowtype; cost integer; v_day date; v_now timestamptz; policy socialrush_ai.mock_budget_policy%rowtype; budget socialrush_ai.mock_daily_budget%rowtype;
begin
 cost:=case p_tool when 'caption' then 1 when 'bio' then 1 when 'reel-script' then 2 when 'content-calendar' then 5 when 'growth-plan' then 10 end;
 if p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,64}$' or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' or cost is null then raise exception 'INVALID_GENERATION';end if;
 s:=socialrush_ai.unified_lock(p_user);
 select * into o from socialrush_ai.unified_credit_operations where user_id=p_user and scope='generation' and op_id=p_id;
 if found then
  if o.fingerprint<>p_fingerprint or o.tool<>p_tool then raise exception 'GENERATION_CONFLICT';end if;
  if o.state='reserved' and o.expires_at<=clock_timestamp() then
   o.state:=socialrush_ai.finish_unified_generation(p_user,p_id,'recover',null);
  end if;
  return jsonb_build_object('claimed',false,'state',o.state,'units',o.units);
 end if;
 if (p_tool in ('reel-script','content-calendar') and s.plan_id='free') or (p_tool='growth-plan' and s.plan_id not in ('business','agency')) then raise exception 'FEATURE_NOT_ENTITLED';end if;
 perform socialrush_ai.unified_check(p_user,s.plan_id,s.cycle,cost);
 v_now:=clock_timestamp();v_day:=(v_now at time zone 'UTC')::date;
 if (select count(*) from socialrush_ai.unified_credit_operations where user_id=p_user and scope='generation' and created_at>v_now-interval '60 seconds')>=10 then raise exception 'AI_RATE_LIMIT';end if;
 select * into policy from socialrush_ai.mock_budget_policy where singleton=true;
 if not found then raise exception 'AI_BUDGET_DISABLED';end if;
 insert into socialrush_ai.mock_daily_budget(utc_day) values(v_day) on conflict do nothing;
 select * into strict budget from socialrush_ai.mock_daily_budget where utc_day=v_day for update;
 if budget.estimated_paise+cost>policy.daily_paise_cap or budget.attempts>=policy.daily_attempt_cap then raise exception 'AI_GLOBAL_BUDGET';end if;
 update socialrush_ai.mock_daily_budget set estimated_paise=estimated_paise+cost,attempts=attempts+1 where utc_day=v_day;
 insert into socialrush_ai.unified_credit_operations(user_id,scope,op_id,cycle,units,state,fingerprint,tool,created_at,expires_at) values(p_user,'generation',p_id,s.cycle,cost,'reserved',p_fingerprint,p_tool,v_now,v_now+interval '2 minutes');
 return jsonb_build_object('claimed',true,'state','reserved','units',cost);
end $$;
-- Settlement never transfers old-cycle credits into the current cycle.
create function socialrush_ai.finish_unified_generation(p_user uuid,p_id text,p_action text,p_content text) returns text
language plpgsql security invoker set search_path='' as $$
declare o socialrush_ai.unified_credit_operations%rowtype; terminal text;
begin
 if p_action is null or p_action not in ('complete','refund','recover') or (p_action='complete' and (p_content is null or left(p_content,11)<>'[MOCK ONLY]' or char_length(p_content)>4000)) then raise exception 'INVALID_GENERATION_FINISH';end if;
 -- Recovery must still settle a reservation after a customer is blocked. Trusted worker only.
 perform 1 from socialrush_ai.mock_subscriptions where user_id=p_user for update;
 select * into o from socialrush_ai.unified_credit_operations where user_id=p_user and scope='generation' and op_id=p_id for update;
 if not found then raise exception 'GENERATION_NOT_FOUND';end if;
 if o.state<>'reserved' then
  if o.state='completed' and p_action='complete' and o.content is distinct from p_content then raise exception 'RESULT_CONFLICT';end if;
  return o.state;
 end if;
 if p_action='recover' and o.expires_at>clock_timestamp() then return 'reserved';end if;
 terminal:=case when p_action='complete' and o.expires_at>clock_timestamp() then 'completed' else 'refunded' end;
 update socialrush_ai.unified_credit_operations set state=terminal,content=case when terminal='completed' then p_content else null end where user_id=p_user and scope='generation' and op_id=p_id;
 return terminal;
end $$;
-- One bounded expired reservation per trusted worker transaction; no scheduler installed.
create function socialrush_ai.recover_one_unified_generation() returns text
language plpgsql security invoker set search_path='' as $$
declare u uuid; k text;
begin
 -- Lock subscription first, consistent with admission and settlement. Competing workers skip locked customers.
 select o.user_id,o.op_id into u,k
 from socialrush_ai.unified_credit_operations o join socialrush_ai.mock_subscriptions s on s.user_id=o.user_id
 where o.state='reserved' and o.expires_at<=clock_timestamp()
 order by o.expires_at,o.user_id,o.op_id limit 1 for update of s skip locked;
 if not found then return 'none';end if;
 -- Recheck after acquiring the subscription lock; a prior transaction may
 -- have settled the selected row since the candidate snapshot was taken.
 if not exists(select 1 from socialrush_ai.unified_credit_operations where user_id=u and scope='generation' and op_id=k and state='reserved' and expires_at<=clock_timestamp()) then return 'none';end if;
 return socialrush_ai.finish_unified_generation(u,k,'recover',null);
end $$;
create function socialrush_ai.read_unified_generation(p_user uuid,p_id text) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('requestId',op_id,'tool',tool,'state',state,'units',units,'content',content,'createdAt',created_at) from socialrush_ai.unified_credit_operations where user_id=p_user and scope='generation' and op_id=p_id
$$;
create function socialrush_ai.unified_studio_snapshot(p_user uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 perform socialrush_ai.unified_lock(p_user);
 return jsonb_build_object('balance',(socialrush_ai.unified_credits(p_user)->>'remaining')::integer,'unifiedCredits',socialrush_ai.unified_credits(p_user),'history',coalesce((select jsonb_agg(socialrush_ai.read_unified_generation(p_user,q.op_id) order by q.created_at desc,q.op_id desc) from (select op_id,created_at from socialrush_ai.unified_credit_operations where user_id=p_user and scope='generation' order by created_at desc,op_id desc limit 20) q),'[]'::jsonb));
end $$;
create function socialrush_ai.read_unified_growth(p_user uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare s socialrush_ai.mock_subscriptions%rowtype;
begin
 s:=socialrush_ai.unified_lock(p_user);
 if s.plan_id not in ('business','agency') then raise exception 'FEATURE_NOT_ENTITLED';end if;
 return socialrush_ai.read_growth_workspace(p_user);
end $$;
create function socialrush_ai.save_unified_growth(p_user uuid,p_id text,p_profile jsonb,p_plan jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare s socialrush_ai.mock_subscriptions%rowtype; result jsonb; prior boolean;
begin
 s:=socialrush_ai.unified_lock(p_user);
 if s.plan_id not in ('business','agency') then raise exception 'FEATURE_NOT_ENTITLED';end if;
 prior:=exists(select 1 from socialrush_ai.unified_credit_operations where user_id=p_user and scope='growth' and op_id=p_id);
 if not prior then
  if exists(select 1 from socialrush_ai.growth_plans where user_id=p_user and plan_id=p_id) then raise exception 'UNIFIED_HISTORY_CONFLICT';end if;
  perform socialrush_ai.unified_check(p_user,s.plan_id,s.cycle,10);
 end if;
 result:=socialrush_ai.save_growth_plan(p_user,p_id,p_profile,p_plan);
 if not prior then insert into socialrush_ai.unified_credit_operations(user_id,scope,op_id,cycle,units,state) values(p_user,'growth',p_id,s.cycle,10,'completed');end if;
 return result;
end $$;
create function socialrush_ai.task_unified_growth(p_user uuid,p_id text,p_day integer,p_done boolean,p_revision integer) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 perform socialrush_ai.read_unified_growth(p_user);
 return socialrush_ai.set_growth_task(p_user,p_id,p_day,p_done,p_revision);
end $$;
create function socialrush_ai.read_unified_agency(p_agency text,p_user uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare s socialrush_ai.mock_subscriptions%rowtype;
begin
 s:=socialrush_ai.unified_lock(p_user);
 if s.plan_id<>'agency' or not exists(select 1 from socialrush_ai.mock_fixture_identities where user_id=p_user and agency_id=p_agency) then raise exception 'AGENCY_ENTITLEMENT_REQUIRED';end if;
 return socialrush_ai.read_mock_agency(p_agency,p_user)||jsonb_build_object('unifiedCredits',socialrush_ai.unified_credits(p_user));
end $$;
create function socialrush_ai.apply_unified_agency(p_agency text,p_user uuid,p_input jsonb,p_revision integer) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare s socialrush_ai.mock_subscriptions%rowtype; result jsonb; eid text; prior boolean;
begin
 s:=socialrush_ai.unified_lock(p_user);
 perform socialrush_ai.read_unified_agency(p_agency,p_user);
 eid:=p_input->>'eventId';
 if p_input->>'action'='generateReport' then
  prior:=exists(select 1 from socialrush_ai.unified_credit_operations where user_id=p_user and scope='agency:'||p_agency and op_id=eid);
  if not prior then
   if exists(select 1 from socialrush_ai.mock_agency_events where agency_id=p_agency and event_id=eid and actor_id=p_user) then raise exception 'UNIFIED_HISTORY_CONFLICT';end if;
   perform socialrush_ai.unified_check(p_user,s.plan_id,s.cycle,5);
  end if;
 end if;
 result:=socialrush_ai.apply_mock_agency(p_agency,p_user,p_input,p_revision);
 if p_input->>'action'='generateReport' and not prior then insert into socialrush_ai.unified_credit_operations(user_id,scope,op_id,cycle,units,state) values(p_user,'agency:'||p_agency,eid,s.cycle,5,'completed');end if;
 return result||jsonb_build_object('unifiedCredits',socialrush_ai.unified_credits(p_user));
end $$;
-- All newly created functions are private invokers; existing ACLs unchanged.
do $$ declare f record;begin
 for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='socialrush_ai' and (p.proname like 'unified_%' or p.proname like '%_unified_%') loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f.sig);
  execute format('grant execute on function %s to service_role',f.sig);
 end loop;
end $$;
