import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewCanaraSyntheticLayout} from '../../lib/admin/canara-epassbook-layout-review.mjs';
const header='Date'.padEnd(20)+'Particulars'.padEnd(25)+'Deposits'.padEnd(15)+'Withdrawals'.padEnd(15)+'Balance';
const ends=[53,71,82];
function line(date,credit,debit,balance){
 let s=date;
 for(const [v,end] of [[credit,ends[0]],[debit,ends[1]],[balance,ends[2]]]){
  if(v)s=s.padEnd(end-v.length)+v;
 }
 return s;
}
function entry({n='000000000001',chq=n,desc='UPI/CR/'+n+'/FIXTURE/UPI//FAKE/01/01/2030 10:00:00',credit='500.00',debit='',balance='600.00',date='01-01-2030'}={}){
 return '             '+desc+'\n'+line(date,credit,debit,balance)+'\n             Chq: '+chq+'\n';
}
const opening='Opening Balance'.padEnd(76)+'100.00';
const closing=v=>'Closing Balance'.padEnd(82-v.length)+v;
const doc=(rows,end='600.00')=>'SYNTHETIC CANARA FIXTURE\nStatement for A/c XXXXXXXXX0000\n'+header+'\n'+opening+'\n'+rows+closing(end)+'\npage 1';
test('synthetic UPI incoming payment normalizes exact paise and IST time',()=>{
 const r=reviewCanaraSyntheticLayout(doc(entry()));
 assert.equal(r.ok,true);
 assert.equal(r.candidates.length,1);
 assert.equal(r.candidates[0].amountPaise,50000);
 assert.equal(r.candidates[0].reference,'FIXTURE-000000000001');
 assert.equal(r.candidates[0].settledAtMs,Date.parse('2030-01-01T04:30:00Z'));
 assert.equal(r.reviewOnly,true);
});
test('outgoing and reversal entries are excluded and repeated references quarantined',()=>{
 const a=entry(),b=entry({n:'000000000002',desc:'UPI/DR/000000000002/FIXTURE/01/01/2030 10:01:00',credit:'',debit:'100.00',balance:'500.00'});
 const c=entry({chq:'',desc:'UPI/000000000001/D01/01/01/2030',credit:'50.00',balance:'550.00'});
 const r=reviewCanaraSyntheticLayout(doc(a+b+c,'550.00'));
 assert.equal(r.ok,true);assert.equal(r.candidates.length,0);assert.equal(r.ambiguousRows,2);assert.equal(r.excludedRows,1);
});
test('IMPS reference cross-check and page layout changes',()=>{
 const a=entry(),b=entry({n:'000000000003',desc:'MOB-IMPS-CR/FIXTURE/01/01/2030 11:00:00/000000000003',credit:'100.25',balance:'700.25'});
 const input='SYNTHETIC CANARA FIXTURE\nStatement for A/c XXXXXXXXX0000\n'+header+'\n'+opening+'\n'+a+'page 1\f'+header+'\n'+b+closing('700.25')+'\npage 2\fEND OF SYNTHETIC STATEMENT';
 const r=reviewCanaraSyntheticLayout(input);
 assert.equal(r.ok,true);assert.equal(r.candidates.length,2);assert.equal(r.candidates[1].method,'manual_bank_transfer');assert.equal(r.candidates[1].amountPaise,10025);
});
test('balance mismatch, missing close, real account/reference and malformed layout deny',()=>{
 for(const bad of [doc(entry({balance:'601.00'})),doc(entry()).replace('Closing Balance','Other'),doc(entry()).replace('XXXXXXXXX0000','XXXXXXXXX9999'),doc(entry({n:'123456789012'})),doc(entry()).replace(header,'Bad columns'),doc(entry()).replace('Chq:','Missing:'),doc(entry()).replace('SYNTHETIC CANARA FIXTURE','Bank')]){
  assert.equal(reviewCanaraSyntheticLayout(bad).ok,false);
 }
 const mismatched=reviewCanaraSyntheticLayout(doc(entry({chq:'000000000009'})));
 assert.equal(mismatched.ok,true);assert.equal(mismatched.candidates.length,0);
});
