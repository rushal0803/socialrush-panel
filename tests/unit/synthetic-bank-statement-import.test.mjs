import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseSyntheticBankStatement,createSyntheticStatementStage} from '../../lib/admin/synthetic-bank-statement-import.mjs';
const csv=readFileSync(new URL('../fixtures/bank-statements/synthetic-receiving-statement.csv',import.meta.url),'utf8');
const policy={receivingAccountIds:['fixture-account-a'],nowMs:Date.parse('2026-12-16T12:00:00.000Z'),maxAgeMs:86400000};
const [header,first,second]=csv.trimEnd().split('\n');
const batch=(...rows)=>[header,...rows].join('\n')+'\n';
const expected={recordId:'00000000-0000-4000-8000-000000000101',userId:'00000000-0000-4000-8000-000000000102',domain:'wallet',method:'manual_upi',currency:'INR',reference:'FIXTURE-UPI-001',amountPaise:50000};
test('synthetic CSV normalizes exact paise and strict UTC, canonical batch replay',()=>{
 const a=parseSyntheticBankStatement(csv,policy);
 assert.equal(a.ok,true);assert.equal(a.rows[0].amountPaise,50000);assert.equal(a.rows[1].amountPaise,125025);
 assert.equal(a.rows[0].settledAtMs,Date.parse('2026-12-16T10:00:00.000Z'));
 assert.equal(parseSyntheticBankStatement(batch(second,first).replaceAll('\n','\r\n'),policy).digest,a.digest);
 const stage=createSyntheticStatementStage(policy);
 assert.equal(stage.importStatement(csv).accepted,2);
 assert.deepEqual(stage.importStatement(batch(second,first)),{ok:true,duplicate:true,accepted:0,digest:a.digest});
 assert.deepEqual(stage.summary(),{batches:1,receipts:2});
});
test('malformed, unsupported, nonfixture, wrong destination and unsettled rows denied',()=>{
 for(const [from,to] of [['500.00','500.001'],['500.00','0.00'],['500.00','1e3'],['500.00','-500.00'],['500.00','+500.00'],['500.00','NaN'],['500.00','=500'],['fixture-account-a','real-account'],['fixture-account-a','fixture-account-b'],['FIXTURE-UPI-001','REAL-UTR123'],['fixture-row-001','12345'],['manual_upi','manual_usdt_trc20'],['INR','USD'],['credit','debit'],['settled','reversed'],['2026-12-16T10:00:00.000Z','2026-02-30T10:00:00.000Z'],['2026-12-16T10:00:00.000Z','2026-12-16T13:00:00.000Z'],['2026-12-16T10:00:00.000Z','2026-12-14T10:00:00.000Z'],['500.00','"500.00"']]){
  assert.equal(parseSyntheticBankStatement(batch(first.replace(from,to)),policy).ok,false,from+' => '+to);
 }
 for(const bad of ['',header+'\n',csv+'\n',csv.replace('source_id','source'),csv+'\u0000',batch(first+',extra'),csv+' '.repeat(262144),batch(...Array(1001).fill(first))]){
  assert.equal(parseSyntheticBankStatement(bad,policy).ok,false);
 }
});
test('duplicates and overlapping or invalid batch cannot partially stage receipts',()=>{
 const stage=createSyntheticStatementStage(policy);
 assert.equal(stage.importStatement(batch(first,first)).reason,'DUPLICATE_ROW');
 assert.equal(stage.importStatement(batch(first,second.replace('FIXTURE-BANK-002','FIXTURE-UPI-001'))).reason,'DUPLICATE_ROW');
 assert.deepEqual(stage.summary(),{batches:0,receipts:0});
 assert.equal(stage.importStatement(batch(first)).accepted,1);
 assert.equal(stage.importStatement(batch(second,first.replace('500.00','501.00'))).reason,'EXISTING_RECEIPT_CONFLICT');
 assert.equal(stage.importStatement(batch(second,first.replace('fixture-row-001','fixture-row-009'))).reason,'EXISTING_RECEIPT_CONFLICT');
 assert.equal(stage.importStatement(batch(second,first.replace('500.00','invalid'))).ok,false);
 assert.deepEqual(stage.summary(),{batches:1,receipts:1});
 assert.equal(stage.importStatement(batch(second)).accepted,1);
});
test('import to matching review only; no live references or claimed keys accepted',()=>{
 const stage=createSyntheticStatementStage(policy);
 assert.equal(stage.review(expected).reason,'RECEIPT_NOT_FOUND');
 stage.importStatement(csv);
 const result=stage.review(expected);
 assert.equal(result.ok,true);
 assert.equal(result.receipt.amountPaise,50000);
 assert.equal(stage.review({...expected,amountPaise:50001}).reason,'RECEIPT_MISMATCH');
 assert.equal(stage.review({...expected,domain:'order'},{claimedKeys:new Set([result.receipt.receiptKey])}).reason,'RECEIPT_ALREADY_CLAIMED');
 assert.equal(stage.review({...expected,reference:'REAL12345678'}).reason,'SYNTHETIC_REFERENCE_REQUIRED');
 assert.deepEqual(stage.summary(),{batches:1,receipts:2});
 assert.equal(stage.approve,undefined);
});
