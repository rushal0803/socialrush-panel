-- Catalog-only preflight for an isolated authorized representative restore.
-- No migrations, no data queries, no writes; rollback read-only transaction.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SELECT current_setting('server_version') AS postgres_version;
SELECT n.nspname AS schema_name, count(c.oid) FILTER (WHERE c.relkind IN ('r','p')) AS table_count
FROM pg_namespace n LEFT JOIN pg_class c ON c.relnamespace=n.oid
WHERE n.nspname IN ('public','private','socialrush_ai','billing_review','bank_receipt_fixture')
GROUP BY n.nspname ORDER BY 1;
SELECT n.nspname AS schema_name,p.proname AS function_name,pg_get_function_identity_arguments(p.oid) AS arguments,
 p.prosecdef AS security_definer, has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
 has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
 has_function_privilege('service_role',p.oid,'EXECUTE') AS service_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN ('ai_verify_active_session_review','admin_cancel_wallet_order_v2','admin_review_manual_wallet_payment','submit_manual_payment_order_atomic','admin_adjust_balance','admin_credit_reward','admin_refund_wallet_payment','admin_review_payment','apply_wallet_to_manual_checkout')
ORDER BY 2,3;
SELECT table_schema,table_name,column_name,data_type,is_nullable FROM information_schema.columns
WHERE (table_schema='auth' AND ((table_name='sessions' AND column_name IN ('id','user_id','created_at','not_after','refreshed_at')) OR (table_name='refresh_tokens' AND column_name IN ('session_id','user_id','revoked')) OR (table_name='users' AND column_name IN ('id','is_anonymous','banned_until','deleted_at'))))
OR (table_schema='public' AND ((table_name='orders' AND column_name IN ('id','user_id','payment_status','status','charge','provider_order_id','partial_quantity_delivered','delivered_count')) OR (table_name='profiles' AND column_name IN ('id','role','is_blocked','balance')) OR (table_name='transactions' AND column_name IN ('id','user_id','type','status','amount','payment_method','metadata','description')) OR (table_name='customer_reward_events' AND column_name='qualifying_order_id') OR (table_name='cashfree_checkout_intent_payments' AND column_name IN ('settled_at','settlement_reference'))))
ORDER BY 1,2,3;
SELECT extname,extversion FROM pg_extension ORDER BY extname;
SELECT c.relname AS table_name,k.conname AS constraint_name,k.contype,k.convalidated,pg_get_constraintdef(k.oid) AS definition
FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('profiles','transactions','orders','checkout_intents','checkout_intent_payments','cashfree_checkout_intent_payments','customer_reward_events','referral_attributions','reward_programme_rules')
ORDER BY 1,2;
ROLLBACK;
