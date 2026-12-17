\set ON_ERROR_STOP on
DO $guard$ BEGIN IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF; END $guard$;
ALTER TABLE public.services ADD COLUMN is_active boolean NOT NULL DEFAULT true;
ALTER TABLE public.orders ADD COLUMN payment_status text, ADD COLUMN public_order_id text DEFAULT 'SYNTHETIC', ADD COLUMN customer_note text;
ALTER TABLE public.checkout_intents ADD COLUMN package_name text;
\ir security-manual-checkout-baseline.fixture.sql
REVOKE ALL ON FUNCTION public.submit_manual_payment_order_atomic(uuid,uuid,uuid,text,text,text,numeric) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.submit_manual_payment_order_atomic(uuid,uuid,uuid,text,text,text,numeric) TO service_role;
CREATE TEMP TABLE manual_acl AS SELECT oid,proowner,proacl,prosecdef,proconfig FROM pg_proc WHERE oid='public.submit_manual_payment_order_atomic(uuid,uuid,uuid,text,text,text,numeric)'::regprocedure;
\ir ../../db/security-review/007_manual_checkout_guard.sql
DO $test$ BEGIN
 IF EXISTS(SELECT 1 FROM manual_acl a LEFT JOIN pg_proc p ON p.oid=a.oid WHERE p.oid IS NULL OR (p.proowner,p.proacl,p.prosecdef,p.proconfig) IS DISTINCT FROM (a.proowner,a.proacl,a.prosecdef,a.proconfig)) THEN RAISE EXCEPTION 'MANUAL_ACL_CHANGED'; END IF;
END $test$;
INSERT INTO public.profiles(id,balance,is_blocked) VALUES('00000000-0000-4000-8000-000000000010',40,false),('00000000-0000-4000-8000-000000000011',40,true);
INSERT INTO public.checkout_intents(id,user_id,client_request_id,service_code,quantity,destination_link,status,expires_at,service_id,total_paise,currency) VALUES
('00000000-0000-4000-8000-000000000611','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000711','instagram-followers',100,'https://example.invalid/manual','created',now()+interval '1 day',9,10000,'INR'),
('00000000-0000-4000-8000-000000000612','00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000712','instagram-followers',100,'https://example.invalid/manual','created',now()+interval '1 day',9,10000,'INR'),
('00000000-0000-4000-8000-000000000613','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000713','instagram-followers',100,'https://example.invalid/manual','created',now()+interval '1 day',9,10000,'INR');
SET ROLE service_role;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',false);
DO $test$ DECLARE u uuid:='00000000-0000-4000-8000-000000000010'; i uuid:='00000000-0000-4000-8000-000000000611'; req uuid:='00000000-0000-4000-8000-000000000711'; a jsonb; b jsonb; BEGIN
 BEGIN PERFORM public.submit_manual_payment_order_atomic(u,i,req,'SR-REVIEW001',NULL,'UTRREVIEW001',40); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Unsupported payment method' THEN RAISE; END IF; END;
 BEGIN PERFORM public.submit_manual_payment_order_atomic(u,i,req,'SR-REVIEW001','upi','UTRREVIEW001','NaN'::numeric); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Invalid expected wallet amount' THEN RAISE; END IF; END;
 BEGIN PERFORM public.submit_manual_payment_order_atomic('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000612','00000000-0000-4000-8000-000000000712','SR-REVIEW002','upi','UTRREVIEW002',40); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Account blocked' THEN RAISE; END IF; END;
 BEGIN PERFORM public.submit_manual_payment_order_atomic('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000613','00000000-0000-4000-8000-000000000713','SR-REVIEW003','upi','UTRREVIEW003',40); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Account unavailable' THEN RAISE; END IF; END;
 a:=public.submit_manual_payment_order_atomic(u,i,req,'SR-REVIEW001','upi','UTRREVIEW001',40);
 b:=public.submit_manual_payment_order_atomic(u,i,req,'SR-REVIEW001','upi','UTRREVIEW001',40);
 IF a->>'duplicate'<>'false' OR b->>'duplicate'<>'true' OR a->>'id' IS DISTINCT FROM b->>'id' OR (a->>'wallet_applied')::numeric<>40 OR (a->>'remaining')::numeric<>60 THEN RAISE EXCEPTION 'MANUAL_REPLAY_INVALID'; END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000010')<>0 OR (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000011')<>40 OR (SELECT count(*) FROM public.orders WHERE user_id='00000000-0000-4000-8000-000000000010' AND payment_status='verification_pending')<>1 OR (SELECT count(*) FROM public.transactions WHERE user_id='00000000-0000-4000-8000-000000000010' AND type='debit' AND amount=40)<>1 THEN RAISE EXCEPTION 'MANUAL_ACCOUNTING_INVALID'; END IF;
END $test$;
\echo PASS: exact-source manual checkout, account availability under lock, finite amounts, method validation and replay
