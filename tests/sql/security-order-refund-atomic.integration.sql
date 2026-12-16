\set ON_ERROR_STOP on
-- Isolated fixture only: deliberately narrow fully-wallet-paid, unfulfilled cancellation.
-- Not a production migration and not a replacement for external-provider reconciliation.
BEGIN;
DO $guard$ BEGIN IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF; END $guard$;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS provider_order_id text;
CREATE FUNCTION public.admin_cancel_wallet_order_atomic(p_order uuid,p_expected_status text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE o public.orders%rowtype; d public.transactions%rowtype; r public.transactions%rowtype; n integer;
BEGIN
 IF coalesce(auth.jwt()->>'role','')<>'service_role' THEN RAISE EXCEPTION 'SERVICE_ROLE_REQUIRED'; END IF;
 IF p_order IS NULL OR p_expected_status IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'REFUND_REQUEST_INVALID'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=p_order FOR UPDATE;
 IF NOT FOUND OR o.user_id IS NULL OR o.payment_status IS DISTINCT FROM 'paid' OR o.provider_order_id IS NOT NULL OR o.charge IS NULL OR o.charge::text IN ('NaN','Infinity','-Infinity') OR o.charge<=0 OR o.charge<>round(o.charge,2) THEN RAISE EXCEPTION 'REFUND_ORDER_UNVERIFIED'; END IF;
 SELECT count(*) INTO n FROM public.transactions WHERE metadata->>'order_id'=o.id::text AND type='debit';
 IF n<>1 THEN RAISE EXCEPTION 'REFUND_DEBIT_UNVERIFIED'; END IF;
 SELECT * INTO d FROM public.transactions WHERE metadata->>'order_id'=o.id::text AND type='debit' FOR UPDATE;
 IF d.user_id IS DISTINCT FROM o.user_id OR d.status IS DISTINCT FROM 'completed' OR d.payment_method IS DISTINCT FROM 'wallet' OR d.amount IS DISTINCT FROM o.charge THEN RAISE EXCEPTION 'REFUND_DEBIT_UNVERIFIED'; END IF;
 SELECT count(*) INTO n FROM public.transactions WHERE type='refund' AND (metadata->>'order_id'=o.id::text OR description ILIKE '%'||o.id::text||'%');
 IF n>0 THEN
   IF n<>1 OR o.status IS DISTINCT FROM 'refunded' THEN RAISE EXCEPTION 'REFUND_LEDGER_CONFLICT'; END IF;
   SELECT * INTO r FROM public.transactions WHERE type='refund' AND (metadata->>'order_id'=o.id::text OR description ILIKE '%'||o.id::text||'%') FOR UPDATE;
   IF r.user_id IS DISTINCT FROM o.user_id OR r.amount IS DISTINCT FROM o.charge OR r.status IS DISTINCT FROM 'completed' OR r.payment_method IS DISTINCT FROM 'wallet' OR r.metadata->>'refund_kind' IS DISTINCT FROM 'atomic_wallet_cancellation' OR r.metadata->>'debit_id' IS DISTINCT FROM d.id::text THEN RAISE EXCEPTION 'REFUND_LEDGER_CONFLICT'; END IF;
   RETURN jsonb_build_object('duplicate',true,'refund_id',r.id,'amount',r.amount);
 END IF;
 IF o.status IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'REFUND_ORDER_NOT_PENDING'; END IF;
 UPDATE public.profiles SET balance=balance+o.charge WHERE id=o.user_id AND is_blocked IS FALSE AND balance>=0 AND balance::text NOT IN ('NaN','Infinity','-Infinity');
 IF NOT FOUND THEN RAISE EXCEPTION 'REFUND_PROFILE_UNAVAILABLE'; END IF;
 INSERT INTO public.transactions(user_id,amount,type,status,payment_method,description,metadata)
 VALUES(o.user_id,o.charge,'refund','completed','wallet','Atomic wallet cancellation '||o.id,jsonb_build_object('order_id',o.id,'refund_kind','atomic_wallet_cancellation','debit_id',d.id))
 RETURNING * INTO r;
 UPDATE public.orders SET status='refunded' WHERE id=o.id;
 RETURN jsonb_build_object('duplicate',false,'refund_id',r.id,'amount',r.amount);
END $fn$;
REVOKE ALL ON FUNCTION public.admin_cancel_wallet_order_atomic(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_cancel_wallet_order_atomic(uuid,text) TO service_role;
DO $test$ BEGIN
 IF has_function_privilege('authenticated','public.admin_cancel_wallet_order_atomic(uuid,text)','EXECUTE') OR has_function_privilege('anon','public.admin_cancel_wallet_order_atomic(uuid,text)','EXECUTE') OR NOT has_function_privilege('service_role','public.admin_cancel_wallet_order_atomic(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'REFUND_ACL'; END IF;
END $test$;
INSERT INTO public.profiles(id,balance,is_blocked,role) VALUES('00000000-0000-4000-8000-000000000071',100,false,'user');
INSERT INTO public.orders(id,user_id,status,payment_status,charge) VALUES
('00000000-0000-4000-8000-000000000971','00000000-0000-4000-8000-000000000071','pending','paid',50),
('00000000-0000-4000-8000-000000000972','00000000-0000-4000-8000-000000000071','pending','verification_pending',50),
('00000000-0000-4000-8000-000000000973','00000000-0000-4000-8000-000000000071','pending','paid',50);
INSERT INTO public.transactions(user_id,amount,type,status,payment_method,metadata) VALUES
('00000000-0000-4000-8000-000000000071',50,'debit','completed','wallet','{"order_id":"00000000-0000-4000-8000-000000000971"}'),
('00000000-0000-4000-8000-000000000071',20,'debit','completed','wallet','{"order_id":"00000000-0000-4000-8000-000000000973"}');
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
DO $test$ DECLARE a jsonb; b jsonb; BEGIN
 BEGIN PERFORM public.admin_cancel_wallet_order_atomic('00000000-0000-4000-8000-000000000972','pending'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REFUND_ORDER_UNVERIFIED' THEN RAISE; END IF; END;
 BEGIN PERFORM public.admin_cancel_wallet_order_atomic('00000000-0000-4000-8000-000000000973','pending'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REFUND_DEBIT_UNVERIFIED' THEN RAISE; END IF; END;
 a:=public.admin_cancel_wallet_order_atomic('00000000-0000-4000-8000-000000000971','pending');
 b:=public.admin_cancel_wallet_order_atomic('00000000-0000-4000-8000-000000000971','pending');
 IF a->>'duplicate' IS DISTINCT FROM 'false' OR b->>'duplicate' IS DISTINCT FROM 'true' OR a->>'refund_id' IS DISTINCT FROM b->>'refund_id' THEN RAISE EXCEPTION 'REFUND_REPLAY_INVALID'; END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000071') IS DISTINCT FROM 150::numeric
 OR (SELECT count(*) FROM public.transactions WHERE user_id='00000000-0000-4000-8000-000000000071' AND type='refund')<>1
 OR (SELECT status FROM public.orders WHERE id='00000000-0000-4000-8000-000000000971') IS DISTINCT FROM 'refunded'
 THEN RAISE EXCEPTION 'REFUND_ACCOUNTING_FAILED'; END IF;
END $test$;
ROLLBACK;
\echo PASS: atomic wallet-only cancellation, unpaid and partial debit denial, replay and rollback
