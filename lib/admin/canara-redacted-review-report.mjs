// Strict review-only display contract. A JSON report can be forged and must
// never be treated as verified evidence, an authorization or a settlement input.
const ownKeys=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=10000;
const amount=n=>Number.isSafeInteger(n)&&n>0&&n<=999999999999;
const method=m=>m==='manual_upi'||m==='manual_bank_transfer';
const time=n=>Number.isSafeInteger(n)&&n>=Date.UTC(1999,11,31)&&n<Date.UTC(2100,0,1);
const fail=()=>({ok:false,reason:'INVALID_REVIEW_REPORT'});
const summary=r=>count(r.rowsExamined)&&r.rowsExamined>0&&count(r.ambiguousRows)&&count(r.excludedRows)&&Array.isArray(r.candidates)&&count(r.candidates.length)&&r.rowsExamined===r.ambiguousRows+r.excludedRows+r.candidates.length;
export function createCanaraRedactedReport(review){
 if(!ownKeys(review,['ok','reviewOnly','sourceAuthenticated','settlementAllowed','rowsExamined','ambiguousRows','excludedRows','candidates'])||
 review.ok!==true||review.reviewOnly!==true||review.sourceAuthenticated!==false||review.settlementAllowed!==false||!summary(review))return fail();
 const seen=new Set(),rows=[];
 for(const c of review.candidates){
  if(!ownKeys(c,['reference','method','currency','amountPaise','observedAtMs','evidenceStatus'])||
    typeof c.reference!=='string'||!/^\d{12}$/.test(c.reference)||seen.has(c.reference)||!method(c.method)||c.currency!=='INR'||
    !amount(c.amountPaise)||!time(c.observedAtMs)||c.evidenceStatus!=='unverified_statement_claim')return fail();
  seen.add(c.reference);
  rows.push({referenceSuffix:c.reference.slice(-4),method:c.method,amountPaise:c.amountPaise,observedAtMs:c.observedAtMs});
 }
 return {ok:true,report:{format:'canara-redacted-review-v1',reviewOnly:true,sourceAuthenticated:false,settlementAllowed:false,rowsExamined:review.rowsExamined,ambiguousRows:review.ambiguousRows,excludedRows:review.excludedRows,candidates:rows}};
}
export function readCanaraRedactedReport(text){
 if(typeof text!=='string'||text.length>2097152)return fail();
 let r;try{r=JSON.parse(text);}catch{return fail();}
 if(!ownKeys(r,['format','reviewOnly','sourceAuthenticated','settlementAllowed','rowsExamined','ambiguousRows','excludedRows','candidates'])||
 r.format!=='canara-redacted-review-v1'||r.reviewOnly!==true||r.sourceAuthenticated!==false||r.settlementAllowed!==false||!summary(r))return fail();
 for(const c of r.candidates){
  if(!ownKeys(c,['referenceSuffix','method','amountPaise','observedAtMs'])||typeof c.referenceSuffix!=='string'||!/^\d{4}$/.test(c.referenceSuffix)||!method(c.method)||!amount(c.amountPaise)||!time(c.observedAtMs))return fail();
 }
 return {ok:true,report:r};
}
