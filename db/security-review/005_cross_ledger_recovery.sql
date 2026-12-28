-- REVIEW ONLY: no live migration, no provider adapter.
BEGIN;
DO $guard$ BEGIN IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF; END $guard$;
CREATE TABLE billing_review.payment_claims(
 provider text NOT NULL CHECK(provider IN ('razorpay','cashfree')),payment_id text NOT NULL CHECK(length(trim(payment_id))>0),
 order_id text NOT NULL CHECK(length(trim(order_id))>0),domain text NOT NULL CHECK(domain IN ('wallet','direct','subscription')),
 record_id uuid NOT NULL,user_id uuid NOT NULL,amount_paise bigint NOT NULL CHECK(amount_paise>0),
 PRIMARY KEY(provider,payment_id),UNIQUE(provider,order_id),UNIQUE(domain,record_id));
ALTER TABLE billing_review.payment_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON billing_review.payment_claims FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION billing_review.claim_payment(p_provider text,p_payment text,p_order text,p_domain text,p_record uuid,p_user uuid,p_paise bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE c billing_review.payment_claims%rowtype;
BEGIN
 INSERT INTO billing_review.payment_claims VALUES(p_provider,p_payment,p_order,p_domain,p_record,p_user,p_paise) ON CONFLICT DO NOTHING;
 SELECT * INTO c FROM billing_review.payment_claims WHERE provider=p_provider AND payment_id=p_payment;
 IF NOT FOUND OR (c.order_id,c.domain,c.record_id,c.user_id,c.amount_paise) IS DISTINCT FROM (p_order,p_domain,p_record,p_user,p_paise) THEN RAISE EXCEPTION 'GLOBAL_PAYMENT_CONFLICT'; END IF;
END $fn$;
CREATE FUNCTION billing_review.claim_transaction_capture() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE d text;
BEGIN
 IF NEW.type='credit' AND NEW.status IN ('completed','cancelled') AND NEW.payment_method IN ('razorpay','cashfree') AND NEW.provider_payment_id IS NOT NULL THEN
  IF NEW.amount IS NULL OR NEW.amount::text IN ('NaN','Infinity','-Infinity') OR NEW.amount<=0 OR NEW.amount<>round(NEW.amount,2) THEN RAISE EXCEPTION 'GLOBAL_PAYMENT_AMOUNT_INVALID'; END IF;
  d:=CASE WHEN NEW.metadata ? 'checkout_payment_id' OR NEW.metadata ? 'cashfree_checkout_payment_id' THEN 'direct' ELSE 'wallet' END;
  PERFORM billing_review.claim_payment(NEW.payment_method,NEW.provider_payment_id,NEW.provider_order_id,d,NEW.id,NEW.user_id,(NEW.amount*100)::bigint);
 END IF;
 RETURN NEW;
END $fn$;
CREATE FUNCTION billing_review.claim_subscription_capture() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE i billing_review.invoices%rowtype;
BEGIN
 SELECT * INTO STRICT i FROM billing_review.invoices WHERE id=NEW.invoice_id;
 PERFORM billing_review.claim_payment(NEW.provider,NEW.provider_payment_id,i.provider_order_id,'subscription',i.id,i.user_id,NEW.amount_paise);
 RETURN NEW;
END $fn$;
-- Rehearsal backfill: fail closed on any existing collision, never erase prior ownership.
INSERT INTO billing_review.payment_claims
SELECT payment_method,provider_payment_id,provider_order_id,CASE WHEN metadata ? 'checkout_payment_id' OR metadata ? 'cashfree_checkout_payment_id' THEN 'direct' ELSE 'wallet' END,id,user_id,(amount*100)::bigint
FROM public.transactions WHERE type='credit' AND status IN ('completed','cancelled') AND payment_method IN ('razorpay','cashfree') AND provider_payment_id IS NOT NULL;
INSERT INTO billing_review.payment_claims
SELECT c.provider,c.provider_payment_id,i.provider_order_id,'subscription',i.id,i.user_id,c.amount_paise FROM billing_review.captures c JOIN billing_review.invoices i ON i.id=c.invoice_id;
CREATE TRIGGER review_transaction_capture_claim AFTER INSERT OR UPDATE OF status,provider_payment_id,provider_order_id,payment_method,amount,user_id,type,metadata ON public.transactions FOR EACH ROW EXECUTE FUNCTION billing_review.claim_transaction_capture();
CREATE TRIGGER review_subscription_capture_claim AFTER INSERT ON billing_review.captures FOR EACH ROW EXECUTE FUNCTION billing_review.claim_subscription_capture();
-- Recovery workers only reconcile; no dispatch or external refund retry is authorized.
ALTER TABLE billing_review.refund_operations ADD COLUMN lease_token uuid, ADD COLUMN lease_until timestamptz,
 ADD CONSTRAINT review_lease_pair CHECK((lease_token IS NULL)=(lease_until IS NULL));
CREATE FUNCTION billing_review.claim_refund_recovery(p_operation uuid,p_token uuid,p_seconds integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE r billing_review.refund_operations%rowtype;
BEGIN
 IF p_operation IS NULL OR p_token IS NULL OR p_seconds IS NULL OR p_seconds NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'RECOVERY_LEASE_INVALID'; END IF;
 SELECT * INTO r FROM billing_review.refund_operations WHERE operation_id=p_operation AND state IN ('reserved','uncertain') AND (lease_until IS NULL OR lease_until<=clock_timestamp()) FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE billing_review.refund_operations SET state='uncertain',lease_token=p_token,lease_until=clock_timestamp()+make_interval(secs=>p_seconds) WHERE operation_id=r.operation_id;
 RETURN true;
END $fn$;
CREATE FUNCTION billing_review.finish_refund_recovery(p_operation uuid,p_token uuid,p_provider text,p_payment text,p_paise bigint,p_outcome text,p_refund text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE r billing_review.refund_operations%rowtype; result text;
BEGIN
 SELECT * INTO r FROM billing_review.refund_operations WHERE operation_id=p_operation FOR UPDATE;
 IF NOT FOUND OR p_token IS NULL OR r.lease_token IS DISTINCT FROM p_token OR r.lease_until IS NULL OR r.lease_until<=clock_timestamp() THEN RAISE EXCEPTION 'RECOVERY_LEASE_LOST'; END IF;
 result:=billing_review.reconcile_refund(p_operation,p_provider,p_payment,p_paise,p_outcome,p_refund);
 UPDATE billing_review.refund_operations SET lease_token=NULL,lease_until=NULL WHERE operation_id=p_operation;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION billing_review.claim_payment(text,text,text,text,uuid,uuid,bigint),billing_review.claim_transaction_capture(),billing_review.claim_subscription_capture(),billing_review.claim_refund_recovery(uuid,uuid,integer),billing_review.finish_refund_recovery(uuid,uuid,text,text,bigint,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION billing_review.reconcile_refund(uuid,text,text,bigint,text,text) FROM service_role;
GRANT EXECUTE ON FUNCTION billing_review.claim_refund_recovery(uuid,uuid,integer),billing_review.finish_refund_recovery(uuid,uuid,text,text,bigint,text,text) TO service_role;
COMMIT;
