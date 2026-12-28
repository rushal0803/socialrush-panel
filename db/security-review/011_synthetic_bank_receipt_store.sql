\set ON_ERROR_STOP on
-- Disposable fixture only. No public API, real receipt source or settlement.
BEGIN;
DO $guard$ BEGIN
 IF current_database()<>'socialrush_bank_receipt_fixture' OR inet_server_addr() IS NOT NULL
 THEN RAISE EXCEPTION 'DISPOSABLE_BANK_RECEIPT_FIXTURE_REQUIRED'; END IF;
END $guard$;
CREATE SCHEMA bank_receipt_fixture;
REVOKE ALL ON SCHEMA bank_receipt_fixture FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA bank_receipt_fixture TO service_role;
CREATE TABLE bank_receipt_fixture.accounts(
 id text PRIMARY KEY CHECK(id~'^fixture-[a-z0-9-]{1,70}$'));
INSERT INTO bank_receipt_fixture.accounts VALUES ('fixture-account-a');
CREATE TABLE bank_receipt_fixture.batches(
 batch_key text PRIMARY KEY CHECK(batch_key~'^[0-9a-f]{64}$'),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='array'),
 row_count integer NOT NULL CHECK(row_count BETWEEN 1 AND 1000));
CREATE TABLE bank_receipt_fixture.receipts(
 reference text PRIMARY KEY CHECK(reference~'^FIXTURE-[A-Z0-9-]{1,64}$'),
 source_id text NOT NULL UNIQUE CHECK(source_id~'^fixture-[a-z0-9-]{1,70}$'),
 account_id text NOT NULL REFERENCES bank_receipt_fixture.accounts(id),
 batch_key text NOT NULL REFERENCES bank_receipt_fixture.batches(batch_key),
 method text NOT NULL CHECK(method IN ('manual_upi','manual_bank_transfer')),
 currency text NOT NULL CHECK(currency='INR'),
 amount_paise bigint NOT NULL CHECK(amount_paise BETWEEN 1 AND 999999999999),
 settled_at_ms bigint NOT NULL CHECK(settled_at_ms BETWEEN 1 AND 253402300799999));
CREATE TABLE bank_receipt_fixture.expectations(
 domain text NOT NULL CHECK(domain IN ('wallet','order')),
 record_id uuid NOT NULL, user_id uuid NOT NULL,
 reference text NOT NULL CHECK(reference~'^FIXTURE-[A-Z0-9-]{1,64}$'),
 method text NOT NULL CHECK(method IN ('manual_upi','manual_bank_transfer')),
 account_id text NOT NULL REFERENCES bank_receipt_fixture.accounts(id),
 amount_paise bigint NOT NULL CHECK(amount_paise BETWEEN 1 AND 999999999999),
 PRIMARY KEY(domain,record_id));
CREATE TABLE bank_receipt_fixture.claims(
 reference text PRIMARY KEY REFERENCES bank_receipt_fixture.receipts(reference),
 domain text NOT NULL, record_id uuid NOT NULL,
 FOREIGN KEY(domain,record_id) REFERENCES bank_receipt_fixture.expectations(domain,record_id),
 UNIQUE(domain,record_id));
-- Expectations are synthetic server fixtures, not supplied by import or claim caller.
INSERT INTO bank_receipt_fixture.expectations VALUES
 ('wallet','00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000201','FIXTURE-UPI-001','manual_upi','fixture-account-a',50000),
 ('order','00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000202','FIXTURE-UPI-001','manual_upi','fixture-account-a',50000),
 ('order','00000000-0000-4000-8000-000000000103','00000000-0000-4000-8000-000000000202','FIXTURE-BANK-002','manual_bank_transfer','fixture-account-a',125025),
 ('wallet','00000000-0000-4000-8000-000000000104','00000000-0000-4000-8000-000000000203','FIXTURE-BANK-002','manual_bank_transfer','fixture-account-a',125026);
