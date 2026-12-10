\set ON_ERROR_STOP on
DO $guard$ BEGIN IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF; END $guard$;
CREATE TABLE public.checkout_intent_payments(id uuid PRIMARY KEY,checkout_intent_id uuid NOT NULL,user_id uuid NOT NULL,client_request_id text NOT NULL,provider_order_id text NOT NULL UNIQUE,provider_payment_id text UNIQUE,amount_paise bigint NOT NULL,currency text NOT NULL,status text NOT NULL,order_id uuid,completed_at timestamptz,updated_at timestamptz);
CREATE TABLE public.cashfree_checkout_intent_payments(id uuid PRIMARY KEY,checkout_intent_id uuid NOT NULL,user_id uuid NOT NULL,provider_order_id text NOT NULL UNIQUE,provider_payment_id text UNIQUE,order_total_paise bigint NOT NULL,required_top_up_paise bigint NOT NULL,status text NOT NULL,order_id uuid,completed_at timestamptz,updated_at timestamptz);
\ir security-direct-payment-baseline.fixture.sql
REVOKE ALL ON FUNCTION public.complete_checkout_intent_payment_system(uuid,text),public.settle_cashfree_checkout_intent_payment_system(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.complete_checkout_intent_payment_system(uuid,text),public.settle_cashfree_checkout_intent_payment_system(text,text) TO service_role;
\ir ../../db/security-review/006_direct_capture_review.sql
INSERT INTO public.profiles(id,balance,is_blocked) VALUES('00000000-0000-4000-8000-000000000009',1000,false);
INSERT INTO public.services(id,name,platform,status,accepts_new_orders,health_status,min,max,rate,code) VALUES(9,'Instagram Followers','instagram','active',true,'healthy',100,1000000,1000,'instagram-followers');
INSERT INTO public.checkout_intents(id,user_id,client_request_id,service_code,quantity,destination_link,status,expires_at,service_id,total_paise,currency) VALUES
('00000000-0000-4000-8000-000000000601','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000701','instagram-followers',100,'https://example.invalid/one','created',now()+interval '1 day',9,10000,'INR'),
('00000000-0000-4000-8000-000000000602','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000702','instagram-followers',100,'https://example.invalid/two','created',now()+interval '1 day',9,10000,'INR'),
('00000000-0000-4000-8000-000000000603','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000703','instagram-followers',100,'https://example.invalid/three','expired',now()-interval '1 day',9,10000,'INR');
INSERT INTO public.checkout_intent_payments(id,checkout_intent_id,user_id,client_request_id,provider_order_id,amount_paise,currency,status) VALUES
('00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000601','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000701','direct-rz-1',4000,'INR','created'),
('00000000-0000-4000-8000-000000000802','00000000-0000-4000-8000-000000000601','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000701','direct-rz-late',4000,'INR','created');
INSERT INTO public.cashfree_checkout_intent_payments(id,checkout_intent_id,user_id,provider_order_id,order_total_paise,required_top_up_paise,status) VALUES
('00000000-0000-4000-8000-000000000803','00000000-0000-4000-8000-000000000602','00000000-0000-4000-8000-000000000009','direct-cf-1',10000,4000,'pending'),
('00000000-0000-4000-8000-000000000804','00000000-0000-4000-8000-000000000603','00000000-0000-4000-8000-000000000009','direct-cf-late',10000,4000,'pending');
DO $test$ BEGIN
 IF has_function_privilege('service_role','public.complete_checkout_intent_payment_system(uuid,text)','EXECUTE') OR has_function_privilege('service_role','public.settle_cashfree_checkout_intent_payment_system(text,text)','EXECUTE') OR has_function_privilege('authenticated','billing_review.settle_direct_capture(text,text,text,bigint,text)','EXECUTE') OR NOT has_function_privilege('service_role','billing_review.settle_direct_capture(text,text,text,bigint,text)','EXECUTE') THEN RAISE EXCEPTION 'DIRECT_ACL_INVALID'; END IF;
END $test$;
SET ROLE service_role;
DO $test$ DECLARE a jsonb; b jsonb; BEGIN
 BEGIN PERFORM billing_review.settle_direct_capture('razorpay','direct-rz-1','direct-pay-rz',3999,'INR'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'DIRECT_PAYMENT_SNAPSHOT_MISMATCH' THEN RAISE; END IF; END;
 a:=billing_review.settle_direct_capture('razorpay','direct-rz-1','direct-pay-rz',4000,'INR');
 b:=billing_review.settle_direct_capture('razorpay','direct-rz-1','direct-pay-rz',4000,'INR');
 IF a->>'status'<>'settled' OR b->>'duplicate'<>'true' OR a->>'orderId' IS DISTINCT FROM b->>'orderId' THEN RAISE EXCEPTION 'DIRECT_RAZORPAY_REPLAY'; END IF;
 a:=billing_review.settle_direct_capture('cashfree','direct-cf-1','direct-pay-cf',4000,'INR');
 b:=billing_review.settle_direct_capture('cashfree','direct-cf-1','direct-pay-cf',4000,'INR');
 IF a->>'status'<>'settled' OR b->>'duplicate'<>'true' OR a->>'orderId' IS DISTINCT FROM b->>'orderId' THEN RAISE EXCEPTION 'DIRECT_CASHFREE_REPLAY'; END IF;
 a:=billing_review.settle_direct_capture('razorpay','direct-rz-late','direct-pay-rz-late',4000,'INR');
 b:=billing_review.settle_direct_capture('razorpay','direct-rz-late','direct-pay-rz-late',4000,'INR');
 IF a->>'status'<>'needs_review' OR b->>'duplicate'<>'true' OR a->>'receiptId' IS DISTINCT FROM b->>'receiptId' THEN RAISE EXCEPTION 'DIRECT_LATE_REPLAY'; END IF;
 a:=billing_review.settle_direct_capture('cashfree','direct-cf-late','direct-pay-cf-late',4000,'INR');
 IF a->>'status'<>'needs_review' THEN RAISE EXCEPTION 'DIRECT_EXPIRED_NOT_QUEUED'; END IF;
 BEGIN PERFORM billing_review.settle_direct_capture('razorpay','direct-rz-late','different-late-id',4000,'INR'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LATE_CAPTURE_CONFLICT' THEN RAISE; END IF; END;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000009')<>880 OR (SELECT count(*) FROM public.orders WHERE user_id='00000000-0000-4000-8000-000000000009')<>2 OR (SELECT count(*) FROM public.transactions WHERE user_id='00000000-0000-4000-8000-000000000009')<>4 OR (SELECT count(*) FROM billing_review.late_direct_captures WHERE user_id='00000000-0000-4000-8000-000000000009')<>2 OR (SELECT count(*) FROM billing_review.payment_claims WHERE user_id='00000000-0000-4000-8000-000000000009' AND domain='direct')<>4 THEN RAISE EXCEPTION 'DIRECT_CAPTURE_ACCOUNTING'; END IF;
END $test$;
\echo PASS: exact-source Razorpay and Cashfree settlement, duplicate evidence, durable late capture quarantine, shared payment claims
