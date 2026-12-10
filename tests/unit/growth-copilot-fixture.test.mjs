import test from "node:test";
import assert from "node:assert/strict";
import {growthCopilotEnabled,buildGrowthPlan,toggleGrowthTask,parseGrowthWorkspace,SAMPLE_PROFILE,AUDIT_ITEMS,PLATFORMS,GOALS} from "../../lib/ai/growth-copilot-fixture.mjs";
test("fixture gate denies production, previews, wrong backend and absent flag",()=>{
 const env={SOCIALRUSH_GROWTH_COPILOT_FIXTURE:"1",NEXT_PUBLIC_SUPABASE_URL:"http://localhost:3001"};
 assert.equal(growthCopilotEnabled(env),true);
 for(const patch of [{VERCEL_ENV:"production"},{VERCEL_ENV:"preview"},{SOCIALRUSH_GROWTH_COPILOT_FIXTURE:"0"},{NEXT_PUBLIC_SUPABASE_URL:"https://example.com"}])assert.equal(growthCopilotEnabled({...env,...patch}),false);
});
test("self-assessment is transparent and deduplicated",()=>{
 const p=buildGrowthPlan(SAMPLE_PROFILE);assert.equal(p.score,33);assert.equal(p.audit.length,6);assert.equal(p.audit.filter(x=>x.done).length,2);
 assert.equal(buildGrowthPlan({...SAMPLE_PROFILE,checks:["bio","bio"]}).score,17);
 assert.equal(buildGrowthPlan({...SAMPLE_PROFILE,checks:AUDIT_ITEMS.map(x=>x.id)}).score,100);
 assert.equal(buildGrowthPlan({...SAMPLE_PROFILE,checks:[]}).score,0);
});
test("platform, niche and goal personalize thirty unique ordered daily tasks",()=>{
 for(const platform of PLATFORMS)for(const goal of GOALS){
 const p=buildGrowthPlan({...SAMPLE_PROFILE,platform,goal,niche:"Bicycle repair"});
 assert.equal(p.days.length,30);assert.deepEqual(p.days.map(d=>d.day),Array.from({length:30},(_,i)=>i+1));assert.equal(new Set(p.days.map(d=>d.title)).size,30);
 assert.ok(p.days.every(d=>d.title.includes("Bicycle repair")&&d.task&&d.format));assert.equal(p.goal,goal);assert.ok(p.strategy.metric);
 }
 assert.notEqual(buildGrowthPlan({...SAMPLE_PROFILE,platform:"YouTube"}).days[2].format,buildGrowthPlan(SAMPLE_PROFILE).days[2].format);
 assert.notEqual(buildGrowthPlan({...SAMPLE_PROFILE,goal:"Audience growth"}).strategy.metric,buildGrowthPlan(SAMPLE_PROFILE).strategy.metric);
});
test("reject invalid profiles and bound task progress",()=>{
 for(const input of [null,{...SAMPLE_PROFILE,niche:" "},{...SAMPLE_PROFILE,niche:"a".repeat(101)},{...SAMPLE_PROFILE,goal:"bad"},{...SAMPLE_PROFILE,platform:"bad"},{...SAMPLE_PROFILE,checks:["bad"]}])assert.throws(()=>buildGrowthPlan(input),/INVALID_PROFILE/);
 assert.deepEqual(toggleGrowthTask([2,2,999],1),[1,2]);assert.deepEqual(toggleGrowthTask([1,2],1),[2]);assert.throws(()=>toggleGrowthTask([],31),/INVALID_DAY/);
 const all=Array.from({length:30},(_,i)=>i+1).reduce((done,day)=>toggleGrowthTask(done,day),[]);assert.equal(all.length,30);
});

test("saved fixture snapshot validation rejects corrupted content and task state",()=>{
 const plan=buildGrowthPlan(SAMPLE_PROFILE);
 const snapshot={planId:"p1",revision:2,profile:SAMPLE_PROFILE,plan,done:[2,1]};
 assert.deepEqual(parseGrowthWorkspace(snapshot).done,[1,2]);
 assert.equal(parseGrowthWorkspace(null),null);
 for(const invalid of [{...snapshot,done:[1,1]},{...snapshot,done:[31]},{...snapshot,plan:{...plan,score:99}},{...snapshot,planId:"invalid id"}])assert.throws(()=>parseGrowthWorkspace(invalid));
});
