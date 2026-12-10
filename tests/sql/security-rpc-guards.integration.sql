\set ON_ERROR_STOP on
do $fixture$ begin if current_database()<>'security_rpc_fixture' then raise exception 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED';end if;end $fixture$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
grant usage on schema auth to anon,authenticated,service_role;
create function auth.jwt() returns jsonb language sql stable as $fn$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $fn$;
create function auth.uid() returns uuid language sql stable as $fn$ select nullif(auth.jwt()->>'sub','')::uuid $fn$;
create table public.profiles(id uuid primary key,balance numeric(14,2) not null,is_blocked boolean not null);
create table public.services(id bigint primary key,name text,platform text,status text,accepts_new_orders boolean,health_status text);
create table public.customer_clients(id uuid primary key,user_id uuid);
create table public.campaigns(id uuid primary key,user_id uuid,client_id uuid);
create table public.orders(id uuid primary key default gen_random_uuid(),user_id uuid,service_id bigint,service_name text,platform text,link text,quantity integer,unit_price numeric,charge numeric,status text,package_name text,client_request_id uuid,notes text,client_id uuid,campaign_id uuid,unique(user_id,client_request_id));
create table public.checkout_intents(id uuid primary key,user_id uuid,client_request_id text,service_code text,quantity integer,destination_link text,status text,expires_at timestamptz,service_id bigint,total_paise integer,currency text,client_id uuid,campaign_id uuid,notes text,order_id uuid,completed_at timestamptz,updated_at timestamptz);
create table public.transactions(id uuid primary key default gen_random_uuid(),user_id uuid,amount numeric not null,type text,status text,payment_method text,provider_order_id text,provider_payment_id text,description text,metadata jsonb);
insert into public.profiles values ('00000000-0000-4000-8000-000000000001',1000,false),('00000000-0000-4000-8000-000000000002',1000,true);
insert into public.services values (1,'Synthetic service','demo','active',true,'healthy');
insert into public.checkout_intents(id,user_id,client_request_id,service_code,quantity,destination_link,status,expires_at,service_id,total_paise,currency) values
('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000021','demo',100,'https://example.invalid/a','created',now()+interval '1 day',1,10000,'INR'),
('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000022','demo',100,'https://example.invalid/b','created',now()+interval '1 day',1,10000,'INR');
\ir security-rpc-baseline.fixture.sql
revoke all on function public.create_wallet_payment(numeric,text,text),public.checkout_custom_intent_with_wallet(uuid,text,text,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.create_wallet_payment(numeric,text,text),public.checkout_custom_intent_with_wallet(uuid,text,text,integer,text) to authenticated,service_role;
-- Capture ACLs before replacement; assert the patch does not grant wider access.
create temporary table baseline_acl as select oid,proowner,proacl,prosecdef,proconfig from pg_proc where oid in ('public.create_wallet_payment(numeric,text,text)'::regprocedure,'public.checkout_custom_intent_with_wallet(uuid,text,text,integer,text)'::regprocedure);
\ir ../../db/security-review/001_wallet_customer_rpc_guard.sql
do $test$ begin
 if exists(select 1 from baseline_acl a left join pg_proc p on p.oid=a.oid where p.oid is null or (p.proowner,p.proacl,p.prosecdef,p.proconfig) is distinct from (a.proowner,a.proacl,a.prosecdef,a.proconfig)) then raise exception 'ACL_OR_FUNCTION_CONFIG_CHANGED';end if;
end $test$;
set role authenticated;
-- Signed permanent account, blocked profile.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","is_anonymous":false}',false);
do $test$ begin
 begin perform public.create_wallet_payment(100,'upi','synthetic-blocked');raise exception 'unexpected success';exception when others then if sqlerrm<>'ACCOUNT_UNAVAILABLE' then raise;end if;end;
 begin perform public.checkout_custom_intent_with_wallet('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000022','demo',100,'https://example.invalid/b');raise exception 'unexpected success';exception when others then if sqlerrm<>'ACCOUNT_UNAVAILABLE' then raise;end if;end;
end $test$;
-- Anonymous and missing permanent claim: reject even with a valid profile.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","is_anonymous":true}',false);
do $test$ begin
 begin perform public.create_wallet_payment(100,'upi','synthetic-anon');raise exception 'unexpected success';exception when others then if sqlerrm<>'PERMANENT_ACCOUNT_REQUIRED' then raise;end if;end;
 begin perform public.checkout_custom_intent_with_wallet('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000021','demo',100,'https://example.invalid/a');raise exception 'unexpected success';exception when others then if sqlerrm<>'PERMANENT_ACCOUNT_REQUIRED' then raise;end if;end;
end $test$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001"}',false);
do $test$ begin
 begin perform public.create_wallet_payment(100,'upi','synthetic-missing-claim');raise exception 'unexpected success';exception when others then if sqlerrm<>'PERMANENT_ACCOUNT_REQUIRED' then raise;end if;end;
end $test$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000003","is_anonymous":false}',false);
do $test$ begin
 begin perform public.create_wallet_payment(100,'upi','synthetic-no-profile');raise exception 'unexpected success';exception when others then if sqlerrm<>'ACCOUNT_UNAVAILABLE' then raise;end if;end;
end $test$;
-- Active permanent customer; cross-owner, mismatched and NULL checkout data denied.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","is_anonymous":false}',false);
do $test$ begin
 begin perform public.checkout_custom_intent_with_wallet('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000022','demo',100,'https://example.invalid/b');raise exception 'unexpected success';exception when others then if sqlerrm<>'Checkout intent not found' then raise;end if;end;
 begin perform public.checkout_custom_intent_with_wallet('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000021',null,100,'https://example.invalid/a');raise exception 'unexpected success';exception when others then if sqlerrm<>'Checkout intent details mismatch' then raise;end if;end;
 begin perform public.checkout_custom_intent_with_wallet('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000021','demo',null,'https://example.invalid/a');raise exception 'unexpected success';exception when others then if sqlerrm<>'Checkout intent details mismatch' then raise;end if;end;
 begin perform public.checkout_custom_intent_with_wallet('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000021','demo',100,null);raise exception 'unexpected success';exception when others then if sqlerrm<>'Checkout intent details mismatch' then raise;end if;end;
 begin perform public.create_wallet_payment(null,'upi','synthetic-null');raise exception 'unexpected success';exception when others then if sqlerrm<>'Amount must be greater than 0 and at most 500000' then raise;end if;end;
end $test$;
reset role;
do $test$ begin
 if exists(select 1 from public.transactions) or exists(select 1 from public.orders) or exists(select 1 from public.profiles where balance<>1000) then raise exception 'DENIED_CALL_CHANGED_STATE';end if;
end $test$;
set role authenticated;
select public.create_wallet_payment(100,'upi','synthetic-valid');
do $test$ declare a jsonb; b jsonb;begin
 a:=public.checkout_custom_intent_with_wallet('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000021','demo',100,'https://example.invalid/a');
 b:=public.checkout_custom_intent_with_wallet('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000021','demo',100,'https://example.invalid/a');
 if a->>'id' is distinct from b->>'id' or a->>'duplicate'<>'false' or b->>'duplicate'<>'true' then raise exception 'REPLAY_FAILURE';end if;
end $test$;
reset role;
do $test$ begin
 if (select count(*) from public.orders)<>1 or (select count(*) from public.transactions where status='completed' and type='debit')<>1 or (select count(*) from public.transactions where status='pending' and type='credit')<>1 or (select balance from public.profiles where id='00000000-0000-4000-8000-000000000001')<>900 or (select balance from public.profiles where id='00000000-0000-4000-8000-000000000002')<>1000 then raise exception 'WALLET_INTEGRITY_FAILURE';end if;
 if has_function_privilege('anon','public.create_wallet_payment(numeric,text,text)','EXECUTE') or has_function_privilege('anon','public.checkout_custom_intent_with_wallet(uuid,text,text,integer,text)','EXECUTE') then raise exception 'ANON_EXECUTE_GRANTED';end if;
end $test$;
\echo PASS: exact source wallet RPC guards, anonymous and blocked rejection, ownership, NULL checks, ACL stability and wallet replay
\ir security-legacy-rpc-guards.integration.sql
\ir security-service-billing-refund.integration.sql
