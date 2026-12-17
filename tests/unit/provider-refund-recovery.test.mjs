import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyRazorpayRefund,createProviderRefundRecovery} from '../../lib/admin/provider-refund-recovery.mjs';
const operationId='00000000-0000-4000-8000-000000000101',transactionId='00000000-0000-4000-8000-000000000102';
const operation={operationId,transactionId,provider:'razorpay',currency:'INR',paymentId:'pay_fixture123',orderId:'order_fixture123',amountPaise:5000};
const payment={entity:'payment',id:operation.paymentId,order_id:operation.orderId,currency:'INR',amount:5000,amount_refunded:5000,refund_status:'full',status:'refunded'};
const refund={entity:'refund',id:'rfnd_fixture123',payment_id:operation.paymentId,currency:'INR',amount:5000,status:'processed',receipt:operationId};
const unknown={outcome:'unknown',refundId:null};
test('only exact authenticated full refund evidence confirms recovery',()=>{
 assert.deepEqual(classifyRazorpayRefund(operation,payment,refund),{outcome:'confirmed_refund',refundId:refund.id});
 for(const patch of [{id:'pay_wrong'},{order_id:'order_wrong'},{amount_refunded:4999},{amount:5001},{refund_status:'partial'},{status:'captured'},{currency:'USD'}]){
  assert.deepEqual(classifyRazorpayRefund(operation,{...payment,...patch},refund),unknown);
 }
 for(const patch of [{status:'pending'},{status:'failed'},{payment_id:'pay_wrong'},{amount:4999},{currency:'USD'},{receipt:transactionId},{id:'bad'},{entity:'payment'}]){
  assert.deepEqual(classifyRazorpayRefund(operation,payment,{...refund,...patch}),unknown);
 }
 assert.deepEqual(classifyRazorpayRefund({...operation,refundId:'rfnd_wrong'},payment,refund),unknown);
 assert.deepEqual(classifyRazorpayRefund(operation,payment,null),unknown);
 assert.deepEqual(classifyRazorpayRefund({...operation,amountPaise:NaN},payment,refund),unknown);
});
function fixture({claimed=true,evidence={payment,refund},readError=false,finishError=false,wrongLease=false}={}){
 const calls=[];
 const recover=createProviderRefundRecovery({
  claim:async args=>{calls.push(['claim',args]);return claimed;},
  readClaimedOperation:async args=>{calls.push(['read',args]);return {...operation,leaseToken:wrongLease?'wrong':args.token};},
  readEvidence:async args=>{calls.push(['evidence',args]);if(readError)throw Error('private');return evidence;},
  finish:async args=>{calls.push(['finish',args]);if(finishError)throw Error('lease lost');return args.outcome==='confirmed_refund'?'completed':'uncertain';}
 });
 return {recover,calls};
}
test('recovery uses same fenced lease and immutable amount, fresh token on replay',async()=>{
 const f=fixture();
 assert.deepEqual(await f.recover(operationId),{state:'completed'});
 const first=f.calls[0][1].token;
 assert.deepEqual(f.calls[3][1],{operationId,token:first,provider:'razorpay',paymentId:operation.paymentId,amountPaise:5000,outcome:'confirmed_refund',refundId:refund.id});
 assert.deepEqual(await f.recover(operationId),{state:'completed'});
 assert.notEqual(f.calls[4][1].token,first);
});
test('no claim or wrong lease never reads provider or finishes',async()=>{
 const a=fixture({claimed:false});assert.deepEqual(await a.recover(operationId),{state:'not_claimed'});assert.equal(a.calls.length,1);
 const b=fixture({wrongLease:true});assert.deepEqual(await b.recover(operationId),{state:'uncertain'});assert.equal(b.calls.length,2);
 const c=fixture();assert.deepEqual(await c.recover('invalid'),{state:'invalid'});assert.equal(c.calls.length,0);
});
test('missing, failed or uncertain evidence retains hold; never release or redispatch',async()=>{
 for(const input of [{readError:true},{evidence:null},{evidence:{payment,refund:{...refund,status:'failed'}}}]){
  const f=fixture(input);assert.deepEqual(await f.recover(operationId),{state:'uncertain'});
  assert.equal(f.calls[3][1].outcome,'unknown');assert.equal(f.calls[3][1].refundId,null);
 }
 const f=fixture({finishError:true});assert.deepEqual(await f.recover(operationId),{state:'uncertain'});
});
