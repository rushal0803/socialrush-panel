-- Review only. Disposable PostgreSQL fixture; no hosted migration.
create table socialrush_ai.mock_agencies(
 id text primary key check(id ~ '^[A-Za-z0-9_-]{1,64}$'),
 plan_id text not null check(plan_id in ('agency','business')),
 credits_used integer not null default 0 check(credits_used between 0 and 600),
 revision integer not null default 0 check(revision between 0 and 200)
);
create table socialrush_ai.mock_agency_members(
 agency_id text not null references socialrush_ai.mock_agencies(id) on delete cascade,
 user_id uuid not null references auth.users(id),
 name text not null check(char_length(name) between 1 and 80),
 role text not null check(role in ('owner','manager','analyst')),
 primary key(agency_id,user_id)
);
create unique index mock_agency_one_owner on socialrush_ai.mock_agency_members(agency_id) where role='owner';
create table socialrush_ai.mock_agency_clients(
 agency_id text not null references socialrush_ai.mock_agencies(id) on delete cascade,
 id text not null check(id ~ '^[A-Za-z0-9_-]{1,64}$'),
 name text not null check(char_length(btrim(name)) between 1 and 80),
 platform text not null check(platform in ('Instagram','Facebook','LinkedIn','YouTube','X')),
 goal text not null check(char_length(btrim(goal)) between 1 and 100),
 archived boolean not null default false,
 reach integer not null default 0 check(reach between 0 and 100000000),
 previous_reach integer not null default 0 check(previous_reach between 0 and 100000000),
 interactions integer not null default 0 check(interactions between 0 and 100000000),
 leads integer not null default 0 check(leads between 0 and 100000000),
 primary key(agency_id,id)
);
create table socialrush_ai.mock_agency_events(
 agency_id text not null references socialrush_ai.mock_agencies(id) on delete cascade,
 event_id text not null check(event_id ~ '^[A-Za-z0-9_-]{1,64}$'),
 revision integer not null check(revision between 1 and 200),
 actor_id uuid not null,
 input jsonb not null check(jsonb_typeof(input)='object' and octet_length(input::text)<=2048),
 primary key(agency_id,event_id),unique(agency_id,revision),
 foreign key(agency_id,actor_id) references socialrush_ai.mock_agency_members(agency_id,user_id)
);
create table socialrush_ai.mock_agency_reports(
 agency_id text not null,
 event_id text not null,
 client_id text not null,
 metrics jsonb not null check(jsonb_typeof(metrics)='object' and octet_length(metrics::text)<=1024),
 credits integer not null default 5 check(credits=5),
 primary key(agency_id,event_id),
 foreign key(agency_id,event_id) references socialrush_ai.mock_agency_events(agency_id,event_id),
 foreign key(agency_id,client_id) references socialrush_ai.mock_agency_clients(agency_id,id)
);
do $$
declare t text;
begin
 foreach t in array array['mock_agencies','mock_agency_members','mock_agency_clients','mock_agency_events','mock_agency_reports'] loop
  execute format('alter table socialrush_ai.%I enable row level security',t);
  execute format('revoke all on socialrush_ai.%I from public,anon,authenticated,service_role',t);
  execute format('create policy fixture_service on socialrush_ai.%I for all to service_role using(true) with check(true)',t);
 end loop;
end $$;
grant select,update on socialrush_ai.mock_agencies,socialrush_ai.mock_agency_members to service_role;
grant select,insert,update on socialrush_ai.mock_agency_clients to service_role;
grant select,insert on socialrush_ai.mock_agency_events,socialrush_ai.mock_agency_reports to service_role;
create function socialrush_ai.read_mock_agency(p_agency text,p_actor uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare a socialrush_ai.mock_agencies%rowtype; r text;
begin
 select m.role into r from socialrush_ai.mock_agency_members m where m.agency_id=p_agency and m.user_id=p_actor;
 if not found then raise exception 'ACCESS_DENIED';end if;
 select * into a from socialrush_ai.mock_agencies where id=p_agency;
 if a.plan_id<>'agency' then raise exception 'AGENCY_ENTITLEMENT_REQUIRED';end if;
 return jsonb_build_object('agencyId',a.id,'planId',a.plan_id,'creditsUsed',a.credits_used,'revision',a.revision,
 'members',(select jsonb_agg(jsonb_build_object('id',m.user_id::text,'name',m.name,'role',m.role) order by case m.role when 'owner' then 0 when 'manager' then 1 else 2 end,m.name) from socialrush_ai.mock_agency_members m where m.agency_id=p_agency),
 'clients',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'platform',c.platform,'goal',c.goal,'archived',c.archived,'metrics',jsonb_build_object('reach',c.reach,'previousReach',c.previous_reach,'interactions',c.interactions,'leads',c.leads)) order by c.id) from socialrush_ai.mock_agency_clients c where c.agency_id=p_agency),'[]'::jsonb),
 'events',coalesce((select jsonb_agg(jsonb_build_object('id',e.event_id,'action',e.input->>'action','clientId',e.input->>'clientId') order by e.revision) from socialrush_ai.mock_agency_events e where e.agency_id=p_agency),'[]'::jsonb),
 'reports',coalesce((select jsonb_agg(jsonb_build_object('eventId',rr.event_id,'clientId',rr.client_id,'metrics',rr.metrics,'credits',rr.credits) order by e.revision) from socialrush_ai.mock_agency_reports rr join socialrush_ai.mock_agency_events e using(agency_id,event_id) where rr.agency_id=p_agency),'[]'::jsonb));