ALTER TABLE bank_receipt_fixture.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_receipt_fixture.batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_receipt_fixture.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_receipt_fixture.expectations ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_receipt_fixture.claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA bank_receipt_fixture FROM PUBLIC,anon,authenticated,service_role;
-- These functions are available only to the disposable service role. No API exposure.
CREATE FUNCTION bank_receipt_fixture.stage_batch(p_key text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE canonical jsonb; prior jsonb; r jsonb; n integer; inserted integer;
BEGIN
 IF current_database()<>'socialrush_bank_receipt_fixture' OR inet_server_addr() IS NOT NULL
 THEN RAISE EXCEPTION 'DISPOSABLE_BANK_RECEIPT_FIXTURE_REQUIRED'; END IF;
 IF p_key IS NULL OR p_key!~'^[0-9a-f]{64}$' OR jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR octet_length(p_rows::text)>524288
 THEN RAISE EXCEPTION 'INVALID_BATCH'; END IF;
 n:=jsonb_array_length(p_rows);
 IF n NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'INVALID_BATCH'; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
  IF jsonb_typeof(r) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_ROW'; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(r))<>9
   OR NOT (r ?& ARRAY['sourceId','receivingAccountId','reference','method','currency','amountPaise','direction','status','settledAtMs'])
   OR EXISTS(SELECT 1 FROM jsonb_each(r) e WHERE jsonb_typeof(e.value) IS DISTINCT FROM
      CASE WHEN e.key IN ('amountPaise','settledAtMs') THEN 'number' ELSE 'string' END)
   OR r->>'sourceId' !~ '^fixture-[a-z0-9-]{1,70}$'
   OR r->>'reference' !~ '^FIXTURE-[A-Z0-9-]{1,64}$'
   OR r->>'method' NOT IN ('manual_upi','manual_bank_transfer')
   OR r->>'currency'<>'INR' OR r->>'direction'<>'credit' OR r->>'status'<>'settled'
   OR NOT EXISTS(SELECT 1 FROM bank_receipt_fixture.accounts WHERE id=r->>'receivingAccountId')
   OR r->>'amountPaise' !~ '^[1-9][0-9]{0,11}$'
   OR r->>'settledAtMs' !~ '^[1-9][0-9]{0,14}$'
  THEN RAISE EXCEPTION 'INVALID_ROW'; END IF;
  -- Fixed time policy for synthetic fixture; no caller-controlled freshness bypass.
  IF (r->>'settledAtMs')::bigint NOT BETWEEN 1797336000000 AND 1797422400000
  THEN RAISE EXCEPTION 'INVALID_ROW'; END IF;
 END LOOP;
 IF (SELECT count(DISTINCT value->>'sourceId') FROM jsonb_array_elements(p_rows))<>n
 OR (SELECT count(DISTINCT value->>'reference') FROM jsonb_array_elements(p_rows))<>n
 THEN RAISE EXCEPTION 'DUPLICATE_ROW'; END IF;
 SELECT jsonb_agg(value ORDER BY value->>'sourceId' COLLATE "C") INTO canonical FROM jsonb_array_elements(p_rows);
 -- Caller digest is a replay key, not authenticity proof. Compare canonical payload too.
 INSERT INTO bank_receipt_fixture.batches VALUES(p_key,canonical,n) ON CONFLICT(batch_key) DO NOTHING;
 GET DIAGNOSTICS inserted=ROW_COUNT;
 IF inserted=0 THEN
  SELECT payload INTO prior FROM bank_receipt_fixture.batches WHERE batch_key=p_key FOR UPDATE;
  IF prior IS DISTINCT FROM canonical THEN RAISE EXCEPTION 'BATCH_KEY_CONFLICT'; END IF;
  RETURN jsonb_build_object('duplicate',true,'accepted',0);
 END IF;
 -- Any overlap, including a concurrent import, rolls the entire batch back.
 BEGIN
  INSERT INTO bank_receipt_fixture.receipts(reference,source_id,account_id,batch_key,method,currency,amount_paise,settled_at_ms)
  SELECT value->>'reference',value->>'sourceId',value->>'receivingAccountId',p_key,value->>'method',value->>'currency',
  (value->>'amountPaise')::bigint,(value->>'settledAtMs')::bigint FROM jsonb_array_elements(canonical);
 EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'RECEIPT_CONFLICT'; END;
 RETURN jsonb_build_object('duplicate',false,'accepted',n);
END $fn$;
CREATE FUNCTION bank_receipt_fixture.claim_receipt(p_domain text,p_record uuid,p_reference text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE e bank_receipt_fixture.expectations%rowtype; r bank_receipt_fixture.receipts%rowtype; c bank_receipt_fixture.claims%rowtype; inserted integer;
BEGIN
 IF current_database()<>'socialrush_bank_receipt_fixture' OR inet_server_addr() IS NOT NULL
 THEN RAISE EXCEPTION 'DISPOSABLE_BANK_RECEIPT_FIXTURE_REQUIRED'; END IF;
 IF p_domain IS NULL OR p_domain NOT IN ('wallet','order') OR p_record IS NULL OR p_reference IS NULL OR p_reference !~ '^FIXTURE-[A-Z0-9-]{1,64}$'
 THEN RAISE EXCEPTION 'INVALID_CLAIM'; END IF;
 SELECT * INTO e FROM bank_receipt_fixture.expectations WHERE domain=p_domain AND record_id=p_record FOR SHARE;
 IF NOT FOUND OR e.reference IS DISTINCT FROM p_reference THEN RAISE EXCEPTION 'EXPECTATION_MISMATCH'; END IF;
 SELECT * INTO r FROM bank_receipt_fixture.receipts WHERE reference=p_reference FOR UPDATE;
 IF NOT FOUND OR (r.method,r.account_id,r.amount_paise) IS DISTINCT FROM (e.method,e.account_id,e.amount_paise)
 THEN RAISE EXCEPTION 'RECEIPT_MISMATCH'; END IF;
 INSERT INTO bank_receipt_fixture.claims VALUES(p_reference,p_domain,p_record) ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS inserted=ROW_COUNT;
 IF inserted=0 THEN
  SELECT * INTO c FROM bank_receipt_fixture.claims WHERE reference=p_reference;
  IF NOT FOUND OR (c.domain,c.record_id) IS DISTINCT FROM (p_domain,p_record)
  THEN RAISE EXCEPTION 'RECEIPT_ALREADY_CLAIMED'; END IF;
 END IF;
 RETURN jsonb_build_object('duplicate',inserted=0,'reference',p_reference,'amountPaise',r.amount_paise,'reviewOnly',true);
END $fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA bank_receipt_fixture FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bank_receipt_fixture.stage_batch(text,jsonb),bank_receipt_fixture.claim_receipt(text,uuid,text) TO service_role;
COMMIT;
