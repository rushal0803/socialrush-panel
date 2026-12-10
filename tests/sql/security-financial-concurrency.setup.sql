\set ON_ERROR_STOP on
DO $guard$ BEGIN IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF; END $guard$;
\ir ../../db/security-review/005_cross_ledger_recovery.sql
INSERT INTO public.profiles(id,balance,is_blocked) VALUES('00000000-0000-4000-8000-000000000008',1000,false);
INSERT INTO public.transactions(id,user_id,amount,type,status,payment_method,provider_order_id,provider_payment_id) VALUES
('00000000-0000-4000-8000-000000000211','00000000-0000-4000-8000-000000000008',100,'credit','pending','razorpay','race-wallet-order',NULL),
('00000000-0000-4000-8000-000000000212','00000000-0000-4000-8000-000000000008',60,'credit','completed','razorpay','race-refund-order','race-refund-payment');
INSERT INTO billing_review.invoices(id,user_id,period_id,plan_id,provider,provider_order_id,amount_paise,currency) VALUES
('00000000-0000-4000-8000-000000000311','00000000-0000-4000-8000-000000000008','race-period-1','creator','razorpay','race-sub-order-1',10000,'INR'),
('00000000-0000-4000-8000-000000000312','00000000-0000-4000-8000-000000000008','race-period-2','creator','razorpay','race-sub-order-2',99900,'INR');
DO $test$ BEGIN
 IF has_function_privilege('service_role','billing_review.claim_payment(text,text,text,text,uuid,uuid,bigint)','EXECUTE') OR has_function_privilege('service_role','billing_review.reconcile_refund(uuid,text,text,bigint,text,text)','EXECUTE') OR has_function_privilege('authenticated','billing_review.claim_refund_recovery(uuid,uuid,integer)','EXECUTE') THEN RAISE EXCEPTION 'RECOVERY_ACL_INVALID'; END IF;
 -- Direct-payment ledger representation: synthetic credit written by a direct checkout.
 BEGIN
  INSERT INTO public.transactions(user_id,amount,type,status,payment_method,provider_order_id,provider_payment_id,metadata)
  VALUES('00000000-0000-4000-8000-000000000008',999,'credit','completed','razorpay','other-direct-order','sub-pay-1','{"checkout_payment_id":"synthetic"}');
  RAISE EXCEPTION 'UNEXPECTED';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'GLOBAL_PAYMENT_CONFLICT' THEN RAISE; END IF; END;
END $test$;
SET ROLE service_role;
SELECT billing_review.reserve_refund('00000000-0000-4000-8000-000000000411','00000000-0000-4000-8000-000000000212');
RESET ROLE;
