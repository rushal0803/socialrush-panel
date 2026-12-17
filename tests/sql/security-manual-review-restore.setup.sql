\set ON_ERROR_STOP on
DO $guard$ BEGIN IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF; END $guard$;
\ir ../../db/security-review/010_manual_wallet_review_restore.sql
BEGIN;
DROP FUNCTION public.admin_review_manual_wallet_payment(uuid,text,text,text);
GRANT EXECUTE ON FUNCTION public.admin_review_payment(uuid,text) TO service_role;
COMMIT;
DO $test$ BEGIN IF to_regprocedure('public.admin_review_manual_wallet_payment(uuid,text,text,text)') IS NOT NULL THEN RAISE EXCEPTION 'RESTORE_ROLLBACK_FAILED'; END IF; END $test$;
\ir ../../db/security-review/010_manual_wallet_review_restore.sql
DO $test$ BEGIN
 IF has_function_privilege('anon','public.admin_review_manual_wallet_payment(uuid,text,text,text)','EXECUTE') OR has_function_privilege('authenticated','public.admin_review_manual_wallet_payment(uuid,text,text,text)','EXECUTE') OR NOT has_function_privilege('service_role','public.admin_review_manual_wallet_payment(uuid,text,text,text)','EXECUTE') OR has_function_privilege('service_role','public.admin_review_payment(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'MANUAL_RESTORE_ACL'; END IF;
END $test$;
INSERT INTO public.profiles(id,balance,is_blocked,role) VALUES
('00000000-0000-4000-8000-000000000041',100,false,'user'),('00000000-0000-4000-8000-000000000042',0,false,'user'),('00000000-0000-4000-8000-000000000043',0,false,'user');
INSERT INTO public.transactions(id,user_id,amount,type,status,payment_method,provider_payment_id) VALUES
('00000000-0000-4000-8000-000000000941','00000000-0000-4000-8000-000000000041',50,'credit','pending','manual_bank_transfer','SYNTHETIC941'),
('00000000-0000-4000-8000-000000000942','00000000-0000-4000-8000-000000000041',30,'credit','pending','manual_usdt_trc20','SYNTHETIC942'),
('00000000-0000-4000-8000-000000000943','00000000-0000-4000-8000-000000000041','NaN'::numeric,'credit','pending','manual_upi','SYNTHETIC943');
SET ROLE service_role;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',false);
DO $test$ BEGIN
 BEGIN PERFORM public.admin_review_manual_wallet_payment('00000000-0000-4000-8000-000000000941',NULL,'SYNTHETIC941','Synthetic independent receipt evidence'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Invalid decision' THEN RAISE; END IF; END;
 BEGIN PERFORM public.admin_review_manual_wallet_payment('00000000-0000-4000-8000-000000000941','approve','WRONGREFERENCE','Synthetic independent receipt evidence'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Transaction ID does not match' THEN RAISE; END IF; END;
 BEGIN PERFORM public.admin_review_manual_wallet_payment('00000000-0000-4000-8000-000000000943','approve','SYNTHETIC943','Synthetic independent receipt evidence'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Invalid deposit amount' THEN RAISE; END IF; END;
 PERFORM public.admin_review_manual_wallet_payment('00000000-0000-4000-8000-000000000942','reject','','Synthetic rejected receipt');
END $test$;
RESET ROLE;
INSERT INTO public.referral_attributions(id,referrer_id,referred_user_id,status,expires_at) VALUES('00000000-0000-4000-8000-000000000945','00000000-0000-4000-8000-000000000042','00000000-0000-4000-8000-000000000043','pending',now()+interval '1 day');
INSERT INTO public.orders(id,user_id,status,payment_status,charge,created_at) VALUES
('00000000-0000-4000-8000-000000000946','00000000-0000-4000-8000-000000000043','pending','paid',200,now()-interval '1 minute'),
('00000000-0000-4000-8000-000000000947','00000000-0000-4000-8000-000000000043','pending','paid',200,now());
