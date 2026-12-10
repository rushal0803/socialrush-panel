// Deterministic, local-only provider sandbox. No SDK, credentials, fetch or network.
import {setTimeout as sleep} from "node:timers/promises";
const modes=new Set(["success","unavailable","timeout","invalid-output","invalid-cost"]);
const tools=new Set(["caption","bio","reel-script","content-calendar","growth-plan"]);
const languages=new Set(["en","hi","hinglish"]);
export function createSyntheticProvider({mode="success",deadlineMs=250}={}){
 if(!modes.has(mode)||!Number.isInteger(deadlineMs)||deadlineMs<10||deadlineMs>1000)throw Error("INVALID_SANDBOX_CONFIG");
 return async input=>{
  if(!input||!tools.has(input.tool)||!languages.has(input.language)||typeof input.topic!=="string"||!input.topic.trim()||input.topic.length>500)throw Error("INVALID_SANDBOX_INPUT");
  // Fault mode is chosen only by trusted test code, never the request payload.
  if(mode==="unavailable")throw Error("SYNTHETIC_PROVIDER_UNAVAILABLE");
  if(mode==="timeout"){
   const controller=new AbortController();
   const timer=setTimeout(()=>controller.abort(),deadlineMs);
   try{await sleep(deadlineMs+1000,undefined,{signal:controller.signal});throw Error("SYNTHETIC_TIMEOUT");}
   catch{throw Error("SYNTHETIC_TIMEOUT");}
   finally{clearTimeout(timer);}
  }
  if(mode==="invalid-output")return {mock:true,providerCostPaise:0,content:"Malformed fixture output"};
  if(mode==="invalid-cost")return {mock:true,providerCostPaise:1,content:"[MOCK ONLY] Invalid cost fixture"};
  const content="[MOCK ONLY] "+input.tool+" · "+input.language+" · Synthetic draft for "+input.topic.trim();
  return {mock:true,providerCostPaise:0,content};
 };
}
