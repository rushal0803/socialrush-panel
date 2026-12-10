import {agencyView,agencyReport} from "./agency-fixture.mjs";
import {validateUnifiedCredits} from "./unified-credit-view.mjs";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const key=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,64}$/.test(v);
const json=(status,value)=>Response.json(value,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
export function agencySnapshot(raw,actor){
 if(!raw||raw.agencyId!==actor.agencyId||raw.planId!=="agency"||!Number.isInteger(raw.creditsUsed)||raw.creditsUsed<0||raw.creditsUsed>600||!Number.isInteger(raw.revision)||raw.revision<0||raw.revision>200||!Array.isArray(raw.clients)||raw.clients.length>25||!Array.isArray(raw.members)||!Array.isArray(raw.events)||raw.events.length!==raw.revision||!Array.isArray(raw.reports)||raw.reports.length*5!==raw.creditsUsed)throw Error("INVALID_SNAPSHOT");
 const view=agencyView(raw,{agencyId:actor.agencyId,memberId:actor.id,blocked:false});
 const credits=raw.unifiedCredits===undefined?null:validateUnifiedCredits(raw.unifiedCredits,"agency",undefined);
 return {...view,...(credits?{remaining:credits.remaining,unifiedCredits:credits}:{}),revision:raw.revision,reports:raw.reports.map(r=>({eventId:r.eventId,clientId:r.clientId,credits:r.credits,report:agencyReport({metrics:r.metrics})}))};
}
async function body(req){
 if(!req.body)return null;const reader=req.body.getReader();let bytes=0,s="";const decoder=new TextDecoder("utf-8",{fatal:true});
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>4096){await reader.cancel();return null;}s+=decoder.decode(value,{stream:true});}return JSON.parse(s+decoder.decode());}catch{return null;}finally{reader.releaseLock();}
}
const bad=new Set(["INVALID_EVENT","INVALID_ROLE","INVALID_CLIENT","CLIENT_LIMIT_OR_DUPLICATE","CLIENT_NOT_FOUND","CLIENT_ARCHIVED","INSUFFICIENT_CREDITS","EVENT_LIMIT","OWNER_PROTECTED","CLIENT_STATE_CONFLICT"]);
export function createAgencyMockApi({call,authorize,enabled=()=>false}){
 return async req=>{
  if(!enabled())return json(404,{error:"NOT_FOUND"});
  let actor;try{actor=await authorize();}catch{return json(503,{error:"AUTH_UNAVAILABLE"});}
  if(!actor||typeof actor.id!=="string"||!uuid.test(actor.id)||!key(actor.agencyId))return json(401,{error:"AUTH_REQUIRED"});
  const a={id:actor.id.toLowerCase(),agencyId:actor.agencyId};
  try{
   if(await call("record_mock_attempt",[a.id])!==true)return json(429,{error:"REQUEST_RATE_LIMIT"});
   if(actor.blocked!==false)return json(403,{error:"ACCESS_DENIED"});
   let raw;
   if(req.method==="GET")raw=await call("read_mock_agency",[a.agencyId,a.id]);
   else if(req.method==="POST"){
    if(req.headers.get("origin")!==new URL(req.url).origin||req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")return json(403,{error:"REQUEST_ORIGIN_OR_TYPE"});
    const v=await body(req);
    if(!v||typeof v!=="object"||Object.keys(v).length!==2||!Object.hasOwn(v,"event")||!Number.isInteger(v.revision)||v.revision<0||v.revision>200||!v.event||typeof v.event!=="object"||Array.isArray(v.event))return json(400,{error:"INVALID_EVENT"});
    raw=await call("apply_mock_agency",[a.agencyId,a.id,JSON.stringify(v.event),v.revision]);
   }else return json(405,{error:"METHOD_NOT_ALLOWED"});
   return json(200,{mock:true,agency:agencySnapshot(raw,a)});
  }catch(e){
   if(["ACCESS_DENIED","ROLE_FORBIDDEN","AGENCY_ENTITLEMENT_REQUIRED"].includes(e?.message))return json(403,{error:e.message});
   if(["IDEMPOTENCY_CONFLICT","AGENCY_CONFLICT","UNIFIED_HISTORY_CONFLICT"].includes(e?.message))return json(409,{error:e.message});
   if(e?.message==="INSUFFICIENT_AI_CREDITS")return json(402,{error:e.message});
   if(e?.message==="UNIFIED_OPERATION_LIMIT")return json(429,{error:e.message});
   if(bad.has(e?.message))return json(400,{error:e.message});
   return json(503,{error:"AGENCY_UNAVAILABLE"});
  }
 };
}
