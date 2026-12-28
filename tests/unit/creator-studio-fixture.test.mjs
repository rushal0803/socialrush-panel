import test from "node:test";
import assert from "node:assert/strict";
import { initialStudio,generateStudio,studioEnabled,STUDIO_TOOLS } from "../../lib/ai/creator-studio-fixture.mjs";
test("fixture flag denies production and unrelated backends",()=>{
 const env={SOCIALRUSH_CREATOR_STUDIO_FIXTURE:"1",NEXT_PUBLIC_SUPABASE_URL:"http://localhost:3001"};
 assert.equal(studioEnabled(env),true);
 assert.equal(studioEnabled({...env,VERCEL_ENV:"production"}),false);
 assert.equal(studioEnabled({...env,VERCEL_ENV:"preview"}),false);
 assert.equal(studioEnabled({...env,SOCIALRUSH_CREATOR_STUDIO_FIXTURE:"0"}),false);
 assert.equal(studioEnabled({...env,NEXT_PUBLIC_SUPABASE_URL:"https://example.com"}),false);
});
test("all four tools charge the correct fixture cost and add history",()=>{
 let s=initialStudio();
 for(const t of STUDIO_TOOLS){const previous=s.balance;s=generateStudio(s,t.id,"Bakery","English");assert.equal(s.balance,previous-t.cost);assert.match(s.output,/^\[MOCK ONLY/);assert.equal(s.history[0].cost,t.cost);}
 assert.equal(s.balance,1);assert.equal(s.history.length,4);
 const failed=generateStudio(s,"content-calendar","Bakery","English");assert.equal(failed.balance,1);assert.equal(failed.history.length,4);assert.match(failed.error,/Not enough/);
 assert.equal(initialStudio().balance,10);assert.equal(initialStudio().history.length,0);
});
test("invalid topic, tool or language never spends credits",()=>{
 for(const [tool,topic,lang] of [["caption"," ","English"],["caption","x".repeat(501),"English"],["unknown","Bakery","English"],["caption","Bakery","invalid"]]){
 const s=generateStudio(initialStudio(),tool,topic,lang);assert.equal(s.balance,10);assert.equal(s.history.length,0);assert.ok(s.error);
 }
});
