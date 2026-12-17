import test from "node:test";
import assert from "node:assert/strict";
import {revenueFixtureEnabled,revenueOwnerAllowed,readRevenueFixture,sampleRevenue,calculateRevenue,simulateRevenue,REVENUE_TARGET_PAISE} from "../../lib/ai/revenue-fixture.mjs";
const env={AI_FIXTURE_ONLY:"1",SOCIALRUSH_REVENUE_FIXTURE:"1",NEXT_PUBLIC_SUPABASE_URL:"http://localhost:3001"};
const owner={id:"synthetic-owner",role:"owner",blocked:false};
test("owner fixture is explicit, localhost-only and fails closed on every hosted environment",()=>{
 assert.equal(revenueFixtureEnabled(env),true);assert.equal(revenueOwnerAllowed(owner),true);
 for(const invalid of [{...env,VERCEL_ENV:"production"},{...env,VERCEL_ENV:"preview"},{...env,VERCEL_ENV:"development"},{...env,AI_FIXTURE_ONLY:"0"},{...env,SOCIALRUSH_REVENUE_FIXTURE:"0"},{...env,NEXT_PUBLIC_SUPABASE_URL:"https://example.com"},{}]){
  assert.equal(revenueFixtureEnabled(invalid),false);assert.throws(()=>readRevenueFixture(invalid,owner),/FIXTURE_DISABLED/);
 }
 for(const invalid of [null,{}, {...owner,blocked:true},{...owner,blocked:undefined},{...owner,role:"manager"},{...owner,role:"analyst"},{...owner,id:"customer"}]){
  assert.equal(revenueOwnerAllowed(invalid),false);assert.throws(()=>readRevenueFixture(env,invalid),/OWNER_REQUIRED/);
 }
 assert.equal(readRevenueFixture(env,owner).mock,true);
});
test("sample recurring revenue, cohort reconciliation, funnel and unit economics",()=>{
 const r=calculateRevenue(sampleRevenue());
 assert.equal(r.mrrPaise,22985000);assert.equal(r.arrPaise,275820000);
 assert.equal(r.accounts,1000);assert.equal(r.paid,150);
 assert.equal(r.arpaPaise,153233);assert.equal(r.cacPaise,200000);assert.equal(r.ltvPaise,1149250);
 assert.equal(r.churn,0.1);assert.equal(r.retention,0.9);
 assert.equal(r.signupRate,0.05);assert.equal(r.signupPaidRate,0.015);assert.equal(r.visitorPaidRate,0.00075);
 assert.equal(r.ltvCac,5.74625);
 assert.equal(r.plans.reduce((n,p)=>n+p.mrrPaise,0),r.mrrPaise);
});
test("zero cohort denominators and zero acquisition cost never yield Infinity or NaN",()=>{
 const zero={counts:{free:0,creator:0,business:0,agency:0},openingPaid:0,newPaid:0,churnedPaid:0,visitors:0,signups:0,acquisitionSpendPaise:0,grossMarginBps:0};
 const r=calculateRevenue(zero);assert.equal(r.mrrPaise,0);
 for(const k of ["arpaPaise","cacPaise","ltvPaise","churn","retention","ltvCac","signupRate","signupPaidRate","visitorPaidRate"])assert.equal(r[k],null,k);
 const noChurn=calculateRevenue({...sampleRevenue(),openingPaid:135,churnedPaid:0});assert.equal(noChurn.churn,0);assert.equal(noChurn.ltvPaise,null);
 const freeAcquisition=calculateRevenue({...sampleRevenue(),acquisitionSpendPaise:0});assert.equal(freeAcquisition.cacPaise,0);assert.equal(freeAcquisition.ltvCac,null);
});
test("reject untrusted prices, malformed counts, impossible cohort and nonfinite input",()=>{
 const s=sampleRevenue();
 for(const counts of [{...s.counts,creator:-1},{...s.counts,creator:1.5},{...s.counts,creator:"100"},{...s.counts,creator:Infinity},{...s.counts,creator:NaN},{...s.counts,creator:1000001},{...s.counts,other:1}])assert.throws(()=>calculateRevenue({...s,counts}),/INVALID_COUNTS/);
 for(const invalid of [{...s,mrrPaise:1},{...s,grossMarginBps:10001},{...s,acquisitionSpendPaise:-1}])assert.throws(()=>calculateRevenue(invalid),/INVALID_DATA/);
 for(const invalid of [{...s,openingPaid:151},{...s,churnedPaid:151},{...s,signups:1},{...s,visitors:999}])assert.throws(()=>calculateRevenue(invalid),/INCONSISTENT_PERIOD/);
});
test("₹10 lakh simulator uses exact integer paise and rounds additional accounts upward",()=>{
 const r=simulateRevenue({creator:100,business:40,agency:10});
 assert.equal(REVENUE_TARGET_PAISE,100000000);assert.equal(r.totalPaise,22985000);assert.equal(r.gapPaise,77015000);
 assert.equal(r.progress,0.22985);assert.deepEqual(r.additional.map(p=>p.count),[771,386,155]);
 const empty=simulateRevenue({creator:0,business:0,agency:0});assert.deepEqual(empty.additional.map(p=>p.count),[1002,501,201]);
 const above=simulateRevenue({creator:0,business:0,agency:201});assert.equal(above.totalPaise,100479900);assert.equal(above.gapPaise,0);assert.ok(above.progress>1);assert.ok(above.additional.every(p=>p.count===0));
 for(const invalid of [{creator:-1,business:0,agency:0},{creator:0.5,business:0,agency:0},{creator:100001,business:0,agency:0},{creator:0,business:0,agency:0,pricePaise:1},{creator:"1",business:0,agency:0}])assert.throws(()=>simulateRevenue(invalid),/INVALID_SCENARIO/);
});
test("read-only fixture results cannot mutate future reports",()=>{
 const first=readRevenueFixture(env,owner);first.plans[1].count=99;
 assert.equal(readRevenueFixture(env,owner).plans[1].count,100);
});
