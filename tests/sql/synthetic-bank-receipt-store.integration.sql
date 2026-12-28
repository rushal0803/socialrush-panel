\set ON_ERROR_STOP on
DO $guard$ BEGIN IF current_database()<>'socialrush_bank_receipt_fixture' OR inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'FIXTURE_REQUIRED'; END IF; END $guard$;
DO $acl$ BEGIN
 IF has_schema_privilege('anon','bank_receipt_fixture','USAGE') OR has_schema_privilege('authenticated','bank_receipt_fixture','USAGE')
 OR has_table_privilege('service_role','bank_receipt_fixture.receipts','INSERT')
 OR has_table_privilege('service_role','bank_receipt_fixture.claims','UPDATE')
 OR has_table_privilege('service_role','bank_receipt_fixture.receipts','SELECT')
 OR has_function_privilege('authenticated','bank_receipt_fixture.stage_batch(text,jsonb)','EXECUTE')
 OR NOT has_function_privilege('service_role','bank_receipt_fixture.claim_receipt(text,uuid,text)','EXECUTE')
 THEN RAISE EXCEPTION 'ACL_FAILURE'; END IF;
END $acl$;
SET ROLE service_role;
DO $test$
DECLARE
 a jsonb:='{"sourceId":"fixture-row-001","receivingAccountId":"fixture-account-a","reference":"FIXTURE-UPI-001","method":"manual_upi","currency":"INR","amountPaise":50000,"direction":"credit","status":"settled","settledAtMs":1797415200000}';
 b jsonb:='{"sourceId":"fixture-row-002","receivingAccountId":"fixture-account-a","reference":"FIXTURE-BANK-002","method":"manual_bank_transfer","currency":"INR","amountPaise":125025,"direction":"credit","status":"settled","settledAtMs":1797418800000}';
 c jsonb;
BEGIN
 IF bank_receipt_fixture.stage_batch(repeat('a',64),jsonb_build_array(a,b)) IS DISTINCT FROM '{"duplicate":false,"accepted":2}'::jsonb THEN RAISE EXCEPTION 'IMPORT_FAILED'; END IF;
 IF bank_receipt_fixture.stage_batch(repeat('a',64),jsonb_build_array(b,a)) IS DISTINCT FROM '{"duplicate":true,"accepted":0}'::jsonb THEN RAISE EXCEPTION 'REPLAY_FAILED'; END IF;
 BEGIN PERFORM bank_receipt_fixture.stage_batch(repeat('a',64),jsonb_build_array(a)); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'BATCH_KEY_CONFLICT' THEN RAISE; END IF; END;
 c:=a||'{"sourceId":"fixture-row-003","reference":"FIXTURE-NEW-003"}';
 BEGIN PERFORM bank_receipt_fixture.stage_batch(repeat('b',64),jsonb_build_array(c,a)); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'RECEIPT_CONFLICT' THEN RAISE; END IF; END;
 BEGIN PERFORM bank_receipt_fixture.stage_batch(repeat('c',64),jsonb_build_array(c,c)); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'DUPLICATE_ROW' THEN RAISE; END IF; END;
 BEGIN PERFORM bank_receipt_fixture.stage_batch(repeat('d',64),jsonb_build_array(c||'{"amountPaise":null}')); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'INVALID_ROW' THEN RAISE; END IF; END;
 BEGIN PERFORM bank_receipt_fixture.stage_batch(repeat('e',64),jsonb_build_array(c||'{"reference":"REAL-12345678"}')); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'INVALID_ROW' THEN RAISE; END IF; END;
 BEGIN PERFORM bank_receipt_fixture.stage_batch(repeat('f',64),jsonb_build_array(c||'{"receivingAccountId":"fixture-other"}')); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'INVALID_ROW' THEN RAISE; END IF; END;
 BEGIN PERFORM bank_receipt_fixture.claim_receipt('wallet','00000000-0000-4000-8000-000000000104','FIXTURE-BANK-002'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'RECEIPT_MISMATCH' THEN RAISE; END IF; END;
 BEGIN PERFORM bank_receipt_fixture.claim_receipt('wallet','00000000-0000-4000-8000-000000000101','FIXTURE-BANK-002'); RAISE EXCEPTION 'UNEXPECTED'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'EXPECTATION_MISMATCH' THEN RAISE; END IF; END;
 IF bank_receipt_fixture.claim_receipt('order','00000000-0000-4000-8000-000000000103','FIXTURE-BANK-002')->>'duplicate' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'CLAIM_FAILED'; END IF;
 IF bank_receipt_fixture.claim_receipt('order','00000000-0000-4000-8000-000000000103','FIXTURE-BANK-002')->>'duplicate' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'CLAIM_REPLAY_FAILED'; END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT count(*) FROM bank_receipt_fixture.batches)<>1 OR (SELECT count(*) FROM bank_receipt_fixture.receipts)<>2
 OR (SELECT count(*) FROM bank_receipt_fixture.claims)<>1 THEN RAISE EXCEPTION 'PARTIAL_WRITE_OR_COUNT_FAILURE'; END IF;
END $test$;
\echo PASS: isolated bank receipt staging, canonical replay, all-or-nothing conflicts, ACL, matching and idempotent claim
