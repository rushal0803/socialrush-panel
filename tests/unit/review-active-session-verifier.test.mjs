import test from 'node:test';
import assert from 'node:assert/strict';
import {createReviewActiveSessionVerifier} from '../../lib/ai/review-active-session-verifier.mjs';
const userId='00000000-0000-4000-8000-000000000004',sessionId='00000000-0000-4000-8000-000000000101';
const make=rpc=>createReviewActiveSessionVerifier({adminClient:{rpc},maxAgeSeconds:86400,idleSeconds:3600});
test('server binds both verified IDs and explicit policy',async()=>{
 const fn=make(async(name,args)=>{assert.equal(name,'ai_verify_active_session_review');assert.deepEqual(args,{p_user_id:userId,p_session_id:sessionId,p_max_age_seconds:86400,p_idle_seconds:3600});return {data:true};});
 assert.equal(await fn({userId,sessionId}),true);
});
test('bad IDs deny without calling database',async()=>{
 const fn=make(async()=>{throw Error('unexpected call');});assert.equal(await fn({userId,sessionId:'invalid'}),false);
});
test('nonboolean or false result denies; errors redacted',async()=>{
 for(const value of [false,null,undefined,'true',1])assert.equal(await make(async()=>({data:value}))({userId,sessionId}),false);
 await assert.rejects(make(async()=>({error:{message:'private'}}))({userId,sessionId}),/SESSION_VERIFICATION_UNAVAILABLE/);
});
test('requires explicit bounded server policy',()=>{
 for(const [age,idle] of [[0,1],[86400,0],[86400,86401],[1.5,1],[undefined,1]])assert.throws(()=>createReviewActiveSessionVerifier({adminClient:{rpc(){}},maxAgeSeconds:age,idleSeconds:idle}),/SESSION_POLICY_CONFIGURATION/);
});
