-- REVIEW ONLY, disposable ai_credit_fixture. Not a hosted migration or wallet ledger.
create table socialrush_ai.mock_subscriptions (
 user_id uuid primary key references auth.users(id) on delete cascade,
 plan_id text not null default 'free' check(plan_id in ('free','creator','business','agency')),
 cycle integer not null default 0 check(cycle between 0 and 120),
 used integer not null default 0 check(used between 0 and case plan_id when 'free' then 10 when 'creator' then 150 when 'business' then 300 else 600 end),
 cancel_at_end boolean not null default false check(not cancel_at_end or plan_id<>'free'),
 status text not null default 'active' check(status in ('active','canceled','payment_failed')),
 revision integer not null default 0 check(revision between 0 and 200)
);
create table socialrush_ai.mock_subscription_events (
 user_id uuid not null references socialrush_ai.mock_subscriptions(user_id) on delete cascade,
 event_id text not null check(event_id ~ '^[A-Za-z0-9_-]{1,64}$'),
 revision integer not null check(revision between 1 and 200),
 input jsonb not null check(jsonb_typeof(input)='object' and octet_length(input::text)<=1024),
 charged_paise integer not null default 0 check(charged_paise=0),
 created_at timestamptz not null default clock_timestamp(),
 primary key(user_id,event_id), unique(user_id,revision)
);
alter table socialrush_ai.mock_subscriptions enable row level security;
alter table socialrush_ai.mock_subscription_events enable row level security;
revoke all on socialrush_ai.mock_subscriptions,socialrush_ai.mock_subscription_events from public,anon,authenticated,service_role;
grant select,insert,update on socialrush_ai.mock_subscriptions to service_role;
grant select,insert on socialrush_ai.mock_subscription_events to service_role;
create policy mock_subscription_service on socialrush_ai.mock_subscriptions for all to service_role using(true) with check(true);
create policy mock_subscription_event_service on socialrush_ai.mock_subscription_events for all to service_role using(true) with check(true);
create function socialrush_ai.read_mock_subscription(p_user uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('planId',s.plan_id,'cycle',s.cycle,'used',s.used,'cancelAtEnd',s.cancel_at_end,'status',s.status,'revision',s.revision,
 'inputs',coalesce((select jsonb_agg(e.input order by e.revision) from socialrush_ai.mock_subscription_events e where e.user_id=s.user_id),'[]'::jsonb))
 from socialrush_ai.mock_subscriptions s where s.user_id=p_user
$$;
create function socialrush_ai.apply_mock_subscription(p_user uuid,p_input jsonb,p_revision integer) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare s socialrush_ai.mock_subscriptions%rowtype; v_action text; v_id text; v_target text; v_outcome text; v_tool text; v_prior jsonb; v_limit integer; v_cost integer; v_rank integer; v_target_rank integer;
begin
 if p_user is null or p_revision is null or p_revision<0 or p_revision>200 or p_input is null or jsonb_typeof(p_input)<>'object' or octet_length(p_input::text)>1024 then raise exception 'INVALID_EVENT'; end if;
 v_id:=p_input->>'eventId'; v_action:=p_input->>'action'; v_target:=p_input->>'planId'; v_outcome:=p_input->>'outcome'; v_tool:=p_input->>'tool';
 if v_id is null or jsonb_typeof(p_input->'eventId')<>'string' or v_id !~ '^[A-Za-z0-9_-]{1,64}$' or v_action is null or v_action not in ('checkout','renew','cancel','resume','consume') then raise exception 'INVALID_EVENT'; end if;
 if p_input - (case v_action when 'checkout' then array['eventId','action','planId','outcome'] when 'renew' then array['eventId','action','outcome'] when 'consume' then array['eventId','action','tool'] else array['eventId','action'] end) <> '{}'::jsonb then raise exception 'INVALID_EVENT'; end if;
 if v_action='checkout' and (v_target is null or v_target not in ('creator','business','agency')) then raise exception 'INVALID_PLAN'; end if;
 if v_action in ('checkout','renew') and (v_outcome is null or v_outcome not in ('success','failed')) then raise exception 'INVALID_OUTCOME'; end if;
 if v_action='consume' and (v_tool is null or v_tool not in ('caption','bio','reel-script','content-calendar','growth-plan')) then raise exception 'INVALID_TOOL'; end if;
 insert into socialrush_ai.mock_subscriptions(user_id) values(p_user) on conflict do nothing;
 select * into s from socialrush_ai.mock_subscriptions where user_id=p_user for update;
 select input into v_prior from socialrush_ai.mock_subscription_events where user_id=p_user and event_id=v_id;
 if found then
  if v_prior is distinct from p_input then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
  return socialrush_ai.read_mock_subscription(p_user);
 end if;
 if s.revision<>p_revision then raise exception 'SUBSCRIPTION_CONFLICT'; end if;
 if s.revision>=200 then raise exception 'FIXTURE_EVENT_LIMIT'; end if;
 v_rank:=case s.plan_id when 'free' then 0 when 'creator' then 1 when 'business' then 2 else 3 end;
 v_limit:=case s.plan_id when 'free' then 10 when 'creator' then 150 when 'business' then 300 else 600 end;
 if v_action='checkout' then
  v_target_rank:=case v_target when 'creator' then 1 when 'business' then 2 else 3 end;
  if v_target_rank<=v_rank then raise exception 'UPGRADE_ONLY'; end if;
  if v_outcome='success' then s.plan_id:=v_target;s.cancel_at_end:=false;s.status:='active';end if;
 elsif v_action='cancel' then
  if s.plan_id='free' or s.cancel_at_end then raise exception 'CANCEL_NOT_AVAILABLE';end if;
  s.cancel_at_end:=true;
 elsif v_action='resume' then
  if s.plan_id='free' or not s.cancel_at_end then raise exception 'RESUME_NOT_AVAILABLE';end if;
  s.cancel_at_end:=false;
 elsif v_action='renew' then
  if s.cycle>=120 then raise exception 'FIXTURE_CYCLE_LIMIT';end if;
  s.cycle:=s.cycle+1;s.used:=0;
  if s.plan_id='free' then
   if v_outcome<>'success' then raise exception 'INVALID_FREE_RENEWAL';end if;
   s.status:='active';
  elsif s.cancel_at_end then s.plan_id:='free';s.status:='canceled';
  elsif v_outcome='failed' then s.plan_id:='free';s.status:='payment_failed';
  else s.status:='active';end if;
  s.cancel_at_end:=false;
 else
  if (v_tool in ('reel-script','content-calendar') and v_rank<1) or (v_tool='growth-plan' and v_rank<2) then raise exception 'FEATURE_NOT_ENTITLED';end if;
  v_cost:=case v_tool when 'caption' then 1 when 'bio' then 1 when 'reel-script' then 2 when 'content-calendar' then 5 else 10 end;
  if s.used+v_cost>v_limit then raise exception 'INSUFFICIENT_CREDITS';end if;
  s.used:=s.used+v_cost;
 end if;
 s.revision:=s.revision+1;
 update socialrush_ai.mock_subscriptions set plan_id=s.plan_id,cycle=s.cycle,used=s.used,cancel_at_end=s.cancel_at_end,status=s.status,revision=s.revision where user_id=p_user;
 insert into socialrush_ai.mock_subscription_events(user_id,event_id,revision,input) values(p_user,v_id,s.revision,p_input);
 return socialrush_ai.read_mock_subscription(p_user);
end $$;
revoke all on function socialrush_ai.read_mock_subscription(uuid),socialrush_ai.apply_mock_subscription(uuid,jsonb,integer) from public,anon,authenticated,service_role;
grant execute on function socialrush_ai.read_mock_subscription(uuid),socialrush_ai.apply_mock_subscription(uuid,jsonb,integer) to service_role;
