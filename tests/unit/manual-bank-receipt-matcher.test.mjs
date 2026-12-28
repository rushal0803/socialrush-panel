import test from 'node:test';
import assert from 'node:assert/strict';
import {matchManualBankReceipt} from '../../lib/admin/manual-bank-receipt-matcher.mjs';
const expected={recordId:'00000000-0000-4000-8000-000000000101',userId:'00000000-0000-4000-8000-000000000102',domain:'wallet',method:'manual_upi',currency:'INR',reference:'UTR123456789',amountPaise:50000};
const row={sourceId:'fixture-statement-row-1',receivingAccountId:'fixture-receiving-account',direction:'credit',status:'settled',currency:'INR',method:'manual_upi',reference:expected.reference,amountPaise:50000,settledAtMs:1000};
const input={expected,rows:[row],receivingAccountIds:[row.receivingAccountId],claimedKeys:new Set(),nowMs:2000,maxAgeMs:5000};
const match=patch=>matchManualBankReceipt({...input,...patch});
test('exact normalized receiving-side settled INR credit is eligible for review only',()=>{
 const r=match({});
 assert.equal(r.ok,true);
 assert.deepEqual(r.receipt,{receiptKey:'INR-BANK:UTR123456789',sourceId:row.sourceId,receivingAccountId:row.receivingAccountId,reference:row.reference,amountPaise:50000,currency:'INR',method:'manual_upi',settledAtMs:1000,domain:'wallet',recordId:expected.recordId,userId:expected.userId});
});
test('missing, ambiguous, wrong destination, unsettled, debit, stale, future or wrong amount denied',()=>{
 assert.equal(match({rows:[]}).reason,'RECEIPT_NOT_FOUND');
 assert.equal(match({rows:[row,{...row,sourceId:'other'}]}).reason,'AMBIGUOUS_REFERENCE');
 for(const patch of [{receivingAccountId:'other'},{direction:'debit'},{status:'pending'},{status:'reversed'},{currency:'USD'},{amountPaise:49999},{method:'manual_bank_transfer'},{settledAtMs:2001},{sourceId:''}]){
  assert.equal(match({rows:[{...row,...patch}]}).ok,false);
 }
 assert.equal(match({nowMs:7000}).reason,'RECEIPT_MISMATCH');
 assert.equal(match({receivingAccountIds:[]}).reason,'SOURCE_UNAVAILABLE');
});
test('one receipt claim across bank method and order/wallet domains',()=>{
 const key=match({}).receipt.receiptKey;
 assert.equal(match({claimedKeys:new Set([key])}).reason,'RECEIPT_ALREADY_CLAIMED');
 const e={...expected,domain:'order',method:'manual_bank_transfer'};
 const b={...row,method:'manual_bank_transfer'};
 assert.equal(match({expected:e,rows:[b]}).receipt.receiptKey,key);
 assert.equal(match({expected:e,rows:[b],claimedKeys:new Set([key])}).reason,'RECEIPT_ALREADY_CLAIMED');
});
test('split-wallet external amount required and unsupported USDT or malformed expectations denied',()=>{
 assert.equal(match({expected:{...expected,domain:'order',amountPaise:100000}}).reason,'RECEIPT_MISMATCH');
 for(const patch of [{method:'manual_usdt_trc20'},{amountPaise:NaN},{amountPaise:1.1},{amountPaise:-1},{currency:'USDT'},{reference:'x'},{userId:'fake'}]){
  assert.equal(match({expected:{...expected,...patch}}).ok,false);
 }
});
