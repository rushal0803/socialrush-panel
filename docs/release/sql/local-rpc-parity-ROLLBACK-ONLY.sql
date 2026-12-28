-- Local evidence clone only; do not run on a hosted database.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$ BEGIN
 IF current_database()<>'socialrush_release_rehearsal' OR inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'LOCAL_EVIDENCE_CLONE_REQUIRED'; END IF;
 IF current_setting('server_version_num')::integer/10000<>17 THEN RAISE EXCEPTION 'POSTGRES_17_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM auth.sessions) OR EXISTS(SELECT 1 FROM auth.refresh_tokens) THEN RAISE EXCEPTION 'AUTH_SESSION_DATA_PRESENT'; END IF;
 IF to_regprocedure('public.submit_manual_payment_order_atomic(uuid,uuid,uuid,text,text,text,numeric)') IS NOT NULL THEN RAISE EXCEPTION 'RPC_ALREADY_PRESENT'; END IF;
END $guard$;
CREATE TEMP TABLE rpc_expected(signature text PRIMARY KEY, fingerprint text, authenticated_allowed boolean) ON COMMIT DROP;
INSERT INTO rpc_expected VALUES
('public.admin_adjust_balance(uuid,numeric,text)','e1f4458453bf350c3baca133b39c9737',false),
('public.admin_credit_reward(uuid)','b594cf01bb99b33331572700d6f268fc',false),
('public.admin_refund_wallet_payment(uuid,text)','53c18f5a9edfc29a081376cb437458d6',false),
('public.admin_review_payment(uuid,text)','f34f43b73495d0010c79da1959328d73',false),
('public.apply_wallet_to_manual_checkout(uuid,uuid,numeric)','9cc68bcf24852e13256a12ba1a2c4da4',true);
DO $baseline$
DECLARE r record; p oid;
BEGIN
 FOR r IN SELECT * FROM rpc_expected LOOP
  p:=to_regprocedure(r.signature);
  IF p IS NULL OR md5(pg_get_functiondef(p)) IS DISTINCT FROM r.fingerprint THEN RAISE EXCEPTION 'BASELINE_FINGERPRINT_MISMATCH: %',r.signature; END IF;
 END LOOP;
 RAISE NOTICE 'PASS: five baseline function definitions match production';
END $baseline$;
DO $permissions$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM rpc_expected LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role',r.signature);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',r.signature);
  IF r.authenticated_allowed THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',r.signature); END IF;
 END LOOP;
END $permissions$;

