// Trusted fixture handler; no Next.js API route or hosted transport is installed.
import {buildGrowthPlan} from "./growth-copilot-fixture.mjs";
const idPattern=/^[A-Za-z0-9_-]{1,64}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json=(status,value)=>Response.json(value,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
async function body(req){
 if(!req.body)return null;
 const reader=req.body.getReader();const decoder=new TextDecoder("utf-8",{fatal:true});let size=0,text="";
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();return null;}text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode());}catch{return null;}finally{reader.releaseLock();}
}
export function createGrowthMockApi({call,authorize,enabled=()=>false}){
 return async req=>{
  if(!enabled())return json(404,{error:"NOT_FOUND"});
  let actor;try{actor=await authorize();}catch{return json(503,{error:"AUTH_UNAVAILABLE"});}
  if(!actor||typeof actor.id!=="string"||!uuid.test(actor.id))return json(401,{error:"AUTH_REQUIRED"});
  const user=actor.id.toLowerCase();
  try{
   if(await call("record_mock_attempt",[user])!==true)return json(429,{error:"REQUEST_RATE_LIMIT"});
   if(actor.blocked!==false)return json(403,{error:"ACCOUNT_UNAVAILABLE"});
   if(req.method==="GET")return json(200,{mock:true,workspace:await call("read_growth_workspace",[user])});
   if(req.method!=="POST")return json(405,{error:"METHOD_NOT_ALLOWED"});
   if(req.headers.get("origin")!==new URL(req.url).origin||req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")return json(403,{error:"REQUEST_ORIGIN_OR_TYPE"});
   const v=await body(req);
   if(v?.action==="generate"&&exact(v,["action","requestId","profile"])&&typeof v.requestId==="string"&&idPattern.test(v.requestId)&&exact(v.profile,["platform","niche","goal","checks"])){
    let plan;try{plan=buildGrowthPlan(v.profile);}catch{return json(400,{error:"INVALID_PROFILE"});}
    const profile={platform:plan.platform,niche:plan.niche,goal:plan.goal,checks:plan.audit.filter(a=>a.done).map(a=>a.id)};
    const workspace=await call("save_growth_plan",[user,v.requestId,JSON.stringify(profile),JSON.stringify(plan)]);
    return json(200,{mock:true,workspace});
   }
   if(v?.action==="task"&&exact(v,["action","planId","day","done","revision"])&&typeof v.planId==="string"&&idPattern.test(v.planId)&&Number.isInteger(v.day)&&v.day>=1&&v.day<=30&&typeof v.done==="boolean"&&Number.isInteger(v.revision)&&v.revision>=0&&v.revision<2147483647){
    return json(200,{mock:true,workspace:await call("set_growth_task",[user,v.planId,v.day,v.done,v.revision])});
   }
   return json(400,{error:"INVALID_INPUT"});
  }catch(e){
   if(["GROWTH_PLAN_CONFLICT","GROWTH_PLAN_STALE","GROWTH_TASK_CONFLICT","UNIFIED_HISTORY_CONFLICT"].includes(e?.message))return json(409,{error:e.message});
   if(["FEATURE_NOT_ENTITLED","ACCESS_DENIED"].includes(e?.message))return json(403,{error:e.message});
   if(e?.message==="INSUFFICIENT_AI_CREDITS")return json(402,{error:e.message});
   if(["GROWTH_PLAN_LIMIT","UNIFIED_OPERATION_LIMIT"].includes(e?.message))return json(429,{error:e.message});
   return json(503,{error:"GROWTH_UNAVAILABLE"});
  }
 };
}
