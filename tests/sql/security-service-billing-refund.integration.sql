\set ON_ERROR_STOP on
DO $fixture$ BEGIN IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF; END $fixture$;
ALTER TABLE public.transactions ADD COLUMN provider_refund_id text;
CREATE UNIQUE INDEX review_provider_order_unique ON public.transactions(provider_order_id) WHERE provider_order_id IS NOT NULL;
CREATE UNIQUE INDEX review_provider_payment_unique ON public.transactions(provider_payment_id) WHERE provider_payment_id IS NOT NULL;
\ir security-service-wallet-baseline.fixture.sql
REVOKE ALL ON FUNCTION public.credit_wallet_payment_system(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.credit_wallet_payment_system(text,text) TO service_role;
CREATE TEMP TABLE service_wallet_acl AS SELECT oid,proowner,proacl,prosecdef,proconfig FROM pg_proc WHERE oid='public.credit_wallet_payment_system(text,text)'::regprocedure;
\ir ../../db/security-review/004_service_settlement_billing_refund.sql
DO $test$ BEGIN
 IF EXISTS(SELECT 1 FROM service_wallet_acl a LEFT JOIN pg_proc p ON a.oid=p.oid WHERE p.oid IS NULL OR (p.proowner,p.proacl,p.prosecdef,p.proconfig) IS DISTINCT FROM (a.proowner,a.proacl,a.prosecdef,a.proconfig)) THEN RAISE EXCEPTION 'WALLET_ACL_CHANGED'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='billing_review' AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR NOT has_function_privilege('service_role',p.oid,'EXECUTE'))) THEN RAISE EXCEPTION 'BILLING_ACL_INVALID'; END IF;
