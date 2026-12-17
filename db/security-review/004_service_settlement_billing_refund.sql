-- REVIEW ONLY. Not a migration; only permitted in the disposable regression database.
BEGIN;
DO $guard$ BEGIN
 IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.credit_wallet_payment_system(text,text)') AND prosecdef AND md5(replace(prosrc,chr(13),''))='373bae58f7f8aa286febfaf16f101e7d') THEN RAISE EXCEPTION 'BASELINE_DRIFT_WALLET_SETTLEMENT'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.credit_wallet_payment_system(p_provider_order_id text,p_provider_payment_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE t public.transactions%rowtype;
BEGIN
 IF nullif(trim(p_provider_order_id),'') IS NULL OR nullif(trim(p_provider_payment_id),'') IS NULL OR p_provider_order_id<>trim(p_provider_order_id) OR p_provider_payment_id<>trim(p_provider_payment_id) THEN RAISE EXCEPTION 'PAYMENT_REFERENCE_INVALID'; END IF;
 SELECT * INTO t FROM public.transactions WHERE provider_order_id=p_provider_order_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_NOT_FOUND'; END IF;
 IF t.type IS DISTINCT FROM 'credit' OR t.payment_method IS NULL OR t.payment_method NOT IN ('cashfree','razorpay') OR t.amount IS NULL OR t.amount::text IN ('NaN','Infinity','-Infinity') OR t.amount<=0 OR t.amount<>round(t.amount,2) THEN RAISE EXCEPTION 'PAYMENT_SNAPSHOT_INVALID'; END IF;
 IF t.status='completed' THEN
  IF t.provider_payment_id IS DISTINCT FROM p_provider_payment_id THEN RAISE EXCEPTION 'PAYMENT_REPLAY_CONFLICT'; END IF;
  RETURN;
 END IF;
 IF t.status IS DISTINCT FROM 'pending' OR t.provider_payment_id IS NOT NULL THEN RAISE EXCEPTION 'PAYMENT_STATE_INVALID'; END IF;
 UPDATE public.profiles SET balance=balance+t.amount WHERE id=t.user_id AND balance IS NOT NULL AND balance::text NOT IN ('NaN','Infinity','-Infinity') AND balance>=0;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_PROFILE_INVALID'; END IF;
 UPDATE public.transactions SET status='completed',provider_payment_id=p_provider_payment_id WHERE id=t.id;
