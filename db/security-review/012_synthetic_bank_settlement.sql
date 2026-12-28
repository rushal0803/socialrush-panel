\set ON_ERROR_STOP on
-- Synthetic settlement rehearsal, not a migration or production RPC.
BEGIN;
DO $guard$ BEGIN
 IF current_database()<>'socialrush_bank_receipt_fixture' OR inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'DISPOSABLE_BANK_RECEIPT_FIXTURE_REQUIRED'; END IF;
END $guard$;
CREATE TABLE bank_receipt_fixture.wallets(
 user_id uuid PRIMARY KEY,balance_paise bigint NOT NULL CHECK(balance_paise BETWEEN 0 AND 999999999999),blocked boolean NOT NULL);
CREATE TABLE bank_receipt_fixture.payment_states(
 domain text NOT NULL,record_id uuid NOT NULL,state text NOT NULL CHECK(state IN ('pending','paid')),
 order_total_paise bigint, wallet_applied_paise bigint,
 PRIMARY KEY(domain,record_id), FOREIGN KEY(domain,record_id) REFERENCES bank_receipt_fixture.expectations(domain,record_id),
 CHECK((domain='wallet' AND order_total_paise IS NULL AND wallet_applied_paise IS NULL) OR
 (domain='order' AND order_total_paise IS NOT NULL AND wallet_applied_paise IS NOT NULL AND order_total_paise> wallet_applied_paise AND wallet_applied_paise>=0)));
CREATE TABLE bank_receipt_fixture.settlements(
 reference text PRIMARY KEY REFERENCES bank_receipt_fixture.claims(reference),
 domain text NOT NULL,record_id uuid NOT NULL,user_id uuid NOT NULL,amount_paise bigint NOT NULL CHECK(amount_paise>0),
 UNIQUE(domain,record_id), FOREIGN KEY(domain,record_id) REFERENCES bank_receipt_fixture.payment_states(domain,record_id));
ALTER TABLE bank_receipt_fixture.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_receipt_fixture.payment_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_receipt_fixture.settlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON bank_receipt_fixture.wallets,bank_receipt_fixture.payment_states,bank_receipt_fixture.settlements FROM PUBLIC,anon,authenticated,service_role;
-- Existing claims made for review cannot silently become settlements.
-- Disable direct claim for the service role after the separate claim test.
REVOKE EXECUTE ON FUNCTION bank_receipt_fixture.claim_receipt(text,uuid,text) FROM service_role;
CREATE FUNCTION bank_receipt_fixture.settle_receipt(p_domain text,p_record uuid,p_reference text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE e bank_receipt_fixture.expectations%rowtype; s bank_receipt_fixture.payment_states%rowtype; l bank_receipt_fixture.settlements%rowtype; c jsonb;
BEGIN
 IF current_database()<>'socialrush_bank_receipt_fixture' OR inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'DISPOSABLE_BANK_RECEIPT_FIXTURE_REQUIRED'; END IF;
 SELECT * INTO e FROM bank_receipt_fixture.expectations WHERE domain=p_domain AND record_id=p_record FOR SHARE;
 IF NOT FOUND OR e.reference IS DISTINCT FROM p_reference THEN RAISE EXCEPTION 'EXPECTATION_MISMATCH'; END IF;
 SELECT * INTO s FROM bank_receipt_fixture.payment_states WHERE domain=p_domain AND record_id=p_record FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_STATE_MISSING'; END IF;
 IF p_domain='order' AND s.order_total_paise-s.wallet_applied_paise IS DISTINCT FROM e.amount_paise THEN RAISE EXCEPTION 'EXTERNAL_AMOUNT_MISMATCH'; END IF;
 SELECT * INTO l FROM bank_receipt_fixture.settlements WHERE reference=p_reference;
 IF FOUND THEN
  IF (l.domain,l.record_id,l.user_id,l.amount_paise) IS DISTINCT FROM (e.domain,e.record_id,e.user_id,e.amount_paise) OR s.state<>'paid'
  THEN RAISE EXCEPTION 'SETTLEMENT_CONFLICT'; END IF;
  RETURN jsonb_build_object('duplicate',true,'amountPaise',l.amount_paise);
 END IF;
 IF s.state<>'pending' THEN RAISE EXCEPTION 'PAYMENT_NOT_PENDING'; END IF;
 c:=bank_receipt_fixture.claim_receipt(p_domain,p_record,p_reference);
 IF c->>'duplicate' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'UNSETTLED_PRIOR_CLAIM'; END IF;
 IF p_domain='wallet' THEN
  UPDATE bank_receipt_fixture.wallets SET balance_paise=balance_paise+e.amount_paise
  WHERE user_id=e.user_id AND blocked IS FALSE AND balance_paise<=999999999999-e.amount_paise;
  IF NOT FOUND THEN RAISE EXCEPTION 'WALLET_UNAVAILABLE'; END IF;
 END IF;
 INSERT INTO bank_receipt_fixture.settlements VALUES(p_reference,e.domain,e.record_id,e.user_id,e.amount_paise);
 UPDATE bank_receipt_fixture.payment_states SET state='paid' WHERE domain=p_domain AND record_id=p_record;
 RETURN jsonb_build_object('duplicate',false,'amountPaise',e.amount_paise);
END $fn$;
REVOKE ALL ON FUNCTION bank_receipt_fixture.settle_receipt(text,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bank_receipt_fixture.settle_receipt(text,uuid,text) TO service_role;
COMMIT;
