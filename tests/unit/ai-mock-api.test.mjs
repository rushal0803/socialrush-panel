import test from "node:test";
import assert from "node:assert/strict";
import { createMockApi,mockApiEnabled } from "../../lib/ai/mock-api.mjs";
const A="00000000-0000-4000-8000-000000000001", B="00000000-0000-4000-8000-000000000002";
const env={VERCEL_ENV:"preview",SOCIALRUSH_AI_API_ENABLED:"true",SOCIALRUSH_AI_MODE:"mock",NEXT_PUBLIC_SUPABASE_URL:"https://imcysruvfjsexdppxcwc.supabase.co"};
const input={requestId:"r1",tool:"caption",language:"en",topic:"Bakery"};
const req=(body=input,headers={})=>new Request("https://qa.example/api/ai/generate",{method:"POST",headers:{origin:"https://qa.example","content-type":"application/json",...headers},body:JSON.stringify(body)});
const make=(overrides={})=>createMockApi({enabled:()=>true,authorize:async()=>({id:A,blocked:false}),...overrides});
test("flag requires exact preview QA configuration; gate before auth",async()=>{
  assert.equal(mockApiEnabled(env),true);
  for(const e of [{}, {...env,VERCEL_ENV:"production"},{...env,NEXT_PUBLIC_SUPABASE_URL:"https://example.com"},{...env,SOCIALRUSH_AI_API_ENABLED:"false"},{...env,SOCIALRUSH_AI_MODE:"live"}])assert.equal(mockApiEnabled(e),false);
  let calls=0;const h=make({enabled:()=>false,authorize:async()=>{calls++;return null}});
  assert.equal((await h(req())).status,404);assert.equal(calls,0);
});
test("reject anonymous, blocked, missing profile status and auth failure",async()=>{
  for(const [actor,status] of [[null,401],[{id:A,blocked:true},403],[{id:A},403],[{id:"bad",blocked:false},401]])
    assert.equal((await make({authorize:async()=>actor})(req())).status,status);
  assert.equal((await make({authorize:async()=>{throw Error("secret")}})(req())).status,503);
});
test("reject cross-origin, unsupported type, forged actor and oversized body",async()=>{
  const h=make();
  assert.equal((await h(req(input,{origin:"https://other.example"}))).status,403);
  assert.equal((await h(req(input,{"content-type":"text/plain"}))).status,403);
  assert.equal((await h(req({...input,userId:B}))).status,400);
  assert.equal((await h(req({...input,topic:"x".repeat(6000)}))).status,400);
  assert.equal((await h(req({...input,tool:"toString"}))).status,400);
});
test("credit reservation, replay and separate accounts",async()=>{
  let actor=A;const h=make({authorize:async()=>({id:actor,blocked:false})});
  let r=await h(req());assert.equal(r.status,200);const first=await r.json();assert.equal(first.remainingCredits,9);
  assert.deepEqual(await (await h(req())).json(),first);
  assert.equal((await h(req({...input,topic:"different"}))).status,409);
  actor=B;assert.equal((await (await h(req())).json()).remainingCredits,9);
  actor=A;assert.equal((await h(req({...input,requestId:"big",tool:"growth-plan"}))).status,402);
});
test("provider failure refunds exactly once; replay never retries",async()=>{
  let calls=0;const h=make({provider:async()=>{calls++;if(calls===1)throw Error("private");return {mock:true,content:"[MOCK ONLY] ok",providerCostPaise:0}}});
  const r=await h(req({...input,tool:"growth-plan"}));assert.equal(r.status,503);assert.equal((await r.json()).refundedCredits,10);
  assert.equal((await h(req({...input,tool:"growth-plan"}))).status,503);assert.equal(calls,1);
  assert.equal((await (await h(req({...input,requestId:"next",tool:"growth-plan"}))).json()).remainingCredits,0);
});
test("concurrent duplicate cannot double reserve",async()=>{
  let release,entered;const ready=new Promise(r=>entered=r);
  const h=make({provider:()=>{entered();return new Promise(r=>release=r)}});
  const pending=h(req());await ready;
  assert.equal((await h(req())).status,409);
  release({mock:true,content:"[MOCK ONLY] ok",providerCostPaise:0});
  assert.equal((await (await pending).json()).remainingCredits,9);
});
test("rate limit including replays; resets after window",async()=>{
  let time=0;const h=make({now:()=>time});
  for(let i=0;i<10;i++)assert.equal((await h(req())).status,200);
  assert.equal((await h(req())).status,429);
  time=60000;assert.equal((await h(req())).status,200);
});
test("invalid mock output is refunded and no outbound fetch",async()=>{
  const old=globalThis.fetch;globalThis.fetch=()=>{throw Error("unexpected network")};
  try{const h=make({provider:async()=>({mock:true,content:"not labeled",providerCostPaise:1})});
    assert.equal((await h(req())).status,503);
    const good=make();assert.equal((await good(req())).status,200);
  }finally{globalThis.fetch=old;}
});