CREATE OR REPLACE FUNCTION public.submit_manual_payment_order_atomic(
  p_user_id uuid,
  p_intent_id uuid,
  p_client_request_id uuid,
  p_payment_reference text,
  p_payment_method text,
  p_utr text,
  p_expected_wallet numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_intent public.checkout_intents%ROWTYPE;
  v_service public.services%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_balance numeric;
  v_applied numeric;
  v_total numeric;
  v_remaining numeric;
  v_existing_split uuid;
  v_client_id uuid;
  v_campaign_client_id uuid;
  v_method_label text;
  v_customer_note text;
  v_utr text := upper(trim(coalesce(p_utr,'')));
  v_reference text := upper(trim(coalesce(p_payment_reference,'')));
BEGIN
  IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  IF p_user_id IS NULL OR p_intent_id IS NULL OR p_client_request_id IS NULL THEN
    RAISE EXCEPTION 'Checkout identity required';
  END IF;
  -- Recheck account status inside the atomic transaction before any debit.
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id AND is_blocked IS TRUE) THEN
    RAISE EXCEPTION 'Account blocked';
  END IF;
  IF v_reference !~ '^SR-[A-Z0-9-]{8,40}$'
     OR v_utr !~ '^[A-Z0-9-]{8,80}$' THEN
    RAISE EXCEPTION 'Invalid payment reference';
  END IF;
  IF p_payment_method NOT IN ('upi','bank_transfer','usdt_trc20') THEN
    RAISE EXCEPTION 'Unsupported payment method';
  END IF;
  IF p_expected_wallet IS NULL OR p_expected_wallet < 0 OR
     p_expected_wallet <> round(p_expected_wallet,2) THEN
    RAISE EXCEPTION 'Invalid expected wallet amount';
  END IF;
  -- Prevent concurrent submissions sharing a UTR from both passing uniqueness checks.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_utr, 0));

  SELECT * INTO v_intent FROM public.checkout_intents
  WHERE id=p_intent_id AND user_id=p_user_id
    AND client_request_id=p_client_request_id::text
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Checkout intent not found'; END IF;
  IF v_intent.status = 'completed' THEN
    SELECT * INTO v_order FROM public.orders
    WHERE id=v_intent.order_id AND user_id=p_user_id
      AND client_request_id=p_client_request_id;
    IF NOT FOUND OR v_order.payment_status <> 'verification_pending'
       OR position('UTR: '||v_utr||'.' IN coalesce(v_order.customer_note,'')) = 0
       OR position('Payment Ref: '||v_reference||'.' IN coalesce(v_order.customer_note,'')) = 0
       OR v_order.customer_note NOT LIKE (CASE p_payment_method
         WHEN 'bank_transfer' THEN 'Bank transfer (IMPS/NEFT)'
         WHEN 'usdt_trc20' THEN 'USDT (TRC20)'
         ELSE 'UPI' END) || ' payment submitted for verification.%' THEN
      RAISE EXCEPTION 'Checkout already completed by different payment';
    END IF;
    RETURN jsonb_build_object('id',v_order.id,'public_order_id',v_order.public_order_id,
      'status',v_order.status,'payment_status',v_order.payment_status,'duplicate',true);
  END IF;
  IF v_intent.status <> 'created' OR v_intent.expires_at <= now() THEN
    RAISE EXCEPTION 'Checkout session expired or unavailable';
  END IF;
  IF v_intent.currency <> 'INR' OR v_intent.total_paise <= 0
     OR v_intent.quantity <= 0 OR v_intent.service_id IS NULL THEN
    RAISE EXCEPTION 'Invalid checkout amount or service';
  END IF;

  SELECT * INTO v_service FROM public.services
  WHERE id=v_intent.service_id AND status='active'
    AND is_active IS TRUE AND accepts_new_orders IS TRUE
    AND coalesce(health_status,'stable') <> 'paused'
    AND rate IS NOT NULL AND rate > 0
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Service unavailable'; END IF;
  IF v_intent.quantity < v_service.min OR v_intent.quantity > v_service.max THEN
    RAISE EXCEPTION 'Service quantity unavailable';
  END IF;
  v_client_id:=v_intent.client_id;
  IF v_client_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.customer_clients WHERE id=v_client_id AND user_id=p_user_id
  ) THEN
    RAISE EXCEPTION 'Customer client unavailable';
  END IF;
  IF v_intent.campaign_id IS NOT NULL THEN
    SELECT client_id INTO v_campaign_client_id FROM public.campaigns
      WHERE id=v_intent.campaign_id AND user_id=p_user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Customer campaign unavailable'; END IF;
    IF v_campaign_client_id IS NOT NULL THEN
      IF v_client_id IS NOT NULL AND v_client_id <> v_campaign_client_id THEN
        RAISE EXCEPTION 'Campaign client mismatch';
      END IF;
      v_client_id:=v_campaign_client_id;
    END IF;
  END IF;

  IF EXISTS(SELECT 1 FROM public.orders
            WHERE user_id=p_user_id AND client_request_id=p_client_request_id) THEN
    RAISE EXCEPTION 'Checkout request already used';
  END IF;
  IF EXISTS(SELECT 1 FROM public.orders
    WHERE customer_note ILIKE '%UTR: '||v_utr||'.%') OR EXISTS(
      SELECT 1 FROM public.transactions WHERE upper(provider_payment_id)=v_utr
  ) THEN
    RAISE EXCEPTION 'Payment reference already submitted';
  END IF;
  -- Do not double debit an incomplete checkout created by the older RPC.
  SELECT id INTO v_existing_split FROM public.transactions
    WHERE user_id=p_user_id AND provider_payment_id='wallet-split:'||p_intent_id::text
    FOR UPDATE;
  IF FOUND THEN
    RAISE EXCEPTION 'Existing wallet split requires manual reconciliation';
  END IF;

  v_total:=v_intent.total_paise::numeric/100;
  SELECT balance INTO v_balance FROM public.profiles
    WHERE id=p_user_id FOR UPDATE;
  IF NOT FOUND OR v_balance IS NULL OR v_balance < 0 THEN
    RAISE EXCEPTION 'Customer wallet unavailable';
  END IF;
  -- Wallet debits must use currency precision even if a legacy balance has extra decimals.
  v_applied:=round(least(v_balance,v_total),2);
  IF round(v_applied,2) <> p_expected_wallet THEN
    RAISE EXCEPTION 'Wallet balance changed; refresh checkout';
  END IF;
  v_remaining:=round(v_total-v_applied,2);
  IF v_remaining <= 0 THEN
    RAISE EXCEPTION 'Wallet covers full order; use wallet-only checkout';
  END IF;

  v_method_label:=CASE p_payment_method
    WHEN 'bank_transfer' THEN 'Bank transfer (IMPS/NEFT)'
    WHEN 'usdt_trc20' THEN 'USDT (TRC20)'
    ELSE 'UPI'
  END;
  v_customer_note:=v_method_label||' payment submitted for verification. Payment Ref: '||
    v_reference||'. UTR: '||v_utr||'. Wallet applied: INR '||
    to_char(v_applied,'FM999999999990.00')||'. External amount: INR '||
    to_char(v_remaining,'FM999999999990.00')||'.';

  IF v_applied > 0 THEN
    UPDATE public.profiles SET balance=balance-v_applied,updated_at=now()
      WHERE id=p_user_id;
    INSERT INTO public.transactions(user_id,type,amount,status,description,provider_payment_id)
      VALUES(p_user_id,'debit',v_applied,'completed',
        'Wallet applied to split order payment','wallet-split:'||p_intent_id::text);
  END IF;

  INSERT INTO public.orders (
    user_id,service_id,service_name,platform,link,quantity,unit_price,
    charge,status,payment_status,package_name,client_request_id,notes,customer_note,
    client_id,campaign_id
  ) VALUES (
    p_user_id,v_service.id,v_service.name,v_service.platform,v_intent.destination_link,
    v_intent.quantity,round((v_total*1000)/v_intent.quantity,4),
    v_total,'pending','verification_pending',coalesce(v_intent.package_name,'Custom'),
    p_client_request_id,v_intent.notes,v_customer_note,v_client_id,v_intent.campaign_id
  ) RETURNING * INTO v_order;

  UPDATE public.checkout_intents
    SET status='completed',order_id=v_order.id,completed_at=now(),updated_at=now()
    WHERE id=v_intent.id AND status='created';
  IF NOT FOUND THEN RAISE EXCEPTION 'Checkout intent state changed'; END IF;

  RETURN jsonb_build_object('id',v_order.id,'public_order_id',v_order.public_order_id,
    'status',v_order.status,'payment_status',v_order.payment_status,
    'wallet_applied',v_applied,'remaining',v_remaining,'duplicate',false);
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_manual_payment_order_atomic(uuid,uuid,uuid,text,text,text,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_manual_payment_order_atomic(uuid,uuid,uuid,text,text,text,numeric) TO service_role;

ALTER FUNCTION public.submit_manual_payment_order_atomic(uuid,uuid,uuid,text,text,text,numeric) OWNER TO postgres;
INSERT INTO rpc_expected VALUES ('public.submit_manual_payment_order_atomic(uuid,uuid,uuid,text,text,text,numeric)','ca5c65df0f3eaed772a42e9f80778e16',false);
DO $verify$
DECLARE r record; p oid;
BEGIN
 FOR r IN SELECT * FROM rpc_expected LOOP
  p:=to_regprocedure(r.signature);
  IF p IS NULL OR md5(pg_get_functiondef(p)) IS DISTINCT FROM r.fingerprint THEN RAISE EXCEPTION 'FUNCTION_FINGERPRINT_MISMATCH: %',r.signature; END IF;
  IF has_function_privilege('anon',p,'EXECUTE') OR has_function_privilege('authenticated',p,'EXECUTE') IS DISTINCT FROM r.authenticated_allowed OR NOT has_function_privilege('service_role',p,'EXECUTE') THEN RAISE EXCEPTION 'FUNCTION_ACL_MISMATCH: %',r.signature; END IF;
 END LOOP;
 RAISE NOTICE 'PASS: six exact production function fingerprints and effective execute grants';
 RAISE NOTICE 'PASS: checkout body hash %', (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.submit_manual_payment_order_atomic(uuid,uuid,uuid,text,text,text,numeric)'));
END $verify$;
-- No checkout, payment, debit or refund function invoked.
ROLLBACK;
DO $post$ BEGIN
 IF to_regprocedure('public.submit_manual_payment_order_atomic(uuid,uuid,uuid,text,text,text,numeric)') IS NOT NULL THEN RAISE EXCEPTION 'ROLLBACK_FAILED'; END IF;
 RAISE NOTICE 'PASS: temporary checkout function removed by rollback';
END $post$;
SELECT proname,md5(pg_get_functiondef(oid)) AS fingerprint,has_function_privilege('anon',oid,'EXECUTE') AS anon_execute,has_function_privilege('authenticated',oid,'EXECUTE') AS authenticated_execute,has_function_privilege('service_role',oid,'EXECUTE') AS service_execute FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('admin_adjust_balance','admin_credit_reward','admin_refund_wallet_payment','admin_review_payment','apply_wallet_to_manual_checkout','submit_manual_payment_order_atomic') ORDER BY proname;
