\set ON_ERROR_STOP on
DO $guard$ BEGIN IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF; END $guard$;
ALTER TABLE public.profiles ADD COLUMN role text NOT NULL DEFAULT 'user';
CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role='admin') $$;
CREATE TABLE public.reward_programme_rules(id boolean PRIMARY KEY,enabled boolean,minimum_order_amount numeric);
CREATE TABLE public.referral_attributions(id uuid PRIMARY KEY,referrer_id uuid,referred_user_id uuid,status text,qualifying_order_id uuid,qualified_at timestamptz,expires_at timestamptz,rewarded_at timestamptz);
CREATE TABLE public.customer_reward_events(id uuid PRIMARY KEY,user_id uuid,event_type text,referral_id uuid,qualifying_order_id uuid,amount numeric,status text,transaction_id uuid,updated_at timestamptz);
\ir security-admin-financial-baseline.fixture.sql
REVOKE ALL ON FUNCTION public.admin_adjust_balance(uuid,numeric,text),public.admin_credit_reward(uuid),public.admin_review_payment(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_adjust_balance(uuid,numeric,text),public.admin_credit_reward(uuid),public.admin_review_payment(uuid,text) TO service_role;
\ir ../../db/security-review/008_admin_financial_guard.sql
INSERT INTO public.profiles(id,balance,is_blocked,role) VALUES
('00000000-0000-4000-8000-000000000021',0,false,'admin'),
('00000000-0000-4000-8000-000000000022',100,false,'user'),
('00000000-0000-4000-8000-000000000023',0,true,'admin'),
('00000000-0000-4000-8000-000000000024',0,false,'user');
INSERT INTO public.orders(id,user_id,status,payment_status,charge) VALUES('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000024','completed','paid',200);
INSERT INTO public.reward_programme_rules VALUES(true,true,100);
INSERT INTO public.referral_attributions VALUES('00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000024','qualified','00000000-0000-4000-8000-000000000901',now(),now()+interval '1 day',NULL);
INSERT INTO public.customer_reward_events VALUES
('00000000-0000-4000-8000-000000000903','00000000-0000-4000-8000-000000000022','referral_reward','00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000901',25,'pending',NULL,now()),
('00000000-0000-4000-8000-000000000904','00000000-0000-4000-8000-000000000024','referral_reward','00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000901',25,'pending',NULL,now()),
('00000000-0000-4000-8000-000000000905','00000000-0000-4000-8000-000000000022','promotional_credit',NULL,'00000000-0000-4000-8000-000000000901',25,'rejected',NULL,now());
INSERT INTO public.transactions(id,user_id,amount,type,status,payment_method) VALUES('00000000-0000-4000-8000-000000000906','00000000-0000-4000-8000-000000000022',10,'credit','pending','manual_upi');
DO $test$ BEGIN
 IF has_function_privilege('service_role','public.admin_adjust_balance(uuid,numeric,text)','EXECUTE') OR has_function_privilege('authenticated','billing_review.adjust_balance_once(uuid,uuid,uuid,numeric,text)','EXECUTE') OR NOT has_function_privilege('service_role','billing_review.adjust_balance_once(uuid,uuid,uuid,numeric,text)','EXECUTE') THEN RAISE EXCEPTION 'ADMIN_ACL_INVALID'; END IF;
END $test$;
SET ROLE service_role;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',false);
DO $test$ DECLARE op uuid:='00000000-0000-4000-8000-000000000907'; actor uuid:='00000000-0000-4000-8000-000000000021'; target uuid:='00000000-0000-4000-8000-000000000022'; x uuid; y uuid; BEGIN
 BEGIN PERFORM billing_review.adjust_balance_once(op,actor,target,'NaN'::numeric,'add'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'ADJUSTMENT_INVALID' THEN RAISE; END IF; END;
 BEGIN PERFORM billing_review.adjust_balance_once(op,'00000000-0000-4000-8000-000000000023',target,10,'add'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'ADMIN_UNAVAILABLE' THEN RAISE; END IF; END;
 IF billing_review.adjust_balance_once(op,actor,target,20,'add')<>120 OR billing_review.adjust_balance_once(op,actor,target,20,'add')<>120 THEN RAISE EXCEPTION 'ADJUSTMENT_REPLAY'; END IF;
 BEGIN PERFORM billing_review.adjust_balance_once(op,actor,target,21,'add'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'ADJUSTMENT_REPLAY_CONFLICT' THEN RAISE; END IF; END;
 BEGIN PERFORM public.admin_review_payment('00000000-0000-4000-8000-000000000906',NULL); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Invalid payment decision' THEN RAISE; END IF; END;
 PERFORM public.admin_review_payment('00000000-0000-4000-8000-000000000906','approve');
 BEGIN PERFORM public.admin_credit_reward('00000000-0000-4000-8000-000000000904'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REWARD_REFERRAL_INVALID' THEN RAISE; END IF; END;
 BEGIN PERFORM public.admin_credit_reward('00000000-0000-4000-8000-000000000905'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REWARD_EVENT_INVALID' THEN RAISE; END IF; END;
 x:=public.admin_credit_reward('00000000-0000-4000-8000-000000000903'); y:=public.admin_credit_reward('00000000-0000-4000-8000-000000000903');
 IF x IS NULL OR x IS DISTINCT FROM y THEN RAISE EXCEPTION 'REWARD_REPLAY'; END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000022')<>155 OR (SELECT count(*) FROM billing_review.admin_balance_operations)<>1 OR (SELECT count(*) FROM public.transactions WHERE user_id='00000000-0000-4000-8000-000000000022')<>3 OR (SELECT status FROM public.referral_attributions WHERE id='00000000-0000-4000-8000-000000000902')<>'rewarded' THEN RAISE EXCEPTION 'ADMIN_ACCOUNTING_INVALID'; END IF;
END $test$;
\echo PASS: admin adjustment replay, payment review validation, referral ownership and reward accounting
