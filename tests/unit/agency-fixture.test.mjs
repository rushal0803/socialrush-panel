import test from "node:test";
import assert from "node:assert/strict";
import {agencyFixtureEnabled,createAgencyFixture,initialAgency,agencyView,applyAgencyEvent,agencyReport} from "../../lib/ai/agency-fixture.mjs";
const env={SOCIALRUSH_AGENCY_FIXTURE:"1",NEXT_PUBLIC_SUPABASE_URL:"http://localhost:3001"};
const owner={agencyId:"agency-a",memberId:"owner",blocked:false},manager={...owner,memberId:"manager"},analyst={...owner,memberId:"analyst"};
const add=(eventId,clientId="new-client")=>({eventId,action:"addClient",clientId,name:"Demo Bookshop",platform:"LinkedIn",goal:"Qualified inquiries"});
const report=(eventId,clientId="bakery")=>({eventId,action:"generateReport",clientId});
test("localhost-only fixture gate denies all hosted environments",()=>{
 assert.equal(agencyFixtureEnabled(env),true);
 for(const e of [{...env,VERCEL_ENV:"production"},{...env,VERCEL_ENV:"preview"},{...env,NEXT_PUBLIC_SUPABASE_URL:"https://example.com"},{}]){
  assert.equal(agencyFixtureEnabled(e),false);assert.throws(()=>createAgencyFixture(e),/FIXTURE_DISABLED/);
 }
});
test("synthetic metrics are accurate, zero denominators are explicit",()=>{
 const v=agencyView(initialAgency(),owner);assert.deepEqual(v.totals,{clients:3,reach:26500,leads:37});
 assert.equal(v.clients[0].report.reachChange,20);assert.equal(v.clients[0].report.interactionRate,3.5);
 assert.equal(agencyReport({metrics:{reach:0,previousReach:0,interactions:0,leads:0}}).interactionRate,null);
});
test("client management and reports use a shared bounded synthetic allowance",()=>{
 const f=createAgencyFixture(env);let v=f.apply(manager,add("add"));assert.equal(v.totals.clients,4);
 assert.equal(v.clients.at(-1).report.reachChange,null);
 v=f.apply(owner,report("r1"));assert.equal(v.remaining,595);
 v=f.apply(manager,{eventId:"archive",action:"archiveClient",clientId:"bakery"});assert.equal(v.totals.clients,3);assert.equal(v.totals.reach,14500);
 assert.throws(()=>f.apply(owner,report("r2")),/CLIENT_ARCHIVED/);
 v=f.apply(owner,{eventId:"restore",action:"restoreClient",clientId:"bakery"});assert.equal(v.totals.clients,4);
 assert.equal(f.apply(owner,report("r1")).remaining,595);
 assert.throws(()=>f.apply(owner,report("r1","cycle")),/IDEMPOTENCY_CONFLICT/);
});
test("role policy, protected owner, entitlement and cross-agency denial",()=>{
 const f=createAgencyFixture(env);
 assert.equal(f.read(analyst).permissions.manageClients,false);
 for(const event of [add("a"),report("b"),{eventId:"c",action:"archiveClient",clientId:"bakery"}])assert.throws(()=>f.apply(analyst,event),/ROLE_FORBIDDEN/);
 assert.throws(()=>f.apply(manager,{eventId:"d",action:"setRole",memberId:"analyst",role:"manager"}),/ROLE_FORBIDDEN/);
 assert.throws(()=>f.apply(owner,{eventId:"e",action:"setRole",memberId:"owner",role:"analyst"}),/OWNER_PROTECTED/);
 assert.throws(()=>f.apply(owner,{eventId:"f",action:"setRole",memberId:"manager",role:"owner"}),/INVALID_ROLE/);
 f.apply(owner,{eventId:"g",action:"setRole",memberId:"manager",role:"analyst"});
 assert.equal(f.read(manager).role,"analyst");assert.throws(()=>f.apply(manager,add("h")),/ROLE_FORBIDDEN/);
 assert.throws(()=>f.read({...owner,agencyId:"business-demo"}),/AGENCY_ENTITLEMENT_REQUIRED/);
 assert.throws(()=>f.read({...owner,blocked:true}),/ACCESS_DENIED/);
 assert.throws(()=>f.read({...owner,memberId:"outsider"}),/ACCESS_DENIED/);
 const other={...owner,agencyId:"agency-b"};assert.equal(f.read(other).clients.length,0);
 assert.throws(()=>f.apply(other,report("r")),/CLIENT_NOT_FOUND/);
 f.apply(other,add("a"));assert.equal(f.read(other).clients.length,1);assert.equal(f.read(owner).clients.length,3);
});
test("reject forged event fields, invalid client data and overspend without mutation",()=>{
 const f=createAgencyFixture(env);
 for(const extra of [{agencyId:"agency-b"},{role:"owner"},{credits:999}])assert.throws(()=>f.apply(owner,{...add("bad"),...extra}),/INVALID_EVENT/);
 assert.throws(()=>f.apply(owner,{...add("bad"),name:" "}),/INVALID_CLIENT/);
 assert.throws(()=>f.apply(owner,{...add("bad"),platform:"unknown"}),/INVALID_CLIENT/);
 for(let i=0;i<120;i++)f.apply(owner,report("r"+i));
 assert.equal(f.read(owner).remaining,0);assert.throws(()=>f.apply(owner,report("extra")),/INSUFFICIENT_CREDITS/);
 assert.equal(f.read(owner).events.length,120);
 const snapshot=f.read(owner);snapshot.clients[0].metrics.reach=999;assert.equal(f.read(owner).clients[0].metrics.reach,12000);
});
test("pure reducer preserves prior state and enforces workspace boundaries",()=>{
 const s=initialAgency(),next=applyAgencyEvent(s,owner,add("a"));
 assert.equal(s.clients.length,3);assert.equal(next.clients.length,4);
 assert.throws(()=>agencyView(s,{...owner,agencyId:"agency-b"}),/ACCESS_DENIED/);
 for(let i=0;i<22;i++)next.clients.push({...next.clients[0],id:"fixture"+i});
 assert.throws(()=>applyAgencyEvent(next,owner,add("b","overflow")),/CLIENT_LIMIT_OR_DUPLICATE/);
});
