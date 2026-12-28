import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewCanaraExtractedLayout} from '../../lib/admin/canara-raw-layout-normalizer.mjs';
const account={accountNumber:'00000000000000',ifsc:'CNRB0ZZZZZZ'};
const header='Date'.padEnd(20)+'Particulars'.padEnd(25)+'Deposits'.padEnd(15)+'Withdrawals'.padEnd(15)+'Balance';
const row=(d,ref,amount,balance)=>[
 '             UPI/CR/'+ref+'/INVENTED/'+d.replaceAll('-','/')+' 10:00:00',
 d.padEnd(53-amount.length)+amount.padEnd(82-(53-amount.length)-balance.length)+balance,
 '             Chq: '+ref].join('\n');
const first=['Statement for A/c '+account.accountNumber+' for the period 01-Jan-2030 to 02-Jan-2030','Invented metadata','IFSC Code '+account.ifsc,header,'Opening Balance 100.00',row('01-01-2030','012345678901','500.00','600.00'),'page 1'].join('\n');
const second=[header,row('02-01-2030','098765432109','100.00','700.00'),'Closing Balance 700.00','page 2'].join('\n');
const last=['COMPUTER OUTPUT- DOES NOT REQUIRE SIGNATURE','----- END OF STATEMENT -----','page 3'].join('\n');
const input=[first,second,last].join('\f')+'\f';
test('page envelope normalization preserves exact row columns and emits unverified candidates',()=>{
 const r=reviewCanaraExtractedLayout(input,account);
 assert.equal(r.ok,true,r.reason);
 assert.equal(r.rowsExamined,2);assert.equal(r.candidates.length,2);
 assert.deepEqual(r.candidates.map(x=>x.amountPaise),[50000,10000]);
 assert.equal(r.settlementAllowed,false);assert.equal(r.sourceAuthenticated,false);
 assert.ok(!JSON.stringify(r).includes(account.accountNumber)&&!JSON.stringify(r).includes(account.ifsc)&&!JSON.stringify(r).includes('INVENTED'));
});
test('rejects wrong account, missing/reordered pages, unknown disclaimer and dates outside period',()=>{
 for(const bad of [input.replace(account.ifsc,'CNRB0YYYYYY'),input.replace(account.accountNumber,'XXXXXXXXXX0000'),input.replace('page 2','page 7'),[second,first,last].join('\f'),[first,last].join('\f'),input.replace('END OF STATEMENT','OTHER'),input.replaceAll('02-01-2030','03-01-2030'),input.replace('02-Jan-2030','31-Feb-2030'),input.replace('Closing Balance 700.00','Closing Balance 701.00'),input.replace('page 2','extra row\npage 2'),input.replace('page 3','unexpected data\npage 3')]){
  assert.equal(reviewCanaraExtractedLayout(bad,account).ok,false);
 }
});
