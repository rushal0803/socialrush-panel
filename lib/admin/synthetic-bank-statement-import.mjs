import {createHash} from 'node:crypto';
import {matchManualBankReceipt} from './manual-bank-receipt-matcher.mjs';

// Review-only synthetic format. Not a bank-specific CSV parser or trust source.
// No file/network access, Supabase client, payment approval or wallet mutation.
const header='source_id,receiving_account_id,reference,method,currency,amount_inr,direction,status,settled_at_utc';
const fixtureId=x=>typeof x==='string'&&/^fixture-[a-z0-9-]{1,70}$/.test(x);
const fixtureRef=x=>typeof x==='string'&&/^FIXTURE-[A-Z0-9-]{1,64}$/.test(x);
const fail=(reason,row=null)=>({ok:false,reason,row});
const MAX_BYTES=262144, MAX_ROWS=1000;
function paise(s){
 if(!/^(0|[1-9][0-9]{0,9})\.[0-9]{2}$/.test(s))return null;
 const [whole,fraction]=s.split('.');
 const n=Number(whole)*100+Number(fraction);
 return Number.isSafeInteger(n)&&n>0?n:null;
}
function timestamp(s){
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s))return null;
 const t=Date.parse(s);
 return Number.isSafeInteger(t)&&new Date(t).toISOString()===s?t:null;
}
export function parseSyntheticBankStatement(csv,{receivingAccountIds,nowMs,maxAgeMs}={}){
 if(!Array.isArray(receivingAccountIds)||!receivingAccountIds.length||!receivingAccountIds.every(fixtureId)||
    !Number.isSafeInteger(nowMs)||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1)return fail('INVALID_FIXTURE_POLICY');
 if(typeof csv!=='string'||Buffer.byteLength(csv,'utf8')>MAX_BYTES||!/^[\x20-\x7E\r\n]+$/.test(csv))return fail('INVALID_CSV');
 // This intentionally accepts only the documented unquoted synthetic dialect.
 // Reject quotes, stray carriage returns, blank rows, extra/missing columns.
 const normalized=csv.replace(/\r\n/g,'\n');
 if(normalized.includes('\r')||normalized.includes('"'))return fail('INVALID_CSV');
 const lines=normalized.endsWith('\n')?normalized.slice(0,-1).split('\n'):normalized.split('\n');
 if(lines[0]!==header)return fail('INVALID_HEADER');
 if(lines.length<2||lines.length>MAX_ROWS+1)return fail('INVALID_ROW_COUNT');
 const rows=[],ids=new Set(),refs=new Set();
 for(let i=1;i<lines.length;i++){
  const fields=lines[i].split(',');
  if(fields.length!==9)return fail('INVALID_ROW',i+1);
  const [sourceId,receivingAccountId,reference,method,currency,rawAmount,direction,status,settledAt]=fields;
  const amountPaise=paise(rawAmount),settledAtMs=timestamp(settledAt);
  if(!fixtureId(sourceId)||!fixtureId(receivingAccountId)||!receivingAccountIds.includes(receivingAccountId)||
     !fixtureRef(reference)||!['manual_upi','manual_bank_transfer'].includes(method)||currency!=='INR'||
     amountPaise===null||direction!=='credit'||status!=='settled'||settledAtMs===null||
     settledAtMs>nowMs||nowMs-settledAtMs>maxAgeMs)return fail('INVALID_ROW',i+1);
  if(ids.has(sourceId)||refs.has(reference))return fail('DUPLICATE_ROW',i+1);
  ids.add(sourceId);refs.add(reference);
  rows.push(Object.freeze({sourceId,receivingAccountId,reference,method,currency,amountPaise,direction,status,settledAtMs}));
 }
 const sorted=rows.slice().sort((a,b)=>a.sourceId<b.sourceId?-1:a.sourceId>b.sourceId?1:0);
 const digest=createHash('sha256').update(JSON.stringify(sorted)).digest('hex');
 return {ok:true,digest,rows:Object.freeze(sorted)};
}

// Process-local synthetic staging. Atomic within one synchronous invocation,
// not durable or safe as a multi-worker settlement store. No live route.
export function createSyntheticStatementStage({receivingAccountIds,nowMs,maxAgeMs}={}){
 const policy={receivingAccountIds:Array.isArray(receivingAccountIds)?Object.freeze([...receivingAccountIds]):receivingAccountIds,nowMs,maxAgeMs};
 const batches=new Set(),byId=new Map(),byRef=new Map();
 return Object.freeze({
  importStatement(csv){
   const parsed=parseSyntheticBankStatement(csv,policy);
   if(!parsed.ok)return parsed;
   if(batches.has(parsed.digest))return {ok:true,duplicate:true,accepted:0,digest:parsed.digest};
   // Validate the whole batch first; overlap is quarantined, not overwritten.
   for(const row of parsed.rows){
    if(byId.has(row.sourceId)||byRef.has(row.reference))return fail('EXISTING_RECEIPT_CONFLICT');
   }
   for(const row of parsed.rows){byId.set(row.sourceId,row);byRef.set(row.reference,row);}
   batches.add(parsed.digest);
   return {ok:true,duplicate:false,accepted:parsed.rows.length,digest:parsed.digest};
  },
  review(expected,{claimedKeys=new Set()}={}){
   if(!fixtureRef(expected?.reference))return fail('SYNTHETIC_REFERENCE_REQUIRED');
   return matchManualBankReceipt({expected,rows:[...byId.values()],receivingAccountIds:policy.receivingAccountIds,claimedKeys,nowMs:policy.nowMs,maxAgeMs:policy.maxAgeMs});
  },
  summary(){return {batches:batches.size,receipts:byId.size};}
 });
}
