import {calculateRevenue,simulateRevenue} from "./revenue-fixture.mjs";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const key=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,64}$/.test(v);
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const assert=(v,code)=>{if(!v)throw Error(code);};
export function revenueHistorySnapshot(raw,ownerId){
 assert(raw&&raw.ownerId===ownerId&&Number.isInteger(raw.revision)&&raw.revision>=0&&raw.revision<=20&&Array.isArray(raw.months)&&raw.months.length>0&&raw.months.length<=24&&Array.isArray(raw.scenarios)&&raw.scenarios.length===raw.revision,"INVALID_SNAPSHOT");
 const months=raw.months.map(m=>{
  assert(exact(m,["period","month1Retained","input"])&&typeof m.period==="string"&&/^20\d\d-(0[1-9]|1[0-2])$/.test(m.period),"INVALID_SNAPSHOT");
  const report=calculateRevenue(m.input);
  assert(m.month1Retained===null||(Number.isInteger(m.month1Retained)&&m.month1Retained>=0&&m.month1Retained<=report.newPaid),"INVALID_SNAPSHOT");
  return {period:m.period,report,cohort:{acquired:report.newPaid,month1Retained:m.month1Retained,month1Rate:m.month1Retained===null||!report.newPaid?null:m.month1Retained/report.newPaid}};
 });
 const ordinal=p=>Number(p.slice(0,4))*12+Number(p.slice(5));
 for(let i=0;i<months.length;i++){
  const m=months[i],next=months[i+1];
  assert(next?(ordinal(next.period)===ordinal(m.period)+1&&next.report.openingPaid===m.report.paid&&m.cohort.month1Retained!==null&&m.cohort.month1Retained<=next.report.paid):m.cohort.month1Retained===null,"INVALID_SNAPSHOT");
 }
 const scenarios=raw.scenarios.map(s=>{
  assert(key(s.id)&&typeof s.name==="string"&&s.name.trim().length>0&&s.name.length<=80,"INVALID_SNAPSHOT");
  const projection=simulateRevenue(s.counts);assert(projection.totalPaise===s.totalPaise,"INVALID_SNAPSHOT");
  return {id:s.id,name:s.name,counts:s.counts,projection};
 });
 assert(new Set(scenarios.map(s=>s.id)).size===scenarios.length,"INVALID_SNAPSHOT");
 return {mock:true,revision:raw.revision,months,scenarios};
}
const json=(status,value)=>Response.json(value,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
async function body(req){
 if(!req.body)return null;const reader=req.body.getReader();let size=0,s="";const decoder=new TextDecoder("utf-8",{fatal:true});
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048){await reader.cancel();return null;}s+=decoder.decode(value,{stream:true});}return JSON.parse(s+decoder.decode());}catch{return null;}finally{reader.releaseLock();}
}
export function createRevenueMockApi({call,authorize,enabled=()=>false}){
 return async req=>{
  if(!enabled())return json(404,{error:"NOT_FOUND"});
  let actor;try{actor=await authorize();}catch{return json(503,{error:"AUTH_UNAVAILABLE"});}
  if(!actor||typeof actor.id!=="string"||!uuid.test(actor.id))return json(401,{error:"AUTH_REQUIRED"});
  const id=actor.id.toLowerCase();
  try{
   if(await call("record_mock_attempt",[id])!==true)return json(429,{error:"REQUEST_RATE_LIMIT"});
   if(actor.role!=="owner"||actor.blocked!==false)return json(403,{error:"OWNER_REQUIRED"});
   let raw;
   if(req.method==="GET")raw=await call("read_mock_revenue",[id]);
   else if(req.method==="POST"){
    if(req.headers.get("origin")!==new URL(req.url).origin||req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")return json(403,{error:"REQUEST_ORIGIN_OR_TYPE"});
    const v=await body(req);
    if(!exact(v,["id","name","counts","revision"])||!key(v.id)||typeof v.name!=="string"||v.name.length>80||!v.name.trim()||!Number.isInteger(v.revision)||v.revision<0||v.revision>20)return json(400,{error:"INVALID_SCENARIO"});
    simulateRevenue(v.counts);
    raw=await call("save_mock_revenue_scenario",[id,v.id,v.name.trim(),v.counts.creator,v.counts.business,v.counts.agency,v.revision]);
   }else return json(405,{error:"METHOD_NOT_ALLOWED"});
   return json(200,{mock:true,revenue:revenueHistorySnapshot(raw,id)});
  }catch(e){
   if(e?.message==="OWNER_REQUIRED")return json(403,{error:e.message});
   if(["IDEMPOTENCY_CONFLICT","SCENARIO_CONFLICT"].includes(e?.message))return json(409,{error:e.message});
   if(["INVALID_SCENARIO","SCENARIO_LIMIT"].includes(e?.message))return json(400,{error:e.message});
   return json(503,{error:"REVENUE_UNAVAILABLE"});
  }
 };
}
