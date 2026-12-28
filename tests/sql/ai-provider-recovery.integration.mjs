import test from "node:test";
import assert from "node:assert/strict";
import {promisify} from "node:util";
import {execFile} from "node:child_process";
import {psql} from "./ai-local-transport.mjs";
import {secureFixtureCall} from "../../lib/ai/secure-fixture-transport.mjs";
import {unifiedCall} from "../../lib/ai/unified-fixture-call.mjs";
import {createDurableAdapter,createDurableMockApi} from "../../lib/ai/durable-mock-api.mjs";
import {createSyntheticProvider} from "../../lib/ai/synthetic-provider.mjs";
import {runFixtureRecoverySchedule,recoveryFixtureEnabled} from "../../lib/ai/fixture-recovery-scheduler.mjs";
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const A=id(95),B=id(96),C=id(97),D=id(98);
const db=createDurableAdapter(unifiedCall(secureFixtureCall));
const input=requestId=>({requestId,tool:"caption",language:"en",topic:"Synthetic bakery"});
const req=requestId=>new Request("http://localhost:3001/api/ai/generate",{method:"POST",headers:{origin:"http://localhost:3001","content-type":"application/json"},body:JSON.stringify(input(requestId))});
const handler=(user,provider,adapter=db)=>createDurableMockApi({adapter,authorize:async()=>({id:user,blocked:false}),enabled:()=>true,provider});
const expire=(user,key)=>psql("update socialrush_ai.unified_credit_operations set expires_at=clock_timestamp()-interval '1 second' where user_id=:'a'::uuid and op_id=:'b';",[user,key]);
const state=(user,key)=>db.read(user,key);
const balance=async user=>(await db.snapshot(user)).balance;
test("synthetic provider faults refund once; ambiguous commit is replayable; worker recovers orphaned and old-cycle work",async()=>{
 assert.equal(recoveryFixtureEnabled(),true);
 await psql("insert into auth.users values (:'a'::uuid),(:'b'::uuid),(:'c'::uuid),(:'d'::uuid); insert into socialrush_ai.mock_fixture_identities(user_id,role,blocked,anonymous) select id,'customer',false,false from auth.users where id in (:'a'::uuid,:'b'::uuid,:'c'::uuid,:'d'::uuid);",[A,B,C,D]);
 const ok=handler(A,createSyntheticProvider());
 const first=await ok(req("success"));assert.equal(first.status,200);const content=await first.json();assert.match(content.content,/Synthetic draft for Synthetic bakery/);
 assert.deepEqual(await (await handler(A,()=>{throw Error("provider must not run")})(req("success"))).json(),content);
 assert.equal(await balance(A),9);
 for(const mode of ["unavailable","timeout","invalid-output","invalid-cost"]){
  let calls=0;const provider=createSyntheticProvider({mode,deadlineMs:10});
  const run=handler(A,async v=>{calls++;return provider(v);});
  for(let i=0;i<2;i++){
   const r=await run(req(mode));assert.equal(r.status,503);assert.deepEqual(await r.json(),{error:"MOCK_GENERATION_FAILED",refundedCredits:1});
  }
  assert.equal(calls,1);assert.equal((await state(A,mode)).state,"refunded");assert.equal(await balance(A),9);
 }
 const lostCommit={...db,complete:async(...args)=>{await db.complete(...args);throw Error("response lost");}};
 assert.equal((await handler(A,createSyntheticProvider(),lostCommit)(req("lost-commit"))).status,503);
 assert.equal((await state(A,"lost-commit")).state,"completed");
 assert.equal((await handler(A,()=>{throw Error("replay executed provider")})(req("lost-commit"))).status,200);
 assert.equal(await balance(A),8);
 const lostBeforeCommit={...db,complete:async()=>{throw Error("no committed response");}};
 assert.equal((await handler(B,createSyntheticProvider(),lostBeforeCommit)(req("orphan"))).status,503);
 assert.equal((await state(B,"orphan")).state,"reserved");assert.equal(await balance(B),9);
 await expire(B,"orphan");
 // Renew while reservation is in the prior month.
 await secureFixtureCall("apply_unified_subscription",[B,JSON.stringify({eventId:"renew",action:"renew",outcome:"success"}),0]);
 assert.equal(await balance(B),10);
 // Another orphan is blocked after admission. Recovery cannot depend on live session access.
 await db.reserve(C,input("blocked-orphan"));await expire(C,"blocked-orphan");
 await psql("update socialrush_ai.mock_fixture_identities set blocked=true where user_id=:'a'::uuid;",[C]);
 // Live reservation must survive a recovery pass.
 await db.reserve(D,input("fresh"));
 const [w1,w2]=await Promise.all([runFixtureRecoverySchedule({ticks:2,intervalMs:10,batchSize:20}),runFixtureRecoverySchedule({ticks:2,intervalMs:10,batchSize:20})]);
 assert.equal(w1.failures+w2.failures,0);assert.ok(w1.refunded+w2.refunded>=2);
 assert.equal((await state(B,"orphan")).state,"refunded");
 assert.equal((await state(C,"blocked-orphan")).state,"refunded");
 assert.equal((await state(D,"fresh")).state,"reserved");
 assert.equal(await balance(B),10);
 assert.equal(await db.complete(B,"orphan","[MOCK ONLY] late output"),"refunded");
 assert.equal((await state(B,"orphan")).content,null);
 assert.equal(await balance(B),10);
 await expire(D,"fresh");
 // Execute the actual local scheduler entrypoint in a new process.
 const execute=promisify(execFile);
 const {stdout}=await execute(process.execPath,["scripts/ai-fixture-recovery.mjs"],{env:process.env,timeout:30000});
 const summary=JSON.parse(stdout.trim());assert.equal(summary.ticks,3);assert.equal(summary.failures,0);assert.ok(summary.refunded>=1);
 assert.equal((await state(D,"fresh")).state,"refunded");assert.equal(await balance(D),10);
 await assert.rejects(()=>execute(process.execPath,["scripts/ai-fixture-recovery.mjs"],{env:{...process.env,VERCEL_ENV:"production"},timeout:3000}),/RECOVERY_FIXTURE_DISABLED/);
 assert.equal(await balance(A),8);
 assert.equal(await psql("select count(*) from socialrush_ai.credit_ledger where user_id in (:'a'::uuid,:'b'::uuid,:'c'::uuid,:'d'::uuid);",[A,B,C,D]),"0");
 console.log("PASS: synthetic provider failures, lost responses, competing recovery workers and local scheduler; no real provider calls");
});
