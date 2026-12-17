-- Review only: exact direct-payment function definitions used in isolated CI.
BEGIN;
DO $guard$ BEGIN
 IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.complete_checkout_intent_payment_system(uuid,text)') AND prosecdef AND md5(replace(prosrc,chr(13),''))='0e6a7e5b83f99967f7a1ac8064489435') OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.settle_cashfree_checkout_intent_payment_system(text,text)') AND prosecdef AND md5(replace(prosrc,chr(13),''))='36617928ad2cff134b363957f75b681a') THEN RAISE EXCEPTION 'DIRECT_BASELINE_DRIFT'; END IF;
END $guard$;
CREATE TABLE billing_review.late_direct_captures(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),provider text NOT NULL CHECK(provider IN ('razorpay','cashfree')),payment_id text NOT NULL,provider_order_id text NOT NULL,
 payment_row_id uuid NOT NULL,intent_id uuid NOT NULL,user_id uuid NOT NULL,amount_paise bigint NOT NULL CHECK(amount_paise>0),currency text NOT NULL CHECK(currency='INR'),
 reason text NOT NULL,state text NOT NULL DEFAULT 'needs_review' CHECK(state='needs_review'),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(provider,payment_id),UNIQUE(provider,provider_order_id));
ALTER TABLE billing_review.late_direct_captures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON billing_review.late_direct_captures FROM PUBLIC,anon,authenticated,service_role;
-- Evidence must already be independently authenticated by the trusted server.
CREATE FUNCTION billing_review.settle_direct_capture(p_provider text,p_order text,p_payment text,p_paise bigint,p_currency text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE v record; i public.checkout_intents%rowtype; t public.transactions%rowtype; s public.services%rowtype; l billing_review.late_direct_captures%rowtype;
 v_balance numeric; v_reason text; result jsonb;
BEGIN
 IF p_provider IS NULL OR p_provider NOT IN ('razorpay','cashfree') OR nullif(trim(p_order),'') IS NULL OR nullif(trim(p_payment),'') IS NULL OR p_order<>trim(p_order) OR p_payment<>trim(p_payment) OR p_paise IS NULL OR p_paise<=0 OR p_currency IS DISTINCT FROM 'INR' THEN RAISE EXCEPTION 'DIRECT_EVIDENCE_INVALID'; END IF;
 IF p_provider='razorpay' THEN
  SELECT id,checkout_intent_id,user_id,provider_payment_id,status,order_id,amount_paise AS amount,currency,client_request_id,NULL::bigint AS total INTO v FROM public.checkout_intent_payments WHERE provider_order_id=p_order FOR UPDATE;
 ELSE
  SELECT id,checkout_intent_id,user_id,provider_payment_id,status,order_id,required_top_up_paise AS amount,'INR'::text AS currency,NULL::text AS client_request_id,order_total_paise AS total INTO v FROM public.cashfree_checkout_intent_payments WHERE provider_order_id=p_order FOR UPDATE;
 END IF;
 IF NOT FOUND OR v.amount IS DISTINCT FROM p_paise OR v.currency IS DISTINCT FROM p_currency THEN RAISE EXCEPTION 'DIRECT_PAYMENT_SNAPSHOT_MISMATCH'; END IF;
 SELECT * INTO i FROM public.checkout_intents WHERE id=v.checkout_intent_id FOR UPDATE;
 IF NOT FOUND OR i.user_id IS DISTINCT FROM v.user_id OR i.currency IS DISTINCT FROM 'INR' OR i.total_paise IS NULL OR i.total_paise<=0 OR p_paise>i.total_paise OR (p_provider='razorpay' AND i.client_request_id IS DISTINCT FROM v.client_request_id) OR (p_provider='cashfree' AND i.total_paise::bigint IS DISTINCT FROM v.total) THEN RAISE EXCEPTION 'DIRECT_INTENT_SNAPSHOT_MISMATCH'; END IF;
 SELECT * INTO l FROM billing_review.late_direct_captures WHERE provider=p_provider AND provider_order_id=p_order;
 IF FOUND THEN
  IF (l.payment_id,l.payment_row_id,l.intent_id,l.user_id,l.amount_paise,l.currency) IS DISTINCT FROM (p_payment,v.id,i.id,i.user_id,p_paise,p_currency) THEN RAISE EXCEPTION 'LATE_CAPTURE_CONFLICT'; END IF;
  RETURN jsonb_build_object('status','needs_review','receiptId',l.id,'duplicate',true);
 END IF;
 IF v.status='completed' THEN
  IF v.provider_payment_id IS DISTINCT FROM p_payment THEN RAISE EXCEPTION 'DIRECT_PAYMENT_REPLAY_CONFLICT'; END IF;
  SELECT * INTO t FROM public.transactions WHERE provider_order_id=p_order AND provider_payment_id=p_payment AND payment_method=p_provider AND type='credit' AND status IN ('completed','cancelled') AND user_id=v.user_id AND amount*100=p_paise;
  IF FOUND AND v.order_id IS NOT NULL AND i.order_id IS NOT DISTINCT FROM v.order_id AND EXISTS(SELECT 1 FROM public.orders WHERE id=v.order_id AND user_id=v.user_id) THEN
   RETURN jsonb_build_object('status','settled','orderId',v.order_id,'duplicate',true);
  END IF;
  v_reason:='completed_without_matching_ledger';
 ELSIF v.status IS DISTINCT FROM (CASE WHEN p_provider='razorpay' THEN 'created' ELSE 'pending' END) THEN
  v_reason:='payment_not_pending';
 ELSIF v.provider_payment_id IS NOT NULL AND v.provider_payment_id IS DISTINCT FROM p_payment THEN
  RAISE EXCEPTION 'DIRECT_PAYMENT_REPLAY_CONFLICT';
 END IF;
 IF v_reason IS NULL THEN
  IF i.status IS DISTINCT FROM 'created' OR i.expires_at IS NULL OR i.expires_at<=clock_timestamp() THEN v_reason:='intent_not_available';
  ELSIF i.quantity IS NULL OR i.quantity<=0 OR nullif(trim(i.destination_link),'') IS NULL THEN v_reason:='invalid_order_snapshot';
  ELSE
   SELECT * INTO s FROM public.services WHERE id=i.service_id AND status='active' AND accepts_new_orders IS TRUE AND health_status IS DISTINCT FROM 'paused' FOR SHARE;
   IF NOT FOUND THEN v_reason:='service_unavailable'; END IF;
  END IF;
 END IF;
 IF v_reason IS NULL THEN
  SELECT balance INTO v_balance FROM public.profiles WHERE id=i.user_id FOR UPDATE;
  IF NOT FOUND OR v_balance IS NULL OR v_balance::text IN ('NaN','Infinity','-Infinity') OR v_balance<0 OR v_balance*100+p_paise<i.total_paise THEN v_reason:='wallet_shortfall'; END IF;
 END IF;
 IF v_reason IS NOT NULL THEN
  INSERT INTO billing_review.late_direct_captures(provider,payment_id,provider_order_id,payment_row_id,intent_id,user_id,amount_paise,currency,reason)
   VALUES(p_provider,p_payment,p_order,v.id,i.id,i.user_id,p_paise,p_currency,v_reason) RETURNING * INTO l;
  PERFORM billing_review.claim_payment(p_provider,p_payment,p_order,'direct',l.id,i.user_id,p_paise);
  RETURN jsonb_build_object('status','needs_review','receiptId',l.id,'duplicate',false);
 END IF;
 IF p_provider='razorpay' THEN result:=public.complete_checkout_intent_payment_system(v.id,p_payment);
 ELSE result:=public.settle_cashfree_checkout_intent_payment_system(p_order,p_payment); END IF;
 -- Exact captured RPC must have written a matching ledger credit and order.
 IF NOT EXISTS(SELECT 1 FROM public.transactions WHERE provider_order_id=p_order AND provider_payment_id=p_payment AND payment_method=p_provider AND type='credit' AND status='completed' AND user_id=v.user_id AND amount*100=p_paise) THEN RAISE EXCEPTION 'DIRECT_SETTLEMENT_LEDGER_MISSING'; END IF;
 RETURN result||jsonb_build_object('status','settled');
END $fn$;
REVOKE ALL ON FUNCTION billing_review.settle_direct_capture(text,text,text,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION billing_review.settle_direct_capture(text,text,text,bigint,text) TO service_role;
-- Fixture only: enforce the reviewed wrapper instead of direct service-role entry.
REVOKE EXECUTE ON FUNCTION public.complete_checkout_intent_payment_system(uuid,text),public.settle_cashfree_checkout_intent_payment_system(text,text) FROM service_role;
COMMIT;
