import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareCanaraStatementReview,reviewCanaraSyntheticLayout} from '../../lib/admin/canara-epassbook-layout-review.mjs';
import {matchManualBankReceipt} from '../../lib/admin/manual-bank-receipt-matcher.mjs';
// All values are invented test identifiers. No real statement content.
const account={accountNumber:'00000000000000',ifsc:'CNRB0ZZZZZZ'};
const ref='012345678901',other='098765432109';
const head='Date'.padEnd(20)+'Particulars'.padEnd(25)+'Deposits'.padEnd(15)+'Withdrawals'.padEnd(15)+'Balance';
const line=(d,c,w,b)=>{let s=d;for(const [v,e] of [[c,53],[w,71],[b,82]])if(v)s=s.padEnd(e-v.length)+v;return s;};
const row=(desc,chq,credit='500.00',debit='',balance='600.00')=>[
 '             '+desc,line('01-01-2030',credit,debit,balance),'             Chq: '+chq
].join('\n')+'\n';
const upi=(n=ref)=>'UPI/CR/'+n+'/INVENTED/01/01/2030 10:00:00';
const incoming=row(upi(),ref);
const doc=(rows=incoming,close='600.00')=>['CANARA NORMALIZED REVIEW','A/c '+account.accountNumber,'IFSC '+account.ifsc,head,'Opening Balance 100.00',rows+'Closing Balance '+close,'page 1'].join('\n');
test('normalized real-layout preparation has explicit account binding and unverified output',()=>{
 const r=prepareCanaraStatementReview(doc(),account);
 assert.equal(r.ok,true,r.reason);
 assert.equal(r.sourceAuthenticated,false);assert.equal(r.settlementAllowed,false);
 assert.deepEqual(r.candidates,[{reference:ref,method:'manual_upi',currency:'INR',amountPaise:50000,observedAtMs:Date.parse('2030-01-01T04:30:00Z'),evidenceStatus:'unverified_statement_claim'}]);
 const out=JSON.stringify(r);assert.ok(!out.includes(account.accountNumber)&&!out.includes(account.ifsc)&&!out.includes('INVENTED'));
 assert.equal(reviewCanaraSyntheticLayout(doc()).ok,false);
 const match=matchManualBankReceipt({expected:{recordId:'00000000-0000-4000-8000-000000000001',userId:'00000000-0000-4000-8000-000000000002',domain:'wallet',method:'manual_upi',currency:'INR',reference:ref,amountPaise:50000},rows:r.candidates,receivingAccountIds:['approved'],claimedKeys:new Set(),nowMs:Date.parse('2030-01-01T05:00:00Z'),maxAgeMs:86400000});
 assert.equal(match.ok,false);
});
test('missing, masked, conflicting account metadata and unsafe trailing rows fail closed',()=>{
 for(const input of [doc().replace(account.accountNumber,'XXXXXXXXXX0000'),doc().replace(account.ifsc,'CNRB0YYYYYY'),doc().replace('IFSC ','IFSC CNRB0YYYYYY\nIFSC '),doc()+ '\n'+incoming,doc().replace('Closing Balance 600.00','Closing Balance 601.00'),doc()+'\fEND OF NORMALIZED STATEMENT\n'+incoming]){
  assert.equal(prepareCanaraStatementReview(input,account).ok,false);
 }
 assert.equal(prepareCanaraStatementReview(doc()).ok,false);
});
test('mismatched reference quarantines both observed identifiers across rows',()=>{
 const second=row(upi(other),ref,'100.00','','700.00');
 const third=row(upi(other),other,'200.00','','900.00');
 const r=prepareCanaraStatementReview(doc(incoming+second+third,'900.00'),account);
 assert.equal(r.ok,true,r.reason);assert.equal(r.candidates.length,0);assert.equal(r.ambiguousRows,3);
});
test('reversal and unidentified rows cannot become eligible evidence',()=>{
 const reversal=row('UPI/'+ref+'/D01/01/01/2030','', '50.00','','650.00');
 const r=prepareCanaraStatementReview(doc(incoming+reversal,'650.00'),account);
 assert.equal(r.ok,true);assert.equal(r.candidates.length,0);
 const unknown=row('UNKNOWN','', '50.00','','650.00');
 assert.equal(prepareCanaraStatementReview(doc(incoming+unknown,'650.00'),account).ok,false);
});
