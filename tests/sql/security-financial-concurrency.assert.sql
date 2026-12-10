\set ON_ERROR_STOP on
DO $test$ DECLARE wallet_won boolean; BEGIN
 SELECT status='completed' INTO wallet_won FROM public.transactions WHERE provider_order_id='race-wallet-order';
 IF (SELECT count(*) FROM billing_review.payment_claims WHERE provider='razorpay' AND payment_id='race-global-payment')<>1
 OR (SELECT status='paid' FROM billing_review.invoices WHERE provider_order_id='race-sub-order-1') IS DISTINCT FROM (NOT wallet_won)
 OR (SELECT count(*) FROM billing_review.entitlement_grants WHERE user_id='00000000-0000-4000-8000-000000000008')<>(CASE WHEN wallet_won THEN 1 ELSE 2 END)
 OR (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000008')<>(CASE WHEN wallet_won THEN 1040 ELSE 940 END) THEN RAISE EXCEPTION 'CROSS_LEDGER_ATOMICITY'; END IF;
END $test$;
-- Simulate crashed worker's expired lease without sleeping or any external request.
CREATE TEMP TABLE old_recovery_lease AS SELECT lease_token FROM billing_review.refund_operations WHERE operation_id='00000000-0000-4000-8000-000000000411';
GRANT SELECT ON old_recovery_lease TO service_role;
UPDATE billing_review.refund_operations SET lease_until=clock_timestamp()-interval '1 second' WHERE operation_id='00000000-0000-4000-8000-000000000411';
SET ROLE service_role;
DO $test$ DECLARE op uuid:='00000000-0000-4000-8000-000000000411'; new_token uuid:='00000000-0000-4000-8000-000000000513'; final_token uuid:='00000000-0000-4000-8000-000000000514'; old_token uuid; BEGIN
 SELECT lease_token INTO old_token FROM old_recovery_lease;
 IF old_token IS NULL OR billing_review.claim_refund_recovery(op,new_token,300) IS DISTINCT FROM true THEN RAISE EXCEPTION 'RECOVERY_RECLAIM_FAILED'; END IF;
 BEGIN PERFORM billing_review.finish_refund_recovery(op,old_token,'razorpay','race-refund-payment',6000,'confirmed_refund','race-refund-id'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'RECOVERY_LEASE_LOST' THEN RAISE; END IF; END;
 IF billing_review.finish_refund_recovery(op,new_token,'razorpay','race-refund-payment',6000,'unknown',NULL)<>'uncertain' THEN RAISE EXCEPTION 'UNKNOWN_HOLD_FAILED'; END IF;
 IF billing_review.claim_refund_recovery(op,final_token,300) IS DISTINCT FROM true THEN RAISE EXCEPTION 'RECOVERY_RECLAIM_FAILED'; END IF;
 IF billing_review.finish_refund_recovery(op,final_token,'razorpay','race-refund-payment',6000,'confirmed_refund','race-refund-id')<>'completed' THEN RAISE EXCEPTION 'RECOVERY_FINALIZE_FAILED'; END IF;
 IF billing_review.claim_refund_recovery(op,new_token,300) IS DISTINCT FROM false THEN RAISE EXCEPTION 'TERMINAL_RECLAIM'; END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.transactions WHERE type='refund' AND provider_refund_id='race-refund-id')<>1 OR (SELECT state FROM billing_review.refund_operations WHERE operation_id='00000000-0000-4000-8000-000000000411')<>'completed' OR (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000008') NOT IN (940,1040) THEN RAISE EXCEPTION 'RECOVERY_ACCOUNTING_FAILED'; END IF;
END $test$;
