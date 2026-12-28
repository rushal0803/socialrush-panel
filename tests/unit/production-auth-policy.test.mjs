import test from 'node:test';
import assert from 'node:assert/strict';
import { createProductionAiAuth } from '../../lib/ai/production-auth-policy.mjs';
const userId='00000000-0000-4000-8000-000000000001';
const sessionId='00000000-0000-4000-8000-000000000002';
const other='00000000-0000-4000-8000-000000000003';
const origin='https://www.getsocialrush.com';
const request=(opts={})=>new Request(opts.url??origin+'/api/ai/future',{method:opts.method??'POST',headers:{origin:opts.origin??origin,'content-type':opts.type??'application/json','x-socialrush-actor':other,'x-socialrush-role':'admin'}});
const good={userId,sessionId,permanent:true,expiresAt:200};
function fixture(overrides={}){
  const calls=[];
  const auth=createProductionAiAuth({env:()=>({SOCIALRUSH_PRODUCTION_AI:'1',VERCEL_ENV:'production'}),now:()=>100000,verifySession:async()=>{calls.push('verify');return good;},isSessionActive:async input=>{calls.push(input);return true;},readProfile:async id=>{calls.push(id);return {id,role:'user',is_blocked:false};},...overrides});
  return {auth,calls};
}
test('disabled or preview fails closed before dependency calls',async()=>{
  for(const env of [{},{SOCIALRUSH_PRODUCTION_AI:'1',VERCEL_ENV:'preview'},{SOCIALRUSH_PRODUCTION_AI:'0',VERCEL_ENV:'production'}]){
    const {auth,calls}=fixture({env:()=>env});assert.equal((await auth(request())).status,404);assert.deepEqual(calls,[]);
  }
});
test('reject foreign host, origin, non JSON and GET before auth',async()=>{
  for(const [opts,status] of [[{url:'https://example.invalid/api/ai'},404],[{origin:'https://example.invalid'},403],[{type:'text/plain'},403],[{method:'GET'},405]]){
    const {auth,calls}=fixture();assert.equal((await auth(request(opts))).status,status);assert.deepEqual(calls,[]);
  }
});
test('valid customer identity comes only from verified session, not spoofed headers',async()=>{
  const {auth,calls}=fixture();assert.deepEqual(await auth(request()),{ok:true,actor:{userId,sessionId,role:'customer'}});assert.deepEqual(calls,['verify',{userId,sessionId},userId]);
});
test('missing, anonymous, expired and malformed sessions fail',async()=>{
  for(const session of [null,{...good,permanent:false},{...good,permanent:undefined},{...good,expiresAt:100},{...good,expiresAt:NaN},{...good,userId:'invalid'},{...good,sessionId:null}]){
    const {auth,calls}=fixture({verifySession:async()=>session});assert.equal((await auth(request())).status,401);assert.deepEqual(calls,[]);
  }
});
test('revoked or indeterminate session fails before profile lookup',async()=>{
  for(const value of [false,null,undefined,'true']){
    const {auth,calls}=fixture({isSessionActive:async()=>value});assert.equal((await auth(request())).status,401);assert.deepEqual(calls,['verify']);
  }
});
test('reject missing, blocked, mismatched and non-customer profiles',async()=>{
  for(const profile of [null,{id:userId,role:'user',is_blocked:true},{id:userId,role:'user',is_blocked:null},{id:other,role:'user',is_blocked:false},{id:userId,role:'admin',is_blocked:false}]){
    const {auth}=fixture({readProfile:async()=>profile});assert.equal((await auth(request())).status,403);
  }
});
test('dependency failures are redacted and fail closed',async()=>{
  for(const key of ['verifySession','isSessionActive','readProfile']){
    const {auth}=fixture({[key]:async()=>{throw new Error('private error');}});assert.deepEqual(await auth(request()),{ok:false,status:503,error:'AUTH_UNAVAILABLE'});
  }
});
