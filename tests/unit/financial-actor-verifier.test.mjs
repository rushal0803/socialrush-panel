import test from 'node:test';
import assert from 'node:assert/strict';
import {createFinancialActorVerifier,verifyFinancialSession} from '../../lib/ai/financial-actor-verifier.mjs';
import {readFileSync} from 'node:fs';
import {atomicWalletRefund} from '../../lib/admin/atomic-wallet-refund.mjs';
const u='00000000-0000-4000-8000-000000000021',s='00000000-0000-4000-8000-000000000031';
function fixture({active=true,profile={id:u,role:'admin',is_blocked:false},claims={},error=false}={}){
 const client={auth:{getSession:async()=>({data:{session:{access_token:'synthetic'}}}),getClaims:async()=>({data:{claims:{role:'authenticated',is_anonymous:false,sub:u,session_id:s,exp:2000,...claims}}}),getUser:async()=>({data:{user:{id:u,is_anonymous:false}}})},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:profile})})})})};
 const adminClient={rpc:async()=>error?{error:{message:'secret'}}:{data:active}};
 return createFinancialActorVerifier({client,adminClient,maxAgeSeconds:1000,idleSeconds:300,now:()=>1000000});
}
test('authoritative admin identity is bound to verified session',async()=>assert.deepEqual(await fixture()('admin'),{ok:true,actor:{userId:u,sessionId:s,role:'admin'}}));
test('revoked, expired and anonymous sessions rejected',async()=>{for(const x of [{active:false},{claims:{exp:1000}},{claims:{is_anonymous:true}}])assert.equal((await fixture(x)('admin')).status,401);});
test('blocked, wrong role and mismatched profile denied',async()=>{for(const p of [{id:u,role:'admin',is_blocked:true},{id:u,role:'user',is_blocked:false},{id:s,role:'admin',is_blocked:false}])assert.equal((await fixture({profile:p})('admin')).status,403);});
test('verifier error fails closed without leaking details',async()=>assert.deepEqual(await fixture({error:true})('admin'),{ok:false,status:503}));

