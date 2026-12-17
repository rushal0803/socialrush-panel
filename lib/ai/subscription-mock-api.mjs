import {initialSubscription,applySubscriptionEvent,subscriptionView} from "./subscription-fixture.mjs";
import {validateUnifiedCredits} from "./unified-credit-view.mjs";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json=(status,value)=>Response.json(value,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
export function validateSubscriptionSnapshot(raw){
 if(raw===null)return {...subscriptionView(initialSubscription()),revision:0};
 if(!raw||!Array.isArray(raw.inputs)||raw.inputs.length>200||raw.revision!==raw.inputs.length)throw Error("INVALID_SNAPSHOT");
 const state=raw.inputs.reduce((s,event)=>applySubscriptionEvent(s,event),initialSubscription());
 if(state.events.length!==raw.revision||["planId","cycle","used","cancelAtEnd","status"].some(k=>state[k]!==raw[k]))throw Error("INVALID_SNAPSHOT");
 const view={...subscriptionView(state),revision:raw.revision};
 if(raw.unifiedCredits!==undefined){
  const credits=validateUnifiedCredits(raw.unifiedCredits,state.planId,state.cycle);
  if(state.used!==0)throw Error("INVALID_UNIFIED_CREDITS");
  return {...view,used:credits.used,remaining:credits.remaining,unifiedCredits:credits};
 }
 return view;
}
const errors=new Set(["INVALID_EVENT","INVALID_PLAN","INVALID_OUTCOME","INVALID_TOOL","UPGRADE_ONLY","CANCEL_NOT_AVAILABLE","RESUME_NOT_AVAILABLE","INVALID_FREE_RENEWAL","FEATURE_NOT_ENTITLED","INSUFFICIENT_CREDITS","FIXTURE_EVENT_LIMIT","FIXTURE_CYCLE_LIMIT","USE_UNIFIED_TOOL"]);
async function readBody(req){
 if(!req.body)return null;const r=req.body.getReader();let bytes=0,text="";const decoder=new TextDecoder("utf-8",{fatal:true});
 try{while(true){const {done,value}=await r.read();if(done)break;bytes+=value.byteLength;if(bytes>2048){await r.cancel();return null;}text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode());}catch{return null;}finally{r.releaseLock();}
}
export function createSubscriptionMockApi({call,authorize,enabled=()=>false}){
 return async req=>{
  if(!enabled())return json(404,{error:"NOT_FOUND"});
  let actor;try{actor=await authorize();}catch{return json(503,{error:"AUTH_UNAVAILABLE"});}
  if(!actor||typeof actor.id!=="string"||!uuid.test(actor.id))return json(401,{error:"AUTH_REQUIRED"});
  const user=actor.id.toLowerCase();
  try{
   if(await call("record_mock_attempt",[user])!==true)return json(429,{error:"REQUEST_RATE_LIMIT"});
   if(actor.blocked!==false)return json(403,{error:"ACCOUNT_UNAVAILABLE"});
   if(req.method==="GET")return json(200,{mock:true,subscription:validateSubscriptionSnapshot(await call("read_mock_subscription",[user]))});
   if(req.method!=="POST")return json(405,{error:"METHOD_NOT_ALLOWED"});
   if(req.headers.get("origin")!==new URL(req.url).origin||req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")return json(403,{error:"REQUEST_ORIGIN_OR_TYPE"});
   const v=await readBody(req);
   if(!v||typeof v!=="object"||Object.keys(v).length!==2||!Object.hasOwn(v,"event")||!Number.isInteger(v.revision)||v.revision<0||v.revision>200||!v.event||typeof v.event!=="object"||Array.isArray(v.event))return json(400,{error:"INVALID_EVENT"});
   // SQL enforces event shape, current entitlement, revision and replay atomically.
   const result=await call("apply_mock_subscription",[user,JSON.stringify(v.event),v.revision]);
   return json(200,{mock:true,subscription:validateSubscriptionSnapshot(result)});
  }catch(e){
   if(["IDEMPOTENCY_CONFLICT","SUBSCRIPTION_CONFLICT","UNIFIED_HISTORY_CONFLICT"].includes(e?.message))return json(409,{error:e.message});
   if(e?.message==="ACCESS_DENIED")return json(403,{error:e.message});
   if(errors.has(e?.message))return json(400,{error:e.message});
   return json(503,{error:"SUBSCRIPTION_UNAVAILABLE"});
  }
 };
}
