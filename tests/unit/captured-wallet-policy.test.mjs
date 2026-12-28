import test from 'node:test';
import assert from 'node:assert/strict';
import {checkCapturedWalletPayment as check} from '../../lib/payments/captured-wallet-policy.mjs';
const p={id:'synthetic-pay',order_id:'synthetic-order',amount:12345,currency:'INR',status:'captured'};
const t={type:'credit',payment_method:'razorpay',status:'pending',amount:'123.45',provider_order_id:p.order_id,provider_payment_id:null};
test('matches exact minor-unit amount and completed replay',()=>{assert.equal(check(p,t),true);assert.equal(check(p,{...t,status:'completed',provider_payment_id:p.id}),true);});
test('rejects mismatched payment evidence',()=>{for(const change of [{amount:12344},{currency:'USD'},{status:'authorized'},{order_id:'other'},{id:''},{amount:'12345'}])assert.equal(check({...p,...change},t),false);});
test('rejects wrong type, gateway, terminal state and invalid money',()=>{for(const change of [{type:'debit'},{payment_method:'cashfree'},{status:'failed'},{status:'completed',provider_payment_id:'other'},{amount:null},{amount:'NaN'},{amount:'123.451'},{amount:'0'},{amount:'Infinity'}])assert.equal(check(p,{...t,...change}),false);});
