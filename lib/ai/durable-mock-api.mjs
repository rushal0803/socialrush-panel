// Server-side durable adapter contract. Transport must be trusted and execute
// one committed PostgreSQL transaction per call. No hosted transport is installed.
import { createHash } from "node:crypto";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const key=/^[A-Za-z0-9_-]{1,64}$/;
const tools=["caption","bio","reel-script","content-calendar","growth-plan"];
const languages=["en","hi","hinglish"];
const allowedErrors=new Set(["AI_RATE_LIMIT","AI_GLOBAL_BUDGET","AI_BUDGET_DISABLED","INSUFFICIENT_AI_CREDITS","GENERATION_CONFLICT","FEATURE_NOT_ENTITLED","UNIFIED_OPERATION_LIMIT","UNIFIED_HISTORY_CONFLICT","ACCESS_DENIED"]);
export function createDurableAdapter(call) {
  return Object.freeze({
    attempt:user=>call("record_mock_attempt",[user]),
    reserve:(user,input)=>call("reserve_mock_generation",[user,input.requestId,
      createHash("sha256").update(JSON.stringify([input.tool,input.language,input.topic])).digest("hex"),input.tool]),
    complete:(user,id,content)=>call("finalize_mock_result",[user,id,content]),
    refund:(user,id)=>call("finish_mock_generation",[user,id,"refund"]),
    read:(user,id)=>call("read_mock_generation",[user,id]),
    history:(user,limit=20)=>call("list_mock_history",[user,limit]),
    snapshot:(user)=>call("studio_snapshot",[user]),
    recover:()=>call("recover_one_mock_generation",[]),
  });
}
const response=(status,body)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
async function inputOf(req){
  if(!req.body)return null;
  const reader=req.body.getReader();const decoder=new TextDecoder("utf-8",{fatal:true});let size=0,text="";
  try{
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();return null;}text+=decoder.decode(value,{stream:true});}
    const v=JSON.parse(text+decoder.decode());
    if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!["requestId","tool","language","topic"].includes(k))||
      typeof v.requestId!=="string"||!key.test(v.requestId)||!tools.includes(v.tool)||!languages.includes(v.language)||
      typeof v.topic!=="string"||!v.topic.trim()||v.topic.length>500)return null;
    return {requestId:v.requestId,tool:v.tool,language:v.language,topic:v.topic.trim()};
  }catch{return null;}finally{reader.releaseLock();}
}
function validOutput(v){return v?.mock===true&&v.providerCostPaise===0&&typeof v.content==="string"&&v.content.startsWith("[MOCK ONLY]")&&v.content.length<=4000;}
function render(row){
  if(!row)return response(503,{error:"RESULT_UNAVAILABLE"});
  if(row.state==="reserved")return response(409,{error:"IN_PROGRESS"});
  if(row.state==="refunded")return response(503,{error:"MOCK_GENERATION_FAILED",refundedCredits:row.units});
  if(row.state==="completed"&&typeof row.content==="string"&&row.content.startsWith("[MOCK ONLY]"))
    return response(200,{mock:true,requestId:row.requestId,content:row.content,chargedCredits:row.units});
  return response(503,{error:"RESULT_UNAVAILABLE"});
}
export function createDurableMockApi({adapter,authorize,enabled=()=>false,
  provider=async input=>({mock:true,providerCostPaise:0,content:"[MOCK ONLY] "+input.tool+" fixture"})}){
  return async function handle(req){
    if(!enabled())return response(404,{error:"NOT_FOUND"});
    let actor;
    try{actor=await authorize();}catch{return response(503,{error:"AUTH_UNAVAILABLE"});}
    if(!actor||typeof actor.id!=="string"||!uuid.test(actor.id))return response(401,{error:"AUTH_REQUIRED"});
    const user=actor.id.toLowerCase();
    try{
      // Separate committed transaction: invalid bodies, replays, and failed admissions
      // cannot roll back their attempt count. Anonymous requests require an edge limit.
      if(await adapter.attempt(user)!==true)return response(429,{error:"REQUEST_RATE_LIMIT"});
      if(actor.blocked!==false)return response(403,{error:"ACCOUNT_UNAVAILABLE"});
      if(req.method==="GET")return response(200,{mock:true,...await adapter.snapshot(user)});
      if(req.method!=="POST")return response(405,{error:"METHOD_NOT_ALLOWED"});
      if(req.headers.get("origin")!==new URL(req.url).origin||req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")
        return response(403,{error:"REQUEST_ORIGIN_OR_TYPE"});
      const input=await inputOf(req);if(!input)return response(400,{error:"INVALID_INPUT"});
      let claim;
      try{claim=await adapter.reserve(user,input);}catch(e){
        const code=e?.message;
        if(!allowedErrors.has(code))throw e;
        return response(code==="INSUFFICIENT_AI_CREDITS"?402:["GENERATION_CONFLICT","UNIFIED_HISTORY_CONFLICT"].includes(code)?409:["FEATURE_NOT_ENTITLED","ACCESS_DENIED"].includes(code)?403:code==="AI_BUDGET_DISABLED"?503:429,{error:code});
      }
      if(!claim||typeof claim.claimed!=="boolean")throw Error("INVALID_CLAIM");
      if(!claim.claimed)return render(await adapter.read(user,input.requestId));
      let output;
      try{output=await provider(input);if(!validOutput(output))throw Error("INVALID_OUTPUT");}
      catch{await adapter.refund(user,input.requestId);return render(await adapter.read(user,input.requestId));}
      // Do not refund on an ambiguous completion transport failure: the write
      // may already be committed. Retry reads or let expiry recovery settle it.
      await adapter.complete(user,input.requestId,output.content);
      return render(await adapter.read(user,input.requestId));
    }catch{return response(503,{error:"AI_TEMPORARILY_UNAVAILABLE"});}
  };
}
// Bounded worker entrypoint, no cron or hosted invocation installed.
export async function recoverMockBatch(adapter,limit=20){
  if(!Number.isInteger(limit)||limit<1||limit>100)throw Error("INVALID_RECOVERY_LIMIT");
  let settled=0;
  for(let i=0;i<limit;i++){const state=await adapter.recover();if(state==="none")break;if(state==="refunded"||state==="completed")settled++;}
  return settled;
}