end $$;
create function socialrush_ai.apply_mock_agency(p_agency text,p_actor uuid,p_input jsonb,p_revision integer) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare a socialrush_ai.mock_agencies%rowtype; c socialrush_ai.mock_agency_clients%rowtype; prior socialrush_ai.mock_agency_events%rowtype; r text; act text; eid text; cid text; target text; desired text; nm text; pl text; gl text; archived_value boolean;
begin
 if p_input is null or jsonb_typeof(p_input)<>'object' or octet_length(p_input::text)>2048 or p_revision is null or p_revision not between 0 and 200 then raise exception 'INVALID_EVENT';end if;
 -- Lock tenant before membership and mutation, so role changes serialize with report writes.
 select * into a from socialrush_ai.mock_agencies where id=p_agency for update;
 if not found then raise exception 'ACCESS_DENIED';end if;
 select role into r from socialrush_ai.mock_agency_members where agency_id=p_agency and user_id=p_actor;
 if not found then raise exception 'ACCESS_DENIED';end if;
 if a.plan_id<>'agency' then raise exception 'AGENCY_ENTITLEMENT_REQUIRED';end if;
 act:=p_input->>'action';eid:=p_input->>'eventId';cid:=p_input->>'clientId';
 if eid is null or jsonb_typeof(p_input->'eventId')<>'string' or eid !~ '^[A-Za-z0-9_-]{1,64}$' or act is null or act not in ('addClient','archiveClient','restoreClient','generateReport','setRole') then raise exception 'INVALID_EVENT';end if;
 if p_input - (case act when 'addClient' then array['eventId','action','clientId','name','platform','goal'] when 'setRole' then array['eventId','action','memberId','role'] else array['eventId','action','clientId'] end)<>'{}'::jsonb then raise exception 'INVALID_EVENT';end if;
 if r='analyst' or (act='setRole' and r<>'owner') then raise exception 'ROLE_FORBIDDEN';end if;
 select * into prior from socialrush_ai.mock_agency_events where agency_id=p_agency and event_id=eid;
 if found then
  if prior.actor_id is distinct from p_actor or prior.input is distinct from p_input then raise exception 'IDEMPOTENCY_CONFLICT';end if;
  return socialrush_ai.read_mock_agency(p_agency,p_actor);
 end if;
 if a.revision<>p_revision then raise exception 'AGENCY_CONFLICT';end if;
 if a.revision>=200 then raise exception 'EVENT_LIMIT';end if;
 if act='setRole' then
  target:=p_input->>'memberId';desired:=p_input->>'role';
  if target is null or target !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or desired is null or desired not in ('manager','analyst') then raise exception 'INVALID_ROLE';end if;
  update socialrush_ai.mock_agency_members set role=desired where agency_id=p_agency and user_id=target::uuid and role<>'owner';
  if not found then raise exception 'OWNER_PROTECTED';end if;
 else
  if cid is null or jsonb_typeof(p_input->'clientId')<>'string' or cid !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'INVALID_CLIENT';end if;
  select * into c from socialrush_ai.mock_agency_clients where agency_id=p_agency and id=cid;
  if act='addClient' then
   if found or (select count(*) from socialrush_ai.mock_agency_clients where agency_id=p_agency)>=25 then raise exception 'CLIENT_LIMIT_OR_DUPLICATE';end if;
   nm:=btrim(p_input->>'name');pl:=p_input->>'platform';gl:=btrim(p_input->>'goal');
   if nm is null or char_length(nm) not between 1 and 80 or gl is null or char_length(gl) not between 1 and 100 or pl is null or pl not in ('Instagram','Facebook','LinkedIn','YouTube','X') or jsonb_typeof(p_input->'name')<>'string' or jsonb_typeof(p_input->'goal')<>'string' then raise exception 'INVALID_CLIENT';end if;
   insert into socialrush_ai.mock_agency_clients(agency_id,id,name,platform,goal) values(p_agency,cid,nm,pl,gl);
  else
   if not found then raise exception 'CLIENT_NOT_FOUND';end if;
   if act='generateReport' then
    if c.archived then raise exception 'CLIENT_ARCHIVED';end if;
    if a.credits_used+5>600 then raise exception 'INSUFFICIENT_CREDITS';end if;
    a.credits_used:=a.credits_used+5;
   else
    archived_value:=act='archiveClient';
    if c.archived=archived_value then raise exception 'CLIENT_STATE_CONFLICT';end if;
    update socialrush_ai.mock_agency_clients set archived=archived_value where agency_id=p_agency and id=cid;
   end if;
  end if;
 end if;
 a.revision:=a.revision+1;
 update socialrush_ai.mock_agencies set credits_used=a.credits_used,revision=a.revision where id=p_agency;
 insert into socialrush_ai.mock_agency_events(agency_id,event_id,revision,actor_id,input) values(p_agency,eid,a.revision,p_actor,p_input);
 if act='generateReport' then
  insert into socialrush_ai.mock_agency_reports(agency_id,event_id,client_id,metrics) values(p_agency,eid,cid,jsonb_build_object('reach',c.reach,'previousReach',c.previous_reach,'interactions',c.interactions,'leads',c.leads));
 end if;
 return socialrush_ai.read_mock_agency(p_agency,p_actor);
end $$;
revoke all on function socialrush_ai.read_mock_agency(text,uuid),socialrush_ai.apply_mock_agency(text,uuid,jsonb,integer) from public,anon,authenticated,service_role;
grant execute on function socialrush_ai.read_mock_agency(text,uuid),socialrush_ai.apply_mock_agency(text,uuid,jsonb,integer) to service_role;
