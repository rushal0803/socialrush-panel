// Pure review candidate. Input statement rows must be normalized by a trusted
// receiving-account source, never a customer's screenshot, request or UTR alone.
// This matcher does not approve, reserve, import, or credit anything.
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const ref=x=>typeof x==='string'&&/^[A-Z0-9-]{8,80}$/.test(x)?x:null;
const key=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(x);
const amount=x=>Number.isSafeInteger(x)&&x>0;
const method=x=>['manual_upi','manual_bank_transfer'].includes(x);
const denied=reason=>({ok:false,reason});

// expected.amountPaise must be derived from the locked outstanding EXTERNAL
// payment, never full order charge for a split-wallet checkout. The final
// database mutation must independently recheck all fields and consume a
// unique global receipt claim shared across wallet and order domains.
export function matchManualBankReceipt({expected,rows,receivingAccountIds,claimedKeys,nowMs,maxAgeMs}={}){
 if(!expected||!uuid(expected.recordId)||!uuid(expected.userId)||!['wallet','order'].includes(expected.domain)||
    !method(expected.method)||expected.currency!=='INR'||!ref(expected.reference)||!amount(expected.amountPaise))
   return denied('UNSUPPORTED_OR_INVALID_EXPECTATION');
 if(!Array.isArray(rows)||!Array.isArray(receivingAccountIds)||receivingAccountIds.length===0||
    !receivingAccountIds.every(key)||!(claimedKeys instanceof Set)||
    !Number.isSafeInteger(nowMs)||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1)
   return denied('SOURCE_UNAVAILABLE');
 const matches=rows.filter(r=>r&&ref(r.reference)===expected.reference);
 if(matches.length!==1)return denied(matches.length?'AMBIGUOUS_REFERENCE':'RECEIPT_NOT_FOUND');
 const r=matches[0];
 if(!key(r.sourceId)||!key(r.receivingAccountId)||!receivingAccountIds.includes(r.receivingAccountId)||
    r.direction!=='credit'||r.status!=='settled'||r.currency!=='INR'||r.amountPaise!==expected.amountPaise||
    r.method!==expected.method||!Number.isSafeInteger(r.settledAtMs)||r.settledAtMs>nowMs||
    nowMs-r.settledAtMs>maxAgeMs) return denied('RECEIPT_MISMATCH');
 // Across UPI/bank and wallet/order, same reference cannot be consumed twice.
 // No method or domain in the reference key. Conservative collision denial.
 const receiptKey='INR-BANK:'+expected.reference;
 if(claimedKeys.has(receiptKey))return denied('RECEIPT_ALREADY_CLAIMED');
 return {ok:true,receipt:{receiptKey,sourceId:r.sourceId,receivingAccountId:r.receivingAccountId,
   reference:r.reference,amountPaise:r.amountPaise,currency:'INR',method:r.method,settledAtMs:r.settledAtMs,
   domain:expected.domain,recordId:expected.recordId,userId:expected.userId}};
}
