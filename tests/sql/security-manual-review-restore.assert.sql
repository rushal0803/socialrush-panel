\set ON_ERROR_STOP on
DO $test$ BEGIN
 IF (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000041')<>150
 OR (SELECT status FROM public.transactions WHERE id='00000000-0000-4000-8000-000000000941')<>'completed'
 OR (SELECT metadata->>'admin_review_decision' FROM public.transactions WHERE id='00000000-0000-4000-8000-000000000941') IS DISTINCT FROM 'approve'
 OR (SELECT status FROM public.transactions WHERE id='00000000-0000-4000-8000-000000000942')<>'failed'
 OR (SELECT status FROM public.transactions WHERE id='00000000-0000-4000-8000-000000000943')<>'pending'
 OR (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000042')<>25
 OR (SELECT balance FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000043')<>10
 OR (SELECT count(*) FROM public.customer_reward_events WHERE user_id='00000000-0000-4000-8000-000000000043' AND source='first_order_bonus')<>1
 OR (SELECT count(*) FROM public.customer_reward_events WHERE referral_id='00000000-0000-4000-8000-000000000945')<>1
 OR (SELECT count(*) FROM public.transactions WHERE user_id IN ('00000000-0000-4000-8000-000000000042','00000000-0000-4000-8000-000000000043') AND type='reward')<>2 THEN RAISE EXCEPTION 'RESTORE_CONCURRENCY_ACCOUNTING'; END IF;
END $test$;
\echo PASS: isolated manual review restoration/rollback/reapply, competing approvals, concurrent first-order and referral rewards
