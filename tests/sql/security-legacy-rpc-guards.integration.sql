\set ON_ERROR_STOP on
DO $fixture$ BEGIN IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF; END $fixture$;
-- Run after security-rpc-guards.integration.sql in the disposable CI database.
ALTER TABLE public.profiles ADD COLUMN updated_at timestamptz;
ALTER TABLE public.services ADD COLUMN min integer, ADD COLUMN max integer, ADD COLUMN rate numeric, ADD COLUMN code text;
INSERT INTO public.profiles(id,balance,is_blocked) VALUES ('00000000-0000-4000-8000-000000000004',100000,false),('00000000-0000-4000-8000-000000000005',100000,true);
INSERT INTO public.services(id,name,platform,status,accepts_new_orders,health_status,min,max,rate,code) VALUES (2,'Instagram Real Followers','instagram','active',true,'healthy',100,1000000,599,'ig-followers'),(3,'Instagram Likes','instagram','active',true,'healthy',100,1000000,250,'ig-likes');
INSERT INTO public.checkout_intents(id,user_id,client_request_id,service_code,quantity,destination_link,status,expires_at,service_id,total_paise,currency) VALUES ('00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000024','demo',100,'https://example.invalid/a','created',now()+interval '1 day',2,20000000,'INR');
\ir security-legacy-rpc-baseline.fixture.sql
REVOKE ALL ON FUNCTION public.apply_wallet_to_manual_checkout(uuid,uuid,numeric),public.checkout_campaign_with_wallet(bigint,text,text,integer,uuid),public.place_campaign(bigint,text,text),public.place_order(bigint,text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.apply_wallet_to_manual_checkout(uuid,uuid,numeric),public.checkout_campaign_with_wallet(bigint,text,text,integer,uuid),public.place_campaign(bigint,text,text),public.place_order(bigint,text,integer) TO authenticated,service_role;
CREATE TEMP TABLE legacy_acl AS SELECT oid,proowner,proacl,prosecdef,proconfig FROM pg_proc WHERE oid IN ('public.apply_wallet_to_manual_checkout(uuid,uuid,numeric)'::regprocedure,'public.checkout_campaign_with_wallet(bigint,text,text,integer,uuid)'::regprocedure,'public.place_campaign(bigint,text,text)'::regprocedure,'public.place_order(bigint,text,integer)'::regprocedure);
\ir ../../db/security-review/002_legacy_wallet_rpc_guards.sql
DO $test$ BEGIN
 IF EXISTS (SELECT 1 FROM legacy_acl a LEFT JOIN pg_proc p ON a.oid=p.oid WHERE p.oid IS NULL OR (p.proowner,p.proacl,p.prosecdef,p.proconfig) IS DISTINCT FROM (a.proowner,a.proacl,a.prosecdef,a.proconfig)) THEN RAISE EXCEPTION 'LEGACY_ACL_CHANGED'; END IF;
END $test$;
SET ROLE authenticated;
DO $test$ DECLARE claim jsonb; statement text; expected text; BEGIN
 FOR claim IN SELECT value FROM jsonb_array_elements('[{"sub":"00000000-0000-4000-8000-000000000005","is_anonymous":false},{"sub":"00000000-0000-4000-8000-000000000004","is_anonymous":true},{"sub":"00000000-0000-4000-8000-000000000004"},{"sub":"00000000-0000-4000-8000-000000000004","is_anonymous":"false"},{"sub":"00000000-0000-4000-8000-000000000006","is_anonymous":false}]') LOOP
   PERFORM set_config('request.jwt.claims',claim::text,false);
   expected:=CASE WHEN claim->'is_anonymous'='false'::jsonb THEN 'ACCOUNT_UNAVAILABLE' ELSE 'PERMANENT_ACCOUNT_REQUIRED' END;
   FOREACH statement IN ARRAY ARRAY[
     $$SELECT public.apply_wallet_to_manual_checkout('00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000000024',100000)$$,
     $$SELECT public.checkout_campaign_with_wallet(2,'ig-followers','https://example.invalid/a',100,'00000000-0000-4000-8000-000000000025')$$,
     $$SELECT public.place_campaign(2,'https://example.invalid/a','starter')$$,
     $$SELECT public.place_order(2,'https://example.invalid/a',100)$$
   ] LOOP
     BEGIN EXECUTE statement; RAISE EXCEPTION 'UNEXPECTED_SUCCESS'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>expected THEN RAISE; END IF; END;
   END LOOP;
 END LOOP;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF EXISTS (SELECT 1 FROM public.orders WHERE user_id IN ('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000005')) OR EXISTS (SELECT 1 FROM public.transactions WHERE user_id IN ('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000005')) OR EXISTS (SELECT 1 FROM public.profiles WHERE id IN ('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000005') AND balance<>100000) THEN RAISE EXCEPTION 'DENIED_LEGACY_CALL_MUTATED_STATE'; END IF;
END $test$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","is_anonymous":false}',false);
DO $test$ BEGIN
 BEGIN PERFORM public.checkout_campaign_with_wallet(2,'ig-likes','https://example.invalid/a',100,'00000000-0000-4000-8000-000000000025'); RAISE EXCEPTION 'UNEXPECTED_SUCCESS'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LEGACY_SERVICE_CODE_MISMATCH' THEN RAISE; END IF; END;
 BEGIN PERFORM public.checkout_campaign_with_wallet(3,'ig-likes','https://example.invalid/a',100,'00000000-0000-4000-8000-000000000025'); RAISE EXCEPTION 'UNEXPECTED_SUCCESS'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LEGACY_CATALOG_DRIFT' THEN RAISE; END IF; END;
END $test$;
SELECT public.place_order(2,'https://example.invalid/a',100);
SELECT public.place_campaign(2,'https://example.invalid/a','starter');
DO $test$ DECLARE a jsonb; b jsonb; BEGIN
 a:=public.checkout_campaign_with_wallet(2,'ig-followers','https://example.invalid/a',100,'00000000-0000-4000-8000-000000000025');
 b:=public.checkout_campaign_with_wallet(2,'ig-followers','https://example.invalid/a',100,'00000000-0000-4000-8000-000000000025');
 IF a->>'id' IS DISTINCT FROM b->>'id' OR a->>'duplicate'<>'false' OR b->>'duplicate'<>'true' OR (a->>'charge')::numeric<>59.90 THEN RAISE EXCEPTION 'LEGACY_CAMPAIGN_REPLAY'; END IF;
 BEGIN PERFORM public.checkout_campaign_with_wallet(2,'ig-followers','https://example.invalid/other',100,'00000000-0000-4000-8000-000000000025'); RAISE EXCEPTION 'UNEXPECTED_SUCCESS'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LEGACY_REQUEST_CONFLICT' THEN RAISE; END IF; END;
 a:=public.apply_wallet_to_manual_checkout('00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000000024',98881.20);
 b:=public.apply_wallet_to_manual_checkout('00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000000024',98881.20);
 IF a->>'duplicate'<>'false' OR b->>'duplicate'<>'true' OR (b->>'wallet_applied')::numeric<>98881.20 THEN RAISE EXCEPTION 'LEGACY_SPLIT_REPLAY'; END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000004')<>0 OR (SELECT count(*) FROM public.orders WHERE user_id='00000000-0000-4000-8000-000000000004')<>3 OR (SELECT count(*) FROM public.transactions WHERE user_id='00000000-0000-4000-8000-000000000004')<>4 OR (SELECT sum(amount) FROM public.transactions WHERE user_id='00000000-0000-4000-8000-000000000004')<>100000 OR (SELECT count(*) FROM public.orders WHERE user_id='00000000-0000-4000-8000-000000000004' AND charge=59.90)<>2 THEN RAISE EXCEPTION 'LEGACY_WALLET_ACCOUNTING'; END IF;
END $test$;
\echo PASS: four legacy RPC guards, unchanged ACL, denied writes, valid accounting and replay
\ir security-session-revocation.integration.sql
