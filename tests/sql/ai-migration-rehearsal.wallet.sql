-- Re-run an actual existing wallet RPC after additive migration or baseline restore.
\set ON_ERROR_STOP on
do $$ begin if current_database() not in ('ai_migration_rehearsal','ai_migration_baseline') then raise exception 'REHEARSAL_DATABASE_REQUIRED';end if;end $$;
begin;
insert into public.transactions(id,user_id,status,type,payment_method,amount,provider_payment_id) values
 ('00000000-0000-4000-8000-000000000015','00000000-0000-4000-8000-000000000001','pending','credit','manual_upi',20,'REHEARSAL123');
set local request.jwt.claims='{"role":"service_role"}';
select public.admin_review_manual_wallet_payment('00000000-0000-4000-8000-000000000015','approve','REHEARSAL123','Synthetic migration rehearsal receipt');
select public.assert_true(balance=200,'existing wallet approval still works') from public.profiles;
rollback;
select public.assert_true(balance=180,'wallet test transaction rolled back') from public.profiles;
