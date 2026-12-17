// Mock-only API core. No external SDK, database writes, payment or network calls.
const COST = Object.freeze({ caption:1, bio:1, "reel-script":2, "content-calendar":5, "growth-plan":10 });
const LANG = ["en","hi","hinglish"];
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function mockApiEnabled(env=process.env) {
  // Hosted QA only; local tests exercise the injected handler without auth network calls.
  return env.VERCEL_ENV === "preview" && env.SOCIALRUSH_AI_API_ENABLED === "true" &&
    env.SOCIALRUSH_AI_MODE === "mock" &&
    env.NEXT_PUBLIC_SUPABASE_URL === "https://imcysruvfjsexdppxcwc.supabase.co";
}
const reply=(status,body,headers={})=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...headers}});
function validate(v) {
  if (!v || typeof v!=="object" || Array.isArray(v) ||
      Object.keys(v).some(k=>!["requestId","tool","language","topic"].includes(k)) ||
      typeof v.requestId!=="string" || !ID.test(v.requestId) ||
      typeof v.tool!=="string" || !Object.hasOwn(COST,v.tool) ||
      !LANG.includes(v.language) || typeof v.topic!=="string" ||
      !v.topic.trim() || v.topic.length>500) return null;
  return {requestId:v.requestId,tool:v.tool,language:v.language,topic:v.topic.trim()};
}
async function readInput(req) {
  if (!req.body) return null;
  const reader=req.body.getReader(); let length=0; const decoder=new TextDecoder("utf-8",{fatal:true}); let data="";
  try {
    while(true) {
      const {done,value}=await reader.read(); if(done)break;
      length+=value.byteLength;
      if(length>4096){await reader.cancel();return null;}
      data+=decoder.decode(value,{stream:true});
    }
    data+=decoder.decode();
    return validate(JSON.parse(data));
  } catch {return null;} finally {reader.releaseLock();}
}
export function createMockApi({authorize, enabled=mockApiEnabled, now=Date.now,
  provider=async input=>({mock:true,content:"[MOCK ONLY] "+input.tool+" fixture",providerCostPaise:0})}) {
  // Deliberately process-local, bounded QA fixtures; not durable or distributed.
  const accounts=new Map(), events=new Map();
  let attempts=0;
  return async function handle(req) {
    if(!enabled()) return reply(404,{error:"NOT_FOUND"});
    if(req.method!=="POST")return reply(405,{error:"METHOD_NOT_ALLOWED"},{Allow:"POST"});
    if(req.headers.get("origin")!==new URL(req.url).origin ||
       req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")
      return reply(403,{error:"REQUEST_ORIGIN_OR_TYPE"});
    let actor;
    try {actor=await authorize();} catch {return reply(503,{error:"AUTH_UNAVAILABLE"});}
    if(!actor || typeof actor.id!=="string" || !UUID.test(actor.id))return reply(401,{error:"AUTH_REQUIRED"});
    if(actor.blocked!==false)return reply(403,{error:"ACCOUNT_UNAVAILABLE"});
    const input=await readInput(req);
    if(!input)return reply(400,{error:"INVALID_INPUT"});
    const user=actor.id.toLowerCase(), time=now();
    let a=accounts.get(user);
    if(!a){
      if(accounts.size>=1000)return reply(429,{error:"FIXTURE_CAPACITY"});
      a={balance:10,window:time,count:0};accounts.set(user,a);
    }
    if(time-a.window>=60000){a.window=time;a.count=0;}
    if(a.count>=10)return reply(429,{error:"RATE_LIMIT"},{"Retry-After":String(Math.max(1,Math.ceil((60000-(time-a.window))/1000)))});
    a.count++;
    const id=user+":"+input.requestId, fingerprint=JSON.stringify([input.tool,input.language,input.topic]);
    const prior=events.get(id);
    if(prior){
      if(prior.fingerprint!==fingerprint)return reply(409,{error:"IDEMPOTENCY_CONFLICT"});
      if(prior.state==="reserved")return reply(409,{error:"IN_PROGRESS"});
      return reply(prior.status,prior.body);
    }
    const cost=COST[input.tool];
    if(a.balance<cost)return reply(402,{error:"INSUFFICIENT_CREDITS"});
    if(attempts>=1000)return reply(429,{error:"GLOBAL_FIXTURE_LIMIT"});
    // Synchronous reservation before awaiting provider; concurrent replays cannot double spend.
    a.balance-=cost;attempts++;
    const event={fingerprint,state:"reserved",status:0,body:null};events.set(id,event);
    try{
      const output=await provider(input);
      if(!output || output.mock!==true || output.providerCostPaise!==0 ||
         typeof output.content!=="string" || !output.content.startsWith("[MOCK ONLY]") ||
         output.content.length>4000)throw Error("INVALID_MOCK_OUTPUT");
      event.state="completed";event.status=200;
      event.body={mock:true,content:output.content,chargedCredits:cost,remainingCredits:a.balance};
    }catch{
      a.balance+=cost;event.state="refunded";event.status=503;
      event.body={error:"MOCK_GENERATION_FAILED",refundedCredits:cost};
    }
    return reply(event.status,event.body);
  };
}
