\set ON_ERROR_STOP on
DO $guard$ BEGIN IF current_database()<>'socialrush_bank_receipt_fixture' OR inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'FIXTURE_REQUIRED'; END IF; END $guard$;
INSERT INTO bank_receipt_fixture.wallets VALUES ('00000000-0000-4000-8000-000000000201',10000,false),('00000000-0000-4000-8000-000000000203',0,true);
INSERT INTO bank_receipt_fixture.expectations VALUES
('wallet','00000000-0000-4000-8000-000000000111','00000000-0000-4000-8000-000000000201','FIXTURE-SETTLE-111','manual_upi','fixture-account-a',50000),
('order','00000000-0000-4000-8000-000000000112','00000000-0000-4000-8000-000000000201','FIXTURE-SETTLE-112','manual_upi','fixture-account-a',70000),
('wallet','00000000-0000-4000-8000-000000000113','00000000-0000-4000-8000-000000000203','FIXTURE-SETTLE-113','manual_upi','fixture-account-a',50000),
('wallet','00000000-0000-4000-8000-000000000114','00000000-0000-4000-8000-000000000201','FIXTURE-SETTLE-112','manual_upi','fixture-account-a',70000),
('order','00000000-0000-4000-8000-000000000115','00000000-0000-4000-8000-000000000201','FIXTURE-SETTLE-113','manual_upi','fixture-account-a',50000);
INSERT INTO bank_receipt_fixture.payment_states VALUES
('wallet','00000000-0000-4000-8000-000000000111','pending',NULL,NULL),
('order','00000000-0000-4000-8000-000000000112','pending',100000,30000),
('wallet','00000000-0000-4000-8000-000000000113','pending',NULL,NULL),
('wallet','00000000-0000-4000-8000-000000000114','pending',NULL,NULL),
('order','00000000-0000-4000-8000-000000000115','pending',100000,40000);
DO $acl$ BEGIN
 IF has_function_privilege('service_role','bank_receipt_fixture.claim_receipt(text,uuid,text)','EXECUTE') OR has_function_privilege('authenticated','bank_receipt_fixture.settle_receipt(text,uuid,text)','EXECUTE')
 OR has_table_privilege('service_role','bank_receipt_fixture.wallets','UPDATE') OR NOT has_function_privilege('service_role','bank_receipt_fixture.settle_receipt(text,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'SETTLEMENT_ACL_FAILURE'; END IF;
END $acl$;
SET ROLE service_role;
DO $test$
DECLARE rows jsonb; r jsonb;
BEGIN
 SELECT jsonb_agg(jsonb_build_object('sourceId','fixture-settlement-'||n,'receivingAccountId','fixture-account-a','reference','FIXTURE-SETTLE-'||n,'method','manual_upi','currency','INR','amountPaise',CASE WHEN n=112 THEN 70000 ELSE 50000 END,'direction','credit','status','settled','settledAtMs',1797415200000::bigint)) INTO rows FROM generate_series(111,113) n;
 PERFORM bank_receipt_fixture.stage_batch(repeat('1',64),rows);
 BEGIN PERFORM bank_receipt_fixture.settle_receipt('wallet','00000000-0000-4000-8000-000000000113','FIXTURE-SETTLE-113'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'WALLET_UNAVAILABLE' THEN RAISE; END IF; END;
 BEGIN PERFORM bank_receipt_fixture.settle_receipt('order','00000000-0000-4000-8000-000000000115','FIXTURE-SETTLE-113'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'EXTERNAL_AMOUNT_MISMATCH' THEN RAISE; END IF; END;
 r:=bank_receipt_fixture.settle_receipt('wallet','00000000-0000-4000-8000-000000000111','FIXTURE-SETTLE-111');
 IF r IS DISTINCT FROM '{"duplicate":false,"amountPaise":50000}'::jsonb THEN RAISE EXCEPTION 'WALLET_SETTLEMENT_FAILED'; END IF;
 IF bank_receipt_fixture.settle_receipt('wallet','00000000-0000-4000-8000-000000000111','FIXTURE-SETTLE-111')->>'duplicate' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'REPLAY_FAILED'; END IF;
 IF bank_receipt_fixture.settle_receipt('order','00000000-0000-4000-8000-000000000112','FIXTURE-SETTLE-112')->>'amountPaise' IS DISTINCT FROM '70000' THEN RAISE EXCEPTION 'ORDER_SETTLEMENT_FAILED'; END IF;
 BEGIN PERFORM bank_receipt_fixture.settle_receipt('wallet','00000000-0000-4000-8000-000000000114','FIXTURE-SETTLE-112'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT IN ('SETTLEMENT_CONFLICT','RECEIPT_ALREADY_CLAIMED') THEN RAISE; END IF; END;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT balance_paise FROM bank_receipt_fixture.wallets WHERE user_id='00000000-0000-4000-8000-000000000201')<>60000
 OR (SELECT count(*) FROM bank_receipt_fixture.settlements)<>2
 OR (SELECT count(*) FROM bank_receipt_fixture.payment_states WHERE state='paid')<>2
 OR EXISTS(SELECT 1 FROM bank_receipt_fixture.claims WHERE reference='FIXTURE-SETTLE-113')
 OR (SELECT count(*) FROM bank_receipt_fixture.claims)<>4 THEN RAISE EXCEPTION 'ATOMIC_SETTLEMENT_INVARIANT_FAILED'; END IF;
END $test$;
\echo PASS: synthetic atomic wallet credit, split-order settlement, replay, cross-domain conflict, failed claim rollback and ACL
