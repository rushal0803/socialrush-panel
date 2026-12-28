import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseProductionAuthAdapters } from '../../lib/ai/supabase-production-auth-adapters.mjs';
const token='synthetic-token',userId='00000000-0000-4000-8000-000000000004',sessionId='00000000-0000-4000-8000-000000000014';
const claims={sub:userId,session_id:sessionId,exp:200,role:'authenticated',is_anonymous:false};
const user={id:userId,is_anonymous:false};
function make(overrides={}) {
 const calls=[];
 const client={auth:{getSession:async()=>({data:{session:{access_token:token,user:{id:'untrusted'}}}}),getClaims:async t=>{calls.push(['claims',t]);return {data:{claims}}},getUser:async t=>{calls.push(['user',t]);return {data:{user}}},...overrides},from:table=>{assert.equal(table,'profiles');return {select:cols=>{assert.equal(cols,'id,role,is_blocked');return {eq:(key,id)=>{assert.equal(key,'id');assert.equal(id,userId);return {maybeSingle:async()=>({data:{id:userId,role:'user',is_blocked:false}})}}}}}}};
 return {calls,adapters:createSupabaseProductionAuthAdapters({client,verifyActiveSession:async ids=>{calls.push(['active',ids]);return true}})};
}
test('same token is verified and current user is checked, not cookie user',async()=>{const {adapters,calls}=make();assert.deepEqual(await adapters.verifySession(),{userId,sessionId,expiresAt:200,permanent:true});assert.deepEqual(calls,[['claims',token],['user',token]]);});
test('no token and invalid verified claims deny before current user call',async()=>{for(const overrides of [{getSession:async()=>({data:{session:null}})},{getClaims:async()=>({error:{}})},{getClaims:async()=>({data:{claims:{...claims,is_anonymous:true}}})},{getClaims:async()=>({data:{claims:{...claims,role:'anon'}}})}]){const {adapters,calls}=make(overrides);assert.equal(await adapters.verifySession(),null);assert.equal(calls.some(c=>c[0]==='user'),false);}});
test('current user must match verified permanent identity',async()=>{for(const bad of [null,{...user,id:'other'},{...user,is_anonymous:true},{id:userId}]){const {adapters}=make({getUser:async()=>({data:{user:bad}})});assert.equal(await adapters.verifySession(),null);}});
test('active session and profile lookup are scoped to verified IDs',async()=>{const {adapters,calls}=make();assert.equal(await adapters.isSessionActive({userId,sessionId}),true);assert.deepEqual(calls,[['active',{userId,sessionId}]]);assert.deepEqual(await adapters.readProfile(userId),{id:userId,role:'user',is_blocked:false});});
test('requires an explicit active-session verifier and rejects nonboolean success',async()=>{assert.throws(()=>createSupabaseProductionAuthAdapters({client:{}}));const adapters=createSupabaseProductionAuthAdapters({client:{},verifyActiveSession:async()=>1});assert.equal(await adapters.isSessionActive({userId,sessionId}),false);});
