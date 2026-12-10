import test from "node:test";
import assert from "node:assert/strict";
import {createSyntheticProvider} from "../../lib/ai/synthetic-provider.mjs";
import {recoveryFixtureEnabled,runFixtureRecoverySchedule} from "../../lib/ai/fixture-recovery-scheduler.mjs";
const input={tool:"caption",language:"en",topic:"Synthetic bakery"};
const env={AI_FIXTURE_ONLY:"1",SOCIALRUSH_SECURE_FIXTURE:"1",SOCIALRUSH_SECURE_FIXTURE_KEY:"ab".repeat(32),NEXT_PUBLIC_SUPABASE_URL:"http://localhost:3001",PGPASSWORD:"wallet_fixture_only",SOCIALRUSH_UNIFIED_FIXTURE:"1",SOCIALRUSH_RECOVERY_FIXTURE:"1"};
test("deterministic zero-cost sandbox, bounded timeout and injected faults",async()=>{
 const provider=createSyntheticProvider();
 const a=await provider(input);
 assert.deepEqual(await provider(input),a);
 assert.equal(a.mock,true);assert.equal(a.providerCostPaise,0);assert.match(a.content,/^\[MOCK ONLY\]/);
 await assert.rejects(()=>provider({...input,tool:"unknown"}),/INVALID_SANDBOX_INPUT/);
 assert.throws(()=>createSyntheticProvider({mode:"real"}),/INVALID_SANDBOX_CONFIG/);
 assert.throws(()=>createSyntheticProvider({deadlineMs:0}),/INVALID_SANDBOX_CONFIG/);
 await assert.rejects(()=>createSyntheticProvider({mode:"unavailable"})(input),/SYNTHETIC_PROVIDER_UNAVAILABLE/);
 await assert.rejects(()=>createSyntheticProvider({mode:"timeout",deadlineMs:10})(input),/SYNTHETIC_TIMEOUT/);
 assert.equal((await createSyntheticProvider({mode:"invalid-cost"})(input)).providerCostPaise,1);
 assert.equal((await createSyntheticProvider({mode:"invalid-output"})(input)).content,"Malformed fixture output");
});
test("recovery schedule refuses hosted and missing fixture gates before transport",async()=>{
 assert.equal(recoveryFixtureEnabled(env),true);
 let calls=0;const call=async()=>{calls++;return "none";};
 for(const e of [{},{...env,VERCEL_ENV:"preview"},{...env,VERCEL_ENV:"production"},{...env,SOCIALRUSH_RECOVERY_FIXTURE:"0"},{...env,SOCIALRUSH_UNIFIED_FIXTURE:"0"},{...env,NEXT_PUBLIC_SUPABASE_URL:"https://example.com"}]){
  await assert.rejects(()=>runFixtureRecoverySchedule({env:e,call}),/RECOVERY_FIXTURE_DISABLED/);
 }
 for(const config of [{ticks:0},{ticks:11},{batchSize:21},{intervalMs:9}]){
  await assert.rejects(()=>runFixtureRecoverySchedule({env,call,...config}),/INVALID_RECOVERY_CONFIG/);
 }
 assert.equal(calls,0);
});
test("bounded ticks continue after transient database error; cancel before next tick",async()=>{
 let attempts=0,waits=0;
 const stats=await runFixtureRecoverySchedule({env,ticks:3,batchSize:2,intervalMs:10,wait:async()=>{waits++;},call:async(name,args)=>{
  assert.equal(name,"recover_one_unified_generation");assert.deepEqual(args,[]);
  attempts++;
  if(attempts===1)throw Error("transient");
  return attempts===2||attempts===3?"refunded":"none";
 }});
 assert.deepEqual(stats,{mock:true,ticks:3,attempts:4,refunded:2,empty:1,failures:1});assert.equal(waits,2);
 const ctrl=new AbortController();
 const canceled=await runFixtureRecoverySchedule({env,ticks:3,batchSize:2,intervalMs:10,signal:ctrl.signal,wait:async()=>{ctrl.abort();},call:async()=>"none"});
 assert.equal(canceled.ticks,1);assert.equal(canceled.attempts,1);
});