END $test$;
INSERT INTO public.profiles(id,balance,is_blocked) VALUES('00000000-0000-4000-8000-000000000007',1000,false);
INSERT INTO public.transactions(id,user_id,amount,type,status,payment_method,provider_order_id,provider_payment_id) VALUES
('00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000007',100,'credit','pending','razorpay','review-order-1',NULL),
('00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000007',50,'debit','pending','razorpay','review-order-2',NULL),
('00000000-0000-4000-8000-000000000203','00000000-0000-4000-8000-000000000007',50,'credit','pending','cashfree','review-order-3',NULL),
('00000000-0000-4000-8000-000000000204','00000000-0000-4000-8000-000000000007',60,'credit','completed','razorpay','review-order-4','review-payment-4'),
('00000000-0000-4000-8000-000000000205','00000000-0000-4000-8000-000000000099',20,'credit','pending','razorpay','review-order-5',NULL);
INSERT INTO billing_review.invoices(id,user_id,period_id,plan_id,provider,provider_order_id,amount_paise,currency) VALUES
('00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000007','period-1','creator','razorpay','sub-order-1',99900,'INR'),
('00000000-0000-4000-8000-000000000302','00000000-0000-4000-8000-000000000007','period-2','creator','razorpay','sub-order-2',99900,'INR');
SET ROLE service_role;
DO $test$ BEGIN
 BEGIN PERFORM billing_review.settle_wallet('review-order-1','review-payment-1','razorpay',9999,'INR'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CAPTURE_SNAPSHOT_MISMATCH' THEN RAISE; END IF; END;
 BEGIN PERFORM public.credit_wallet_payment_system('review-order-2','review-payment-2'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'PAYMENT_SNAPSHOT_INVALID' THEN RAISE; END IF; END;
 BEGIN PERFORM public.credit_wallet_payment_system('review-order-5','review-payment-5'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'PAYMENT_PROFILE_INVALID' THEN RAISE; END IF; END;
 PERFORM billing_review.settle_wallet('review-order-1','review-payment-1','razorpay',10000,'INR');
 PERFORM billing_review.settle_wallet('review-order-1','review-payment-1','razorpay',10000,'INR');
 BEGIN PERFORM public.credit_wallet_payment_system('review-order-1','different-payment'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'PAYMENT_REPLAY_CONFLICT' THEN RAISE; END IF; END;
 BEGIN PERFORM public.credit_wallet_payment_system('review-order-3','review-payment-1'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN unique_violation THEN NULL; END;
END $test$;
DO $test$ DECLARE i uuid:='00000000-0000-4000-8000-000000000301'; j uuid:='00000000-0000-4000-8000-000000000302'; BEGIN
 BEGIN PERFORM billing_review.settle_subscription(i,'razorpay','sub-order-1','sub-pay-1','event-1',1,'INR'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'INVOICE_EVIDENCE_MISMATCH' THEN RAISE; END IF; END;
 IF billing_review.settle_subscription(i,'razorpay','sub-order-1','sub-pay-1','event-1',99900,'INR')<>'settled' OR billing_review.settle_subscription(i,'razorpay','sub-order-1','sub-pay-1','event-1',99900,'INR')<>'duplicate' THEN RAISE EXCEPTION 'SUBSCRIPTION_REPLAY'; END IF;
 BEGIN PERFORM billing_review.settle_subscription(j,'razorpay','sub-order-2','sub-pay-1','event-2',99900,'INR'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM billing_review.settle_subscription(j,'razorpay','sub-order-2','sub-pay-2','event-1',99900,'INR'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CAPTURE_EVENT_CONFLICT' THEN RAISE; END IF; END;
END $test$;
DO $test$ DECLARE a uuid:='00000000-0000-4000-8000-000000000401'; b uuid:='00000000-0000-4000-8000-000000000402'; t uuid:='00000000-0000-4000-8000-000000000201'; u uuid:='00000000-0000-4000-8000-000000000204'; BEGIN
 IF billing_review.reserve_refund(a,t)<>'reserved' OR billing_review.reserve_refund(a,t)<>'reserved' THEN RAISE EXCEPTION 'RESERVE_REPLAY'; END IF;
 IF billing_review.reconcile_refund(a,'razorpay','review-payment-1',10000,'unknown',NULL)<>'uncertain' THEN RAISE EXCEPTION 'UNKNOWN_NOT_HELD'; END IF;
 BEGIN PERFORM billing_review.reserve_refund(b,t); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REFUND_OPERATION_CONFLICT' THEN RAISE; END IF; END;
 BEGIN PERFORM billing_review.reconcile_refund(a,'razorpay','wrong-payment',10000,'confirmed_refund','refund-1'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REFUND_EVIDENCE_MISMATCH' THEN RAISE; END IF; END;
 IF billing_review.reconcile_refund(a,'razorpay','review-payment-1',10000,'confirmed_refund','refund-1')<>'completed' OR billing_review.reconcile_refund(a,'razorpay','review-payment-1',10000,'confirmed_refund','refund-1')<>'completed' THEN RAISE EXCEPTION 'REFUND_REPLAY'; END IF;
 IF billing_review.reserve_refund(b,u)<>'reserved' OR billing_review.reconcile_refund(b,'razorpay','review-payment-4',6000,'confirmed_no_refund',NULL)<>'released' OR billing_review.reconcile_refund(b,'razorpay','review-payment-4',6000,'confirmed_no_refund',NULL)<>'released' THEN RAISE EXCEPTION 'RELEASE_REPLAY'; END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000007')<>1000 OR (SELECT count(*) FROM billing_review.captures)<>1 OR (SELECT count(*) FROM billing_review.entitlement_grants)<>1 OR (SELECT count(*) FROM billing_review.capture_events)<>1 OR (SELECT status FROM billing_review.invoices WHERE id='00000000-0000-4000-8000-000000000302')<>'pending' OR (SELECT count(*) FROM public.transactions WHERE provider_refund_id='refund-1' AND type='refund')<>1 OR (SELECT status FROM public.transactions WHERE provider_order_id='review-order-3')<>'pending' OR (SELECT status FROM public.transactions WHERE provider_order_id='review-order-5')<>'pending' THEN RAISE EXCEPTION 'ATOMIC_BILLING_ACCOUNTING_FAILURE'; END IF;
END $test$;
\echo PASS: service wallet guards and rollback, subscription atomic capture/grant, conflicting replay, refund reservation and reconciliation
