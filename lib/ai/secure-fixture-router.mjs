// All actual fixture routes share one authorization boundary.
import {secureFixtureEnabled,verifiedFixtureActor,FIXTURE_ORIGIN} from "./secure-fixture-auth.mjs";
import {createDurableAdapter,createDurableMockApi} from "./durable-mock-api.mjs";
import {createGrowthMockApi} from "./growth-mock-api.mjs";
import {createSubscriptionMockApi} from "./subscription-mock-api.mjs";
import {createAgencyMockApi} from "./agency-mock-api.mjs";
import {createSyntheticProvider} from "./synthetic-provider.mjs";
import {unifiedCall} from "./unified-fixture-call.mjs";
import {createRevenueMockApi} from "./revenue-mock-api.mjs";
const reply=(status,error)=>Response.json({error},{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow"}});
const routes=Object.freeze({"generate":"customer","creator-studio-fixture":"customer","growth-copilot-fixture":"customer","subscription-fixture":"customer","agency-fixture":"customer","revenue-fixture":"owner"});
export function createSecureFixtureRouter({call,env=()=>process.env}){
 return async function handle(req,route){
  const e=env();
  if(!secureFixtureEnabled(e)||!Object.hasOwn(routes,route))return reply(404,"NOT_FOUND");
  // Next can construct its Request URL with its bound/canonical loopback hostname
  // rather than the incoming HTTP Host. Both authorities must be exact local
  // fixture authorities; validate Origin against the actual Host, never forwarded headers.
  const url=new URL(req.url);
  const loopbacks=[FIXTURE_ORIGIN,"http://127.0.0.1:3001"];
  if(!loopbacks.includes(url.origin))return reply(404,"NOT_FOUND");
  const host=req.headers.get("host");
  const origin=host===null?url.origin:"http://"+host;
  if(!loopbacks.includes(origin))return reply(404,"NOT_FOUND");
  if(!["GET","POST"].includes(req.method))return reply(405,"METHOD_NOT_ALLOWED");
  if(req.method==="POST"&&(req.headers.get("origin")!==origin||req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json"))return reply(403,"REQUEST_ORIGIN_OR_TYPE");
  // Keep downstream same-origin checks strict against the verified local authority.
  if(url.origin!==origin){
   const normalized=new URL(url.pathname+url.search,origin);
   req=new Request(normalized,{method:req.method,headers:req.headers,body:req.body,duplex:"half"});
  }
  let actor;
  try{actor=await verifiedFixtureActor(req,call,e.SOCIALRUSH_SECURE_FIXTURE_KEY);}catch{return reply(503,"AUTH_UNAVAILABLE");}
  if(!actor)return reply(401,"AUTH_REQUIRED");
  if(actor.denied||actor.role!==routes[route]||(route==="agency-fixture"&&!actor.agencyId))return reply(403,"ACCESS_DENIED");
  const backend=e.SOCIALRUSH_UNIFIED_FIXTURE==="1"&&route!=="revenue-fixture"?unifiedCall(call):call;
  const common={call:backend,authorize:async()=>actor,enabled:()=>true};
  if(route==="generate"||route==="creator-studio-fixture"){
   const provider=e.SOCIALRUSH_UNIFIED_FIXTURE==="1"&&e.SOCIALRUSH_PROVIDER_SANDBOX==="1"?createSyntheticProvider():undefined;
   return createDurableMockApi({...common,adapter:createDurableAdapter(backend),provider})(req);
  }
  if(route==="growth-copilot-fixture")return createGrowthMockApi(common)(req);
  if(route==="subscription-fixture")return createSubscriptionMockApi(common)(req);
  if(route==="agency-fixture")return createAgencyMockApi(common)(req);
  return createRevenueMockApi(common)(req);
 };
}
