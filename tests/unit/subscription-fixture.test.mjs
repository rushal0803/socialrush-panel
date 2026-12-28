import test from "node:test";
import assert from "node:assert/strict";
import {SUBSCRIPTION_PLANS,subscriptionFixtureEnabled,initialSubscription,subscriptionView,applySubscriptionEvent,createSubscriptionFixture} from "../../lib/ai/subscription-fixture.mjs";
const env={SOCIALRUSH_SUBSCRIPTION_FIXTURE:"1",NEXT_PUBLIC_SUPABASE_URL:"http://localhost:3001"};
const actor={id:"synthetic-a",blocked:false},other={id:"synthetic-b",blocked:false};
const checkout=(eventId,planId,outcome="success")=>({eventId,action:"checkout",planId,outcome});
const action=(eventId,action)=>({eventId,action});
const renew=(eventId,outcome="success")=>({eventId,action:"renew",outcome});
const consume=(eventId,tool)=>({eventId,action:"consume",tool});
test("catalogue prices and monthly allocations match proposal",()=>{
 assert.deepEqual(SUBSCRIPTION_PLANS.map(p=>[p.id,p.pricePaise,p.credits]),[["free",0,10],["creator",99900,150],["business",199900,300],["agency",499900,600]]);
 assert.ok(Object.isFrozen(SUBSCRIPTION_PLANS)&&Object.isFrozen(SUBSCRIPTION_PLANS[0].features));
});
test("localhost-only fixture denies hosted production and preview, wrong URL and missing opt-in",()=>{
 assert.equal(subscriptionFixtureEnabled(env),true);
 for(const invalid of [{...env,VERCEL_ENV:"production"},{...env,VERCEL_ENV:"preview"},{...env,NEXT_PUBLIC_SUPABASE_URL:"https://example.com"},{...env,SOCIALRUSH_SUBSCRIPTION_FIXTURE:"0"},{}]){
  assert.equal(subscriptionFixtureEnabled(invalid),false);assert.throws(()=>createSubscriptionFixture(invalid),/FIXTURE_DISABLED/);
 }
});
test("successful upgrades preserve usage, failed checkout grants nothing, renewal resets allocation",()=>{
 const f=createSubscriptionFixture(env);
 let v=f.apply(actor,consume("u1","caption"));assert.equal(v.remaining,9);
 v=f.apply(actor,checkout("c1","creator","failed"));assert.equal(v.planId,"free");assert.equal(v.remaining,9);assert.equal(v.history.at(-1).outcome,"failed");
 v=f.apply(actor,checkout("c2","creator"));assert.equal(v.remaining,149);
 v=f.apply(actor,consume("u2","reel-script"));assert.equal(v.remaining,147);
 v=f.apply(actor,checkout("c3","business"));assert.equal(v.remaining,297);assert.ok(v.features.includes("growth-copilot"));
 v=f.apply(actor,checkout("c4","agency"));assert.equal(v.remaining,597);assert.ok(v.features.includes("agency-preview"));
 v=f.apply(actor,renew("r1"));assert.equal(v.remaining,600);assert.equal(v.used,0);assert.equal(v.periodStart,"2027-02-01");assert.equal(v.periodEnd,"2027-03-01");
 assert.equal(v.chargedPaise,0);assert.ok(v.history.every(e=>e.chargedPaise===0));
});
test("cancellation, resume, expiry and failed renewal have deterministic free fallback",()=>{
 const f=createSubscriptionFixture(env);f.apply(actor,checkout("c1","business"));
 let v=f.apply(actor,action("x1","cancel"));assert.equal(v.planId,"business");assert.equal(v.cancelAtEnd,true);assert.equal(v.remaining,300);
 v=f.apply(actor,action("x2","resume"));assert.equal(v.cancelAtEnd,false);
 v=f.apply(actor,action("x3","cancel"));v=f.apply(actor,renew("r1"));assert.equal(v.planId,"free");assert.equal(v.status,"canceled");assert.equal(v.remaining,10);assert.ok(!v.features.includes("growth-copilot"));
 f.apply(actor,checkout("c2","creator"));v=f.apply(actor,renew("r2","failed"));assert.equal(v.status,"payment_failed");assert.equal(v.planId,"free");assert.equal(v.remaining,10);assert.equal(v.chargedPaise,0);
});
test("trusted fixture authorization, forged event fields, locked tools and quota fail closed",()=>{
 const f=createSubscriptionFixture(env);
 for(const a of [null,{}, {id:"synthetic-a",blocked:true},{id:"synthetic-a"},{id:"invalid actor!",blocked:false}]){
  assert.throws(()=>f.read(a),/AUTH_REQUIRED/);assert.throws(()=>f.apply(a,checkout("c1","agency")),/AUTH_REQUIRED/);
 }
 for(const extra of [{actorId:other.id},{pricePaise:1},{credits:9999},{status:"paid"}])assert.throws(()=>f.apply(actor,{...checkout("c1","agency"),...extra}),/INVALID_EVENT/);
 assert.throws(()=>f.apply(actor,checkout("bad","unknown")),/INVALID_PLAN/);
 assert.throws(()=>f.apply(actor,consume("bad","growth-plan")),/FEATURE_NOT_ENTITLED/);
 assert.throws(()=>f.apply(actor,consume("bad","__proto__")),/INVALID_TOOL/);
 for(let i=0;i<10;i++)f.apply(actor,consume("u"+i,"caption"));
 assert.throws(()=>f.apply(actor,consume("overflow","caption")),/INSUFFICIENT_CREDITS/);
 assert.equal(f.read(actor).remaining,0);assert.equal(f.read(other).remaining,10);
});
test("idempotency is identity scoped, conflicts reject, old replay cannot revert newer state",()=>{
 const f=createSubscriptionFixture(env);const first=checkout("shared","creator");
 f.apply(actor,first);f.apply(actor,consume("use","caption"));let v=f.apply(actor,first);assert.equal(v.remaining,149);assert.equal(v.history.length,2);
 assert.throws(()=>f.apply(actor,checkout("shared","business")),/IDEMPOTENCY_CONFLICT/);
 f.apply(other,checkout("shared","agency"));assert.equal(f.read(other).planId,"agency");assert.equal(f.read(actor).planId,"creator");
 v=f.apply(actor,checkout("up","business"));v=f.apply(actor,first);assert.equal(v.planId,"business");assert.equal(v.history.length,3);
 v.features.push("agency-preview");v.history[0].planId="agency";assert.ok(!f.read(actor).features.includes("agency-preview"));assert.equal(f.read(actor).history[0].planId,"creator");
 assert.throws(()=>f.apply(actor,checkout("down","creator")),/UPGRADE_ONLY/);
});
test("pure reducer is deterministic, bounded and does not mutate its prior state",()=>{
 const start=initialSubscription(), input=checkout("c1","creator");
 const a=applySubscriptionEvent(start,input),b=applySubscriptionEvent(start,input);
 assert.deepEqual(a,b);assert.equal(start.events.length,0);assert.equal(subscriptionView(start).remaining,10);
 let s=start;for(let i=0;i<200;i++)s=applySubscriptionEvent(s,i%2===0?consume("e"+i,"caption"):renew("e"+i));
 assert.throws(()=>applySubscriptionEvent(s,consume("e200","caption")),/FIXTURE_EVENT_LIMIT/);
 assert.equal(applySubscriptionEvent(s,consume("e0","caption")),s);
});