END $fn$;
-- Existing function still requires authenticated gateway evidence from the server.
-- New review wrapper validates trusted capture against the locked snapshot atomically.
CREATE SCHEMA billing_review;
REVOKE ALL ON SCHEMA billing_review FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA billing_review TO service_role;
CREATE FUNCTION billing_review.settle_wallet(p_order text,p_payment text,p_gateway text,p_paise bigint,p_currency text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE t public.transactions%rowtype;
BEGIN
 SELECT * INTO t FROM public.transactions WHERE provider_order_id=p_order FOR UPDATE;
 IF NOT FOUND OR p_gateway IS NULL OR p_gateway NOT IN ('cashfree','razorpay') OR t.payment_method IS DISTINCT FROM p_gateway OR p_currency IS DISTINCT FROM 'INR' OR p_paise IS NULL OR p_paise<=0 OR t.amount*100 IS DISTINCT FROM p_paise::numeric THEN RAISE EXCEPTION 'CAPTURE_SNAPSHOT_MISMATCH'; END IF;
 PERFORM public.credit_wallet_payment_system(p_order,p_payment);
END $fn$;
CREATE TABLE billing_review.invoices(
 id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES public.profiles(id),period_id text NOT NULL CHECK(length(period_id) BETWEEN 1 AND 128),
 plan_id text NOT NULL CHECK(plan_id IN ('creator','business','agency')),provider text NOT NULL CHECK(provider IN ('cashfree','razorpay')),
 provider_order_id text NOT NULL CHECK(length(trim(provider_order_id))>0),amount_paise bigint NOT NULL CHECK(amount_paise>0),currency text NOT NULL CHECK(currency='INR'),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','canceled')),UNIQUE(provider,provider_order_id),UNIQUE(user_id,period_id));
CREATE TABLE billing_review.captures(
 invoice_id uuid PRIMARY KEY REFERENCES billing_review.invoices(id),provider text NOT NULL,provider_payment_id text NOT NULL CHECK(length(trim(provider_payment_id))>0),
 amount_paise bigint NOT NULL CHECK(amount_paise>0),currency text NOT NULL CHECK(currency='INR'),UNIQUE(provider,provider_payment_id));
CREATE TABLE billing_review.entitlement_grants(
 invoice_id uuid PRIMARY KEY REFERENCES billing_review.captures(invoice_id),user_id uuid NOT NULL,period_id text NOT NULL,plan_id text NOT NULL,
 UNIQUE(user_id,period_id));
CREATE TABLE billing_review.capture_events(provider text NOT NULL,event_id text NOT NULL CHECK(length(trim(event_id))>0),invoice_id uuid NOT NULL REFERENCES billing_review.captures(invoice_id),PRIMARY KEY(provider,event_id));
CREATE FUNCTION billing_review.settle_subscription(p_invoice uuid,p_provider text,p_order text,p_payment text,p_event text,p_amount bigint,p_currency text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE i billing_review.invoices%rowtype; c billing_review.captures%rowtype; event_invoice uuid; result text;
BEGIN
 SELECT * INTO i FROM billing_review.invoices WHERE id=p_invoice FOR UPDATE;
 IF NOT FOUND OR p_provider IS DISTINCT FROM i.provider OR p_order IS DISTINCT FROM i.provider_order_id OR p_amount IS DISTINCT FROM i.amount_paise OR p_currency IS DISTINCT FROM i.currency OR nullif(trim(p_payment),'') IS NULL OR nullif(trim(p_event),'') IS NULL THEN RAISE EXCEPTION 'INVOICE_EVIDENCE_MISMATCH'; END IF;
 IF i.status='paid' THEN
  SELECT * INTO c FROM billing_review.captures WHERE invoice_id=i.id;
  IF NOT FOUND OR c.provider_payment_id IS DISTINCT FROM p_payment THEN RAISE EXCEPTION 'INVOICE_PAYMENT_CONFLICT'; END IF;
  result:='duplicate';
 ELSIF i.status='pending' THEN
  INSERT INTO billing_review.captures VALUES(i.id,p_provider,p_payment,p_amount,p_currency);
  INSERT INTO billing_review.entitlement_grants VALUES(i.id,i.user_id,i.period_id,i.plan_id);
  UPDATE billing_review.invoices SET status='paid' WHERE id=i.id;
  result:='settled';
 ELSE RAISE EXCEPTION 'INVOICE_NOT_PENDING'; END IF;
 INSERT INTO billing_review.capture_events VALUES(p_provider,p_event,i.id) ON CONFLICT DO NOTHING;
 SELECT invoice_id INTO event_invoice FROM billing_review.capture_events WHERE provider=p_provider AND event_id=p_event;
 IF event_invoice IS DISTINCT FROM i.id THEN RAISE EXCEPTION 'CAPTURE_EVENT_CONFLICT'; END IF;
 RETURN result;
END $fn$;
-- Separate review-only refund reservation. Holds funds before any hypothetical external call.
CREATE TABLE billing_review.refund_operations(
 operation_id uuid PRIMARY KEY,transaction_id uuid NOT NULL UNIQUE REFERENCES public.transactions(id),user_id uuid NOT NULL,amount numeric(14,2) NOT NULL CHECK(amount>0),
 provider text NOT NULL CHECK(provider IN ('razorpay','cashfree')),payment_id text NOT NULL,
 state text NOT NULL CHECK(state IN ('reserved','uncertain','completed','released')),refund_id text,UNIQUE(provider,refund_id),
 CHECK((state='completed')=(refund_id IS NOT NULL)));
CREATE FUNCTION billing_review.reserve_refund(p_operation uuid,p_transaction uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE t public.transactions%rowtype; r billing_review.refund_operations%rowtype;
BEGIN
 IF p_operation IS NULL OR p_transaction IS NULL THEN RAISE EXCEPTION 'REFUND_REFERENCE_INVALID'; END IF;
 SELECT * INTO t FROM public.transactions WHERE id=p_transaction FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'REFUND_TRANSACTION_MISSING'; END IF;
 SELECT * INTO r FROM billing_review.refund_operations WHERE transaction_id=t.id;
 IF FOUND THEN
  IF r.operation_id IS DISTINCT FROM p_operation THEN RAISE EXCEPTION 'REFUND_OPERATION_CONFLICT'; END IF;
  RETURN r.state;
 END IF;
 IF t.type IS DISTINCT FROM 'credit' OR t.status IS DISTINCT FROM 'completed' OR t.payment_method IS NULL OR t.payment_method NOT IN ('cashfree','razorpay') OR nullif(trim(t.provider_payment_id),'') IS NULL OR t.provider_refund_id IS NOT NULL OR t.amount IS NULL OR t.amount::text IN ('NaN','Infinity','-Infinity') OR t.amount<=0 OR t.amount<>round(t.amount,2) THEN RAISE EXCEPTION 'REFUND_SNAPSHOT_INVALID'; END IF;
 UPDATE public.profiles SET balance=balance-t.amount WHERE id=t.user_id AND balance>=t.amount AND balance::text NOT IN ('NaN','Infinity','-Infinity');
 IF NOT FOUND THEN RAISE EXCEPTION 'REFUND_FUNDS_UNAVAILABLE'; END IF;
 INSERT INTO billing_review.refund_operations VALUES(p_operation,t.id,t.user_id,t.amount,t.payment_method,t.provider_payment_id,'reserved',NULL);
 RETURN 'reserved';
END $fn$;
-- Trusted reconciliation evidence ONLY: unknown outcomes retain the hold, never retry blindly.
CREATE FUNCTION billing_review.reconcile_refund(p_operation uuid,p_provider text,p_payment text,p_paise bigint,p_outcome text,p_refund text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE r billing_review.refund_operations%rowtype; t public.transactions%rowtype;
BEGIN
 SELECT * INTO r FROM billing_review.refund_operations WHERE operation_id=p_operation FOR UPDATE;
 IF NOT FOUND OR r.provider IS DISTINCT FROM p_provider OR r.payment_id IS DISTINCT FROM p_payment OR r.amount*100 IS DISTINCT FROM p_paise::numeric OR p_outcome IS NULL OR p_outcome NOT IN ('unknown','confirmed_refund','confirmed_no_refund') OR (p_outcome='confirmed_refund' AND nullif(trim(p_refund),'') IS NULL) OR (p_outcome<>'confirmed_refund' AND p_refund IS NOT NULL) THEN RAISE EXCEPTION 'REFUND_EVIDENCE_MISMATCH'; END IF;
 IF r.state='completed' THEN
  IF p_outcome='confirmed_refund' AND r.refund_id=p_refund THEN RETURN 'completed'; END IF;
  RAISE EXCEPTION 'REFUND_TERMINAL_CONFLICT';
 ELSIF r.state='released' THEN
  IF p_outcome='confirmed_no_refund' THEN RETURN 'released'; END IF;
  RAISE EXCEPTION 'REFUND_TERMINAL_CONFLICT';
 END IF;
 IF p_outcome='unknown' THEN UPDATE billing_review.refund_operations SET state='uncertain' WHERE operation_id=r.operation_id; RETURN 'uncertain'; END IF;
 SELECT * INTO t FROM public.transactions WHERE id=r.transaction_id FOR UPDATE;
 IF NOT FOUND OR t.status IS DISTINCT FROM 'completed' OR t.user_id IS DISTINCT FROM r.user_id OR t.amount IS DISTINCT FROM r.amount OR t.payment_method IS DISTINCT FROM r.provider OR t.provider_payment_id IS DISTINCT FROM r.payment_id OR t.provider_refund_id IS NOT NULL THEN RAISE EXCEPTION 'REFUND_TRANSACTION_CHANGED'; END IF;
 IF p_outcome='confirmed_no_refund' THEN
  UPDATE public.profiles SET balance=balance+r.amount WHERE id=r.user_id AND balance IS NOT NULL AND balance::text NOT IN ('NaN','Infinity','-Infinity');
  IF NOT FOUND THEN RAISE EXCEPTION 'REFUND_PROFILE_MISSING'; END IF;
  UPDATE billing_review.refund_operations SET state='released' WHERE operation_id=r.operation_id; RETURN 'released';
 END IF;
 UPDATE public.transactions SET status='cancelled',provider_refund_id=p_refund WHERE id=t.id;
 INSERT INTO public.transactions(user_id,amount,type,status,payment_method,provider_refund_id,description,metadata)
 VALUES(r.user_id,r.amount,'refund','completed',r.provider,p_refund,'Review fixture refund',jsonb_build_object('operation_id',r.operation_id,'transaction_id',t.id));
 UPDATE billing_review.refund_operations SET state='completed',refund_id=p_refund WHERE operation_id=r.operation_id;
 RETURN 'completed';
END $fn$;
ALTER TABLE billing_review.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_review.captures ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_review.entitlement_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_review.capture_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_review.refund_operations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA billing_review FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA billing_review FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA billing_review TO service_role;
COMMIT;
