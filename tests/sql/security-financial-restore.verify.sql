\set ON_ERROR_STOP on
DO $guard$ BEGIN IF current_database()<>'security_rpc_restore_fixture' THEN RAISE EXCEPTION 'RESTORE_FIXTURE_REQUIRED'; END IF; END $guard$;
BEGIN;
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
DO $test$ DECLARE r jsonb; BEGIN
 BEGIN PERFORM public.admin_review_manual_wallet_payment('00000000-0000-4000-8000-000000000941','approve','SYNTHETIC941','Synthetic independent receipt evidence'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Pending manual deposit not found' THEN RAISE; END IF; END;
 r:=billing_review.settle_direct_capture('razorpay','direct-rz-late','direct-pay-rz-late',4000,'INR');
 IF r->>'status' IS DISTINCT FROM 'needs_review' OR r->>'duplicate' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'RESTORED_LATE_CAPTURE_REPLAY'; END IF;
 IF billing_review.claim_refund_recovery('00000000-0000-4000-8000-000000000411','00000000-0000-4000-8000-000000000515',300) IS DISTINCT FROM false THEN RAISE EXCEPTION 'RESTORED_TERMINAL_REFUND_RECLAIM'; END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000041')<>150 OR (SELECT count(*) FROM public.transactions WHERE user_id='00000000-0000-4000-8000-000000000042' AND type='reward')<>1 OR (SELECT count(*) FROM public.transactions WHERE user_id='00000000-0000-4000-8000-000000000043' AND type='reward')<>1 THEN RAISE EXCEPTION 'RESTORED_ACCOUNTING_MISMATCH'; END IF;
END $test$;
ROLLBACK;
