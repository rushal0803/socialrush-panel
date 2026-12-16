\set ON_ERROR_STOP on
DO $guard$ BEGIN
 IF current_database()<>'socialrush_financial_expand_candidate' OR inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'DISPOSABLE_LOCAL_EXPAND_CLONE_REQUIRED'; END IF;
END $guard$;
BEGIN;
-- SQL capability is installed and committed by the actual forward artifact.
-- Real database roles exercise its ACL; simulated JWT claims are fixture-only.
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
DO $test$
DECLARE a uuid:='00000000-0000-4000-8000-000000000081'; s uuid:='00000000-0000-4000-8000-000000000083'; o uuid:='00000000-0000-4000-8000-000000000981'; bad uuid; r jsonb; replay jsonb;
BEGIN
 IF public.ai_verify_active_session_review(a,s,86400,3600) IS DISTINCT FROM true THEN RAISE EXCEPTION 'VALID_SESSION_DENIED'; END IF;
 BEGIN PERFORM public.admin_cancel_wallet_order_v2(o,a,s,0,3600); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'ACTIVE_ADMIN_REQUIRED' THEN RAISE; END IF; END;
 BEGIN PERFORM public.admin_cancel_wallet_order_v2(o,'00000000-0000-4000-8000-000000000082',s,86400,3600); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'ACTIVE_ADMIN_REQUIRED' THEN RAISE; END IF; END;
 FOREACH bad IN ARRAY ARRAY['00000000-0000-4000-8000-000000000982'::uuid,'00000000-0000-4000-8000-000000000984'::uuid,'00000000-0000-4000-8000-000000000985'::uuid,'00000000-0000-4000-8000-000000000986'::uuid] LOOP
  BEGIN PERFORM public.admin_cancel_wallet_order_v2(bad,a,s,86400,3600); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REFUND_ORDER_UNVERIFIED' THEN RAISE; END IF; END;
 END LOOP;
 BEGIN PERFORM public.admin_cancel_wallet_order_v2('00000000-0000-4000-8000-000000000983',a,s,86400,3600); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REFUND_DEBIT_UNVERIFIED' THEN RAISE; END IF; END;
 r:=public.admin_cancel_wallet_order_v2(o,a,s,86400,3600);
 replay:=public.admin_cancel_wallet_order_v2(o,a,s,86400,3600);
 IF r->>'duplicate' IS DISTINCT FROM 'false' OR replay->>'duplicate' IS DISTINCT FROM 'true' OR r->>'refund_id' IS DISTINCT FROM replay->>'refund_id' THEN RAISE EXCEPTION 'REFUND_REPLAY_INVALID'; END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000082') IS DISTINCT FROM 150::numeric
 OR (SELECT count(*) FROM public.transactions WHERE type='refund')<>1
 OR (SELECT status FROM public.orders WHERE id='00000000-0000-4000-8000-000000000981') IS DISTINCT FROM 'refunded'
 THEN RAISE EXCEPTION 'ATOMIC_ACCOUNTING_FAILED'; END IF;
END $test$;
UPDATE auth.refresh_tokens SET revoked=true;
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 BEGIN PERFORM public.admin_cancel_wallet_order_v2('00000000-0000-4000-8000-000000000981','00000000-0000-4000-8000-000000000081','00000000-0000-4000-8000-000000000083',86400,3600); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'ACTIVE_ADMIN_REQUIRED' THEN RAISE; END IF; END;
END $test$;
RESET ROLE;
ROLLBACK;
DO $test$ BEGIN
 IF (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000082') IS DISTINCT FROM 100::numeric
 OR EXISTS(SELECT 1 FROM public.transactions WHERE type='refund') OR EXISTS(SELECT 1 FROM public.orders WHERE status='refunded')
 OR EXISTS(SELECT 1 FROM auth.refresh_tokens WHERE revoked IS TRUE) THEN RAISE EXCEPTION 'TRANSACTION_ROLLBACK_FAILED'; END IF;
END $test$;
-- Expand rollback removes only unused new capabilities; all test financial writes were rolled back above.
BEGIN;
DROP FUNCTION public.admin_cancel_wallet_order_v2(uuid,uuid,uuid,integer,integer);
DROP FUNCTION public.ai_verify_active_session_review(uuid,uuid,integer,integer);
COMMIT;
DO $test$ BEGIN
 IF to_regprocedure('public.admin_cancel_wallet_order_v2(uuid,uuid,uuid,integer,integer)') IS NOT NULL OR to_regprocedure('public.ai_verify_active_session_review(uuid,uuid,integer,integer)') IS NOT NULL THEN RAISE EXCEPTION 'EXPAND_ROLLBACK_FAILED'; END IF;
END $test$;
\echo PASS: exact forward candidate install, service role, actor/session, unpaid/partial/provider/fulfilled/reward denial, replay, transaction and capability rollback
