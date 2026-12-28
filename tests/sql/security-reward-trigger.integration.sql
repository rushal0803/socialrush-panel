\set ON_ERROR_STOP on
DO $guard$ BEGIN IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF; END $guard$;
CREATE SCHEMA IF NOT EXISTS private;
ALTER TABLE public.orders ADD COLUMN created_at timestamptz DEFAULT now();
ALTER TABLE public.reward_programme_rules ADD COLUMN manual_approval boolean DEFAULT false, ADD COLUMN referrer_reward numeric DEFAULT 25, ADD COLUMN new_customer_reward numeric DEFAULT 10, ADD COLUMN updated_at timestamptz DEFAULT now()-interval '1 day';
ALTER TABLE public.customer_reward_events ALTER COLUMN id SET DEFAULT gen_random_uuid(), ADD COLUMN source text, ADD COLUMN internal_note text;
CREATE UNIQUE INDEX review_first_bonus_once ON public.customer_reward_events(user_id) WHERE event_type='promotional_credit' AND source='first_order_bonus';
CREATE UNIQUE INDEX review_reward_event_once ON public.customer_reward_events(event_type,user_id,qualifying_order_id);
CREATE UNIQUE INDEX review_referral_user_once ON public.referral_attributions(referred_user_id);
\ir security-reward-trigger-baseline.fixture.sql
REVOKE ALL ON FUNCTION private.qualify_referral_on_order_completion(),public.apply_first_order_wallet_bonus() FROM PUBLIC,anon,authenticated,service_role;
CREATE TEMP TABLE reward_trigger_acl AS SELECT oid,proowner,proacl,prosecdef,proconfig FROM pg_proc WHERE oid IN ('private.qualify_referral_on_order_completion()'::regprocedure,'public.apply_first_order_wallet_bonus()'::regprocedure);
\ir ../../db/security-review/009_reward_trigger_guard.sql
DO $test$ BEGIN
 IF EXISTS(SELECT 1 FROM reward_trigger_acl a LEFT JOIN pg_proc p ON p.oid=a.oid WHERE p.oid IS NULL OR (p.proowner,p.proacl,p.prosecdef,p.proconfig) IS DISTINCT FROM (a.proowner,a.proacl,a.prosecdef,a.proconfig)) THEN RAISE EXCEPTION 'REWARD_TRIGGER_ACL_CHANGED'; END IF;
END $test$;
CREATE TRIGGER review_bonus AFTER INSERT OR UPDATE OF status,payment_status,charge ON public.orders FOR EACH ROW EXECUTE FUNCTION public.apply_first_order_wallet_bonus();
CREATE TRIGGER review_referral AFTER INSERT OR UPDATE OF status,payment_status,charge ON public.orders FOR EACH ROW EXECUTE FUNCTION private.qualify_referral_on_order_completion();
INSERT INTO public.profiles(id,balance,is_blocked,role) VALUES
('00000000-0000-4000-8000-000000000031',0,false,'user'),('00000000-0000-4000-8000-000000000032',0,false,'user'),('00000000-0000-4000-8000-000000000033',0,true,'user'),('00000000-0000-4000-8000-000000000034',0,false,'user'),('00000000-0000-4000-8000-000000000035',0,false,'user');
INSERT INTO public.referral_attributions(id,referrer_id,referred_user_id,status,expires_at) VALUES
('00000000-0000-4000-8000-000000000921','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000032','pending',now()+interval '1 day'),
('00000000-0000-4000-8000-000000000922','00000000-0000-4000-8000-000000000033','00000000-0000-4000-8000-000000000034','pending',now()+interval '1 day');
INSERT INTO public.orders(id,user_id,status,payment_status,charge) VALUES
('00000000-0000-4000-8000-000000000931','00000000-0000-4000-8000-000000000032','completed',NULL,200),
('00000000-0000-4000-8000-000000000932','00000000-0000-4000-8000-000000000034','completed','paid',200),
('00000000-0000-4000-8000-000000000933','00000000-0000-4000-8000-000000000033','completed','paid',200),
('00000000-0000-4000-8000-000000000934','00000000-0000-4000-8000-000000000035','completed','paid','NaN'::numeric);
DO $test$ BEGIN
 IF (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000031')<>0 OR (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000032')<>0 OR (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000033')<>0 OR (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000035')<>0 OR (SELECT status FROM public.referral_attributions WHERE id='00000000-0000-4000-8000-000000000922')<>'pending' THEN RAISE EXCEPTION 'UNQUALIFIED_REWARD_CREDIT'; END IF;
END $test$;
UPDATE public.orders SET payment_status='paid' WHERE id='00000000-0000-4000-8000-000000000931';
UPDATE public.orders SET payment_status='paid' WHERE id='00000000-0000-4000-8000-000000000931';
DO $test$ BEGIN
 IF (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000031')<>25 OR (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000032')<>10 OR (SELECT count(*) FROM public.transactions WHERE user_id IN ('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000032') AND type='reward')<>2 OR (SELECT status FROM public.referral_attributions WHERE id='00000000-0000-4000-8000-000000000921')<>'rewarded' THEN RAISE EXCEPTION 'REWARD_TRIGGER_ACCOUNTING'; END IF;
END $test$;
\echo PASS: exact-source automatic reward triggers, explicit paid evidence, blocked recipients, finite charges and replay
