import {randomUUID} from 'node:crypto';

// Recovery only, no dispatch, no implicit release. Both evidence objects must
// come from authenticated provider reads performed by a trusted server adapter.
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const id=(x,prefix)=>typeof x==='string'&&x.length<=100&&new RegExp('^'+prefix+'[A-Za-z0-9]+$').test(x);
const validOperation=o=>o&&uuid(o.operationId)&&uuid(o.transactionId)&&o.provider==='razorpay'&&o.currency==='INR'&&id(o.paymentId,'pay_')&&id(o.orderId,'order_')&&Number.isSafeInteger(o.amountPaise)&&o.amountPaise>0;
const unknown=()=>({outcome:'unknown',refundId:null});
export function classifyRazorpayRefund(operation,payment,refund){
 if(!validOperation(operation)||!payment||!refund)return unknown();
 if(payment.entity!=='payment'||payment.id!==operation.paymentId||payment.order_id!==operation.orderId||payment.currency!=='INR'||payment.amount!==operation.amountPaise||payment.amount_refunded!==operation.amountPaise||payment.refund_status!=='full'||payment.status!=='refunded')return unknown();
 if(refund.entity!=='refund'||!id(refund.id,'rfnd_')||refund.payment_id!==operation.paymentId||refund.amount!==operation.amountPaise||refund.currency!=='INR'||refund.status!=='processed'||refund.receipt!==operation.operationId)return unknown();
 if(operation.refundId!=null&&refund.id!==operation.refundId)return unknown();
 // An empty list, a failed refund or an unavailable provider cannot prove that
 // an in-flight refund will never complete. Do not release a reservation here.
 return {outcome:'confirmed_refund',refundId:refund.id};
}

// Dependency contracts: claim must atomically fence a persisted operation;
// readClaimedOperation must return that exact lease's durable snapshot;
// readEvidence must use authenticated provider GETs, never a request body;
// finish must atomically check the lease and the immutable operation snapshot.
// A fresh lease token is generated on every invocation. No provider POST.
export function createProviderRefundRecovery({claim,readClaimedOperation,readEvidence,finish}){
 if([claim,readClaimedOperation,readEvidence,finish].some(fn=>typeof fn!=='function'))throw Error('REFUND_RECOVERY_CONFIGURATION');
 return async function recover(operationId){
  if(!uuid(operationId))return {state:'invalid'};
  const token=randomUUID();
  try{
   if(await claim({operationId,token,seconds:120})!==true)return {state:'not_claimed'};
   const operation=await readClaimedOperation({operationId,token});
   if(!validOperation(operation)||operation.operationId!==operationId||operation.leaseToken!==token)return {state:'uncertain'};
   let evidence;
   try{evidence=await readEvidence(Object.freeze({...operation}));}catch{evidence=null;}
   const decision=classifyRazorpayRefund(operation,evidence?.payment,evidence?.refund);
   const state=await finish({operationId,token,provider:operation.provider,paymentId:operation.paymentId,amountPaise:operation.amountPaise,...decision});
   if(decision.outcome==='confirmed_refund'&&state==='completed')return {state:'completed'};
   return {state:'uncertain'};
  }catch{return {state:'uncertain'};}
 };
}
