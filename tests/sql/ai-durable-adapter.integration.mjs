// Fixture-only actual PostgreSQL transport. Never read a production connection string.
import assert from "node:assert/strict";
import test from "node:test";
import { spawn } from "node:child_process";
import { createDurableAdapter,createDurableMockApi,recoverMockBatch } from "../../lib/ai/durable-mock-api.mjs";
const A="00000000-0000-4000-8000-000000000021",B="00000000-0000-4000-8000-000000000022",C="00000000-0000-4000-8000-000000000023";
const input={requestId:"r1",tool:"caption",language:"en",topic:"Bakery"};
const requests=(body=input)=>new Request("https://fixture.example/api/ai/generate",{method:"POST",headers:{origin:"https://fixture.example","content-type":"application/json"},body:JSON.stringify(body)});
const history=()=>new Request("https://fixture.example/api/ai/generate");
const queries={
  record_mock_attempt:"select to_jsonb(socialrush_ai.record_mock_attempt(:'a'::uuid));",
  reserve_mock_generation:"select socialrush_ai.reserve_mock_generation(:'a'::uuid,:'b',:'c',:'d');",
  finalize_mock_result:"select to_jsonb(socialrush_ai.finalize_mock_result(:'a'::uuid,:'b',:'c'));",
  finish_mock_generation:"select to_jsonb(socialrush_ai.finish_mock_generation(:'a'::uuid,:'b',:'c'));",
  read_mock_generation:"select socialrush_ai.read_mock_generation(:'a'::uuid,:'b');",
  list_mock_history:"select socialrush_ai.list_mock_history(:'a'::uuid,:'b'::integer);",
  recover_one_mock_generation:"select to_jsonb(socialrush_ai.recover_one_mock_generation());",
};
function psql(sql,values=[]){
  if(process.env.AI_FIXTURE_ONLY!=="1")throw Error("FIXTURE_REQUIRED");
  return new Promise((resolve,reject)=>{
    const args=["-X","-qAt","-v","ON_ERROR_STOP=1","-h","localhost","-U","postgres","-d","ai_credit_fixture"];
    values.forEach((v,i)=>args.push("-v",String.fromCharCode(97+i)+"="+String(v)));
    const child=spawn("psql",args,{env:{PATH:process.env.PATH,PGPASSWORD:process.env.PGPASSWORD},stdio:["pipe","pipe","pipe"]});
    let out="",err="";child.stdout.on("data",x=>out+=x);child.stderr.on("data",x=>err+=x);
    child.on("error",reject);child.on("close",code=>{
      if(code!==0){const m=err.match(/ERROR:\s+([A-Z_]+)/);return reject(Error(m?.[1]??"FIXTURE_SQL_ERROR"));}
      resolve(out.trim());
    });child.stdin.on("error",reject);child.stdin.end(sql+"\n");
  });
}
function adapter(){
  return createDurableAdapter(async(name,args)=>{
    if(!Object.hasOwn(queries,name))throw Error("INVALID_FIXTURE_CALL");
    const v=await psql("set role service_role;\n"+queries[name],args);
    return v?JSON.parse(v):null;
  });
}
const make=(actor,options={})=>createDurableMockApi({adapter:adapter(),enabled:()=>true,authorize:async()=>actor,...options});
test("real database adapter: persistence, replay, authorization, refund, recovery and distributed attempts",async()=>{
  await psql("insert into auth.users values (:'a'::uuid),(:'b'::uuid),(:'c'::uuid); update socialrush_ai.mock_budget_policy set daily_paise_cap=100000,daily_attempt_cap=100000; select socialrush_ai.apply_credit_event(:'a'::uuid,'seed','grant',30); select socialrush_ai.apply_credit_event(:'b'::uuid,'seed','grant',10); select socialrush_ai.apply_credit_event(:'c'::uuid,'seed','grant',10);",[A,B,C]);
  const a={id:A,blocked:false},b={id:B,blocked:false};
  const first=make(a,{provider:async()=>({mock:true,providerCostPaise:0,content:"[MOCK ONLY] bakery result 'quoted'"})});
  let res=await first(requests());assert.equal(res.status,200);let body=await res.json();assert.equal(body.content,"[MOCK ONLY] bakery result 'quoted'");
  // New handler and new connections model a worker restart.
  const second=make(a,{provider:async()=>{throw Error("replay must not call provider")}});
  res=await second(requests());assert.equal(res.status,200);assert.deepEqual(await res.json(),body);
  assert.equal((await second(requests({...input,topic:"different"}))).status,409);
  assert.equal((await second(requests({...input,userId:B}))).status,400);
  assert.equal((await make(null)(history())).status,401);
  assert.equal((await make({id:A,blocked:true})(history())).status,403);
  assert.equal((await make(b)(history())).status,200);
  assert.deepEqual((await (await make(b)(history())).json()).history,[]);
  const saved=(await (await second(history())).json()).history;
  assert.equal(saved.length,1);assert.equal(saved[0].content,body.content);
  const failure={...input,requestId:"failed",tool:"growth-plan"};
  res=await second(requests(failure));assert.equal(res.status,503);assert.equal((await res.json()).refundedCredits,10);
  assert.equal((await second(requests(failure))).status,503);
  assert.equal(Number(await psql("select balance from socialrush_ai.credit_accounts where user_id=:'a'::uuid;",[A])),29);
  // Reservation committed by a worker that disappears before completion.
  const db=adapter();const orphan={...input,requestId:"orphan",tool:"reel-script"};
  assert.equal((await db.reserve(A,orphan)).claimed,true);
  await psql("update socialrush_ai.generation_reservations set expires_at=clock_timestamp()-interval '1 second' where user_id=:'a'::uuid and request_id='orphan';",[A]);
  assert.ok(await recoverMockBatch(adapter(),100)>=1);
  assert.equal((await db.read(A,"orphan")).state,"refunded");
  assert.equal(await db.complete(A,"orphan","[MOCK ONLY] late"),"refunded");
  assert.equal((await db.read(A,"orphan")).content,null);
  assert.equal(Number(await psql("select balance from socialrush_ai.credit_accounts where user_id=:'a'::uuid;",[A])),29);
  // Distributed attempts include invalid and blocked requests, even without a reservation.
  // Start near the beginning of a fixed minute, or skip only this boundary-sensitive
  // assertion if the fixture clock crosses a minute during the parallel requests.
  const before=await psql("select date_trunc('minute',clock_timestamp())::text;");
  const blocked=Array.from({length:24},()=>make({id:C,blocked:true})(requests()));
  const results=await Promise.all(blocked);
  const after=await psql("select date_trunc('minute',clock_timestamp())::text;");
  if(before===after){assert.equal(results.filter(x=>x.status===403).length,20);assert.equal(results.filter(x=>x.status===429).length,4);}
  else {assert.ok(results.every(x=>[403,429].includes(x.status)));console.log("Minute rollover observed; fixed-window exact-count assertion covered by SQL fixture.");}
  assert.equal((await db.history(C)).length,0);
  // Global attempt cap independently of identity. Seed the current fixture bucket.
  await psql("update socialrush_ai.global_request_attempts set minute_start=date_trunc('minute',clock_timestamp()),attempts=300;");
  assert.equal(await db.attempt(B),false);
  // Authenticated users cannot directly access server-only persistence or counters.
  await assert.rejects(()=>psql("set role authenticated; select socialrush_ai.list_mock_history(:'a'::uuid,20);",[A]));
  await assert.rejects(()=>psql("set role authenticated; select socialrush_ai.record_mock_attempt(:'a'::uuid);",[A]));
  await assert.rejects(()=>psql("set role authenticated; select mock_content from socialrush_ai.generation_reservations;"));
});
