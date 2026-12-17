import test from "node:test";
import assert from "node:assert/strict";
import {unifiedCall} from "../../lib/ai/unified-fixture-call.mjs";
import {validateUnifiedCredits} from "../../lib/ai/unified-credit-view.mjs";
import {validateSubscriptionSnapshot} from "../../lib/ai/subscription-mock-api.mjs";
test("unified routing never falls through to legacy credit pools",async()=>{
 const calls=[];const call=unifiedCall(async(name,args)=>{calls.push([name,args]);return true;});
 await call("reserve_mock_generation",["u","id","fp","caption"]);
 await call("finish_mock_generation",["u","id","refund"]);
 await call("finalize_mock_result",["u","id","[MOCK ONLY]"]);
 await call("save_growth_plan",["u","id","p","plan"]);
 await call("apply_mock_agency",["a","u","event",0]);
 await call("read_mock_subscription",["u"]);
 assert.deepEqual(calls.map(x=>x[0]),["reserve_unified_generation","finish_unified_generation","finish_unified_generation","save_unified_growth","apply_unified_agency","read_unified_subscription"]);
 assert.deepEqual(calls[1][1],["u","id","refund",""]);
 assert.throws(()=>call("apply_credit_event",[]),/INVALID_UNIFIED_CALL/);
 assert.throws(()=>call("finish_mock_generation",["u","id","complete"]),/INVALID_UNIFIED_CALL/);
});
test("monthly credit summary reconciles with catalog and lifecycle",()=>{
 const c={planId:"free",cycle:0,allocation:10,used:1,remaining:9};
 assert.deepEqual(validateUnifiedCredits(c,"free",0),c);
 for(const invalid of [{...c,remaining:10},{...c,used:-1},{...c,allocation:600},{...c,cycle:1},{...c,planId:"agency"}])assert.throws(()=>validateUnifiedCredits(invalid,"free",0),/INVALID_UNIFIED_CREDITS/);
 const raw={planId:"free",cycle:0,used:0,cancelAtEnd:false,status:"active",revision:0,inputs:[],unifiedCredits:c};
 const view=validateSubscriptionSnapshot(raw);assert.equal(view.used,1);assert.equal(view.remaining,9);assert.equal(view.chargedPaise,0);
});
