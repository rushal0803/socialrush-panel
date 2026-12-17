-- REVIEW ONLY: disposable fixture, after 001–003. No credit or billing changes.
create table socialrush_ai.growth_workspaces (
 user_id uuid primary key references auth.users(id) on delete cascade,
 active_plan_id text
);
create table socialrush_ai.growth_plans (
 user_id uuid not null references socialrush_ai.growth_workspaces(user_id) on delete cascade,
 plan_id text not null check(plan_id ~ '^[A-Za-z0-9_-]{1,64}$'),
 profile jsonb not null check(jsonb_typeof(profile)='object' and octet_length(profile::text)<=4096),
 plan jsonb not null check(jsonb_typeof(plan)='object' and octet_length(plan::text)<=32768),
 done integer[] not null default '{}' check(cardinality(done)<=30),
 revision integer not null default 0 check(revision>=0),
 created_at timestamptz not null default clock_timestamp(),
 primary key(user_id,plan_id)
);
alter table socialrush_ai.growth_workspaces enable row level security;
alter table socialrush_ai.growth_plans enable row level security;
revoke all on socialrush_ai.growth_workspaces,socialrush_ai.growth_plans from public,anon,authenticated,service_role;
grant select,insert,update on socialrush_ai.growth_workspaces,socialrush_ai.growth_plans to service_role;
create policy growth_workspace_service on socialrush_ai.growth_workspaces for all to service_role using(true) with check(true);
create policy growth_plan_service on socialrush_ai.growth_plans for all to service_role using(true) with check(true);
create function socialrush_ai.read_growth_workspace(p_user uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('planId',p.plan_id,'profile',p.profile,'plan',p.plan,'done',p.done,'revision',p.revision)
 from socialrush_ai.growth_workspaces w join socialrush_ai.growth_plans p on p.user_id=w.user_id and p.plan_id=w.active_plan_id where w.user_id=p_user
$$;
create function socialrush_ai.save_growth_plan(p_user uuid,p_id text,p_profile jsonb,p_plan jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare v_existing jsonb; v_count integer;
begin
 if p_user is null or p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,64}$' or p_profile is null or p_plan is null then raise exception 'INVALID_GROWTH_PLAN'; end if;
 insert into socialrush_ai.growth_workspaces(user_id) values(p_user) on conflict do nothing;
 perform 1 from socialrush_ai.growth_workspaces where user_id=p_user for update;
 select profile into v_existing from socialrush_ai.growth_plans where user_id=p_user and plan_id=p_id;
 if found then
   if v_existing is distinct from p_profile then raise exception 'GROWTH_PLAN_CONFLICT'; end if;
   -- Replay returns current workspace; does not reactivate an older plan.
   return socialrush_ai.read_growth_workspace(p_user);
 end if;
 select count(*) into v_count from socialrush_ai.growth_plans where user_id=p_user;
 if v_count>=30 then raise exception 'GROWTH_PLAN_LIMIT'; end if;
 insert into socialrush_ai.growth_plans(user_id,plan_id,profile,plan) values(p_user,p_id,p_profile,p_plan);
 update socialrush_ai.growth_workspaces set active_plan_id=p_id where user_id=p_user;
 return socialrush_ai.read_growth_workspace(p_user);
end $$;
create function socialrush_ai.set_growth_task(p_user uuid,p_id text,p_day integer,p_done boolean,p_revision integer) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare v_active text; v_done integer[]; v_revision integer;
begin
 if p_user is null or p_id is null or p_day is null or p_day not between 1 and 30 or p_done is null or p_revision is null or p_revision<0 then raise exception 'INVALID_GROWTH_TASK'; end if;
 select active_plan_id into v_active from socialrush_ai.growth_workspaces where user_id=p_user for update;
 if not found or v_active is distinct from p_id then raise exception 'GROWTH_PLAN_STALE'; end if;
 select done,revision into v_done,v_revision from socialrush_ai.growth_plans where user_id=p_user and plan_id=p_id for update;
 if not found then raise exception 'GROWTH_PLAN_STALE'; end if;
 if (p_day=any(v_done))=p_done then return socialrush_ai.read_growth_workspace(p_user); end if;
 if p_revision<>v_revision then raise exception 'GROWTH_TASK_CONFLICT'; end if;
 if p_done then v_done:=array_append(v_done,p_day); else v_done:=array_remove(v_done,p_day); end if;
 update socialrush_ai.growth_plans set done=v_done,revision=revision+1 where user_id=p_user and plan_id=p_id;
 return socialrush_ai.read_growth_workspace(p_user);
end $$;
revoke all on function socialrush_ai.read_growth_workspace(uuid),socialrush_ai.save_growth_plan(uuid,text,jsonb,jsonb),socialrush_ai.set_growth_task(uuid,text,integer,boolean,integer) from public,anon,authenticated,service_role;
grant execute on function socialrush_ai.read_growth_workspace(uuid),socialrush_ai.save_growth_plan(uuid,text,jsonb,jsonb),socialrush_ai.set_growth_task(uuid,text,integer,boolean,integer) to service_role;
