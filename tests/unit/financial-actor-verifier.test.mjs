import test from 'node:test';
import assert from 'node:assert/strict';
import {createFinancialActorVerifier} from '../../lib/ai/financial-actor-verifier.mjs';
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