const policy={SOCIALRUSH_FINANCIAL_SESSION_MAX_AGE_SECONDS:'86400',SOCIALRUSH_FINANCIAL_SESSION_IDLE_SECONDS:'3600'};
function sessionGate({active=true, expectedUserId=u, env=policy, rpcError=false, blocked=false}={}){
 let calls=0;
 const client={auth:{getSession:async()=>({data:{session:{access_token:'fixture'}}}),getClaims:async()=>({data:{claims:{role:'authenticated',is_anonymous:false,sub:u,session_id:s,exp:Math.floor(Date.now()/1000)+600}}}),getUser:async()=>({data:{user:{id:u,is_anonymous:false}}})},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{id:u,role:'admin',is_blocked:blocked}})})})})};
 const adminClient={rpc:async(name,args)=>{calls++;assert.equal(name,'ai_verify_active_session_review');assert.equal(args.p_user_id,u);assert.equal(args.p_session_id,s);return rpcError?{error:{message:'fixture error'}}:{data:active};}};
 return {run:()=>verifyFinancialSession({client,adminClient,expectedUserId,env}),calls:()=>calls};
}
test('financial action gate permits only the same verified active admin',async()=>{
 assert.deepEqual(await sessionGate().run(),{ok:true,status:200,actor:{userId:u,sessionId:s,role:'admin'},policy:{maxAgeSeconds:86400,idleSeconds:3600}});
 for(const [input,status] of [[{active:false},401],[{expectedUserId:s},401],[{blocked:true},403],[{rpcError:true},503]])assert.deepEqual(await sessionGate(input).run(),{ok:false,status});
});
test('financial action gate does not invoke RPC without explicit valid policy',async()=>{
 for(const env of [{},{...policy,SOCIALRUSH_FINANCIAL_SESSION_IDLE_SECONDS:'0'},{...policy,SOCIALRUSH_FINANCIAL_SESSION_MAX_AGE_SECONDS:'1e6'},{...policy,SOCIALRUSH_FINANCIAL_SESSION_IDLE_SECONDS:'86401'}]){
  const f=sessionGate({env});assert.deepEqual(await f.run(),{ok:false,status:503});assert.equal(f.calls(),0);
 }
});
test('sensitive admin server actions check session before writes',()=>{
 const source=readFileSync('app/admin/actions.ts','utf8');
 for(const name of ['updateRewardRules','reviewReward','updateOrder','adjustBalance','changeUserRole','setUserBlocked','reviewManualWalletPayment','updateTransactionStatus']){
  const start=source.indexOf('export async function '+name+'(');
  assert.ok(start>=0,name);
  const next=source.indexOf('export async function ',start+1);
  const section=source.slice(start,next<0?undefined:next);
  assert.match(section,/await verifyFinancialAdminSession\(supabase, adminSupabase, user\.id\)/,name);
  const write=section.search(/\.rpc\(|\.update\(|\.insert\(/);
  assert.ok(write<0||section.indexOf('await verifyFinancialAdminSession')<write,name);
 }
 for(const path of ['app/api/admin/orders/[id]/status/route.ts','app/api/payments/razorpay/refund/route.ts']){
  const source=readFileSync(path,'utf8');
  assert.match(source,/if \(!financialAuth\.ok\) return NextResponse\.json/);
  if(path.includes('razorpay/refund')){
   assert.doesNotMatch(source,/razorpayRequest|\.rpc\("admin_refund_wallet_payment"/);
   assert.ok(source.indexOf('Refund reconciliation required before provider dispatch')>source.indexOf('await verifyFinancialAdminSession'));
  }else{
   const write=source.search(/\.update\(/);
   assert.ok(write>source.indexOf('await verifyFinancialAdminSession'),path);
   assert.ok(source.indexOf('Refund reconciliation required')<write,path);
  }
 }
});

test('legacy order cancellation cannot move money or status before reconciliation',()=>{
 const actions=readFileSync('app/admin/actions.ts','utf8');
 const order=actions.slice(actions.indexOf('export async function updateOrder('),actions.indexOf('export async function adjustBalance('));
 assert.match(order,/currentOrder.payment_status !== "failed"/);
 assert.ok(order.indexOf('Refund reconciliation required')<order.indexOf('.update('));
 assert.doesNotMatch(order,/refundOrderToWalletOnce\(|admin_adjust_balance/);
 assert.match(order,/\.eq\("status", currentOrder.status\)/);
 assert.match(order,/\.eq\("payment_status", currentOrder.payment_status\)/);
});

test('order details PATCH cannot bypass active session or atomic refund gate',()=>{
 const source=readFileSync('app/api/admin/orders/[id]/route.ts','utf8');
 const patch=source.slice(source.indexOf('export async function PATCH('));
 const write=patch.indexOf('.update(update)');
 assert.ok(write>0);
 for(const guard of ['requireSameOrigin(request)','requireJson(request)','await verifyFinancialAdminSession','Refund reconciliation required']){
  assert.ok(patch.indexOf(guard)>=0&&patch.indexOf(guard)<write,guard);
 }
 assert.match(patch,/currentOrder.payment_status !== "failed"/);
 assert.match(patch,/\.eq\("status", currentOrder.status\)\.eq\("payment_status", currentOrder.payment_status\)/);
 assert.doesNotMatch(patch,/refundOrderToWalletOnce\(/);
 const legacy=readFileSync('lib/admin/refund-order.ts','utf8');
 assert.match(legacy,/throw new Error\("Refund reconciliation required/);
 assert.doesNotMatch(legacy,/\.rpc\(|\.insert\(|\.update\(/);
});

test('atomic refund adapter stays disabled without explicit production cutover',async()=>{
 const authorization=await sessionGate().run();
 let calls=0;const adminClient={rpc:async()=>{calls++;throw Error('unexpected');}};
 for(const env of [{},{VERCEL_ENV:'preview',SOCIALRUSH_ATOMIC_WALLET_REFUND_V2:'1'},{VERCEL_ENV:'production'}]){
  assert.deepEqual(await atomicWalletRefund({adminClient,authorization,orderId:u,env}),{ok:false,status:503});
 }
 assert.equal(calls,0);
});
test('atomic refund adapter binds verified session, policy and exact replay without fallback',async()=>{
 const authorization=await sessionGate().run(),env={VERCEL_ENV:'production',SOCIALRUSH_ATOMIC_WALLET_REFUND_V2:'1'};
 for(const duplicate of [false,true]){
  let calls=0;
  const adminClient={rpc:async(name,args)=>{calls++;assert.equal(name,'admin_cancel_wallet_order_v2');assert.deepEqual(args,{p_order:s,p_actor:u,p_session:s,p_max_age_seconds:86400,p_idle_seconds:3600});return {data:{duplicate,refund_id:u,amount:50}};}};
  assert.deepEqual(await atomicWalletRefund({adminClient,authorization,orderId:s,env}),{ok:true,status:200,refund:{refunded:!duplicate,alreadyRefunded:duplicate,amount:50}});
  assert.equal(calls,1);
 }
 const bad={rpc:async()=>({error:{message:'private'}})};
 assert.deepEqual(await atomicWalletRefund({adminClient:bad,authorization,orderId:s,env}),{ok:false,status:409});
 assert.deepEqual(await atomicWalletRefund({adminClient:bad,authorization:{ok:false,status:401},orderId:s,env}),{ok:false,status:403});
});
test('only dedicated status endpoint can request atomic refund; no reopened terminal order',()=>{
 const route=readFileSync('app/api/admin/orders/[id]/status/route.ts','utf8');
 assert.match(route,/await atomicWalletRefund\(\{ adminClient: admin, authorization: financialAuth, orderId: params.id \}\)/);
 assert.ok(route.indexOf('await atomicWalletRefund')<route.indexOf('.update(update)'));
 assert.match(route,/Refunded orders cannot be reopened/);
 for(const path of ['app/admin/actions.ts','app/api/admin/orders/[id]/route.ts']){
  const source=readFileSync(path,'utf8');
  assert.doesNotMatch(source,/await atomicWalletRefund\(/);
  assert.match(source,/Refunded orders cannot be reopened/);
 }
});
