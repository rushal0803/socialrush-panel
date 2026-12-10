// Phase 4A: deterministic subscription fixture only. No SDK, network, database or money.
export const SUBSCRIPTION_PLANS=Object.freeze([
 Object.freeze({id:"free",name:"Free",pricePaise:0,credits:10,features:Object.freeze(["basic-tools"])}),
 Object.freeze({id:"creator",name:"Creator",pricePaise:99900,credits:150,features:Object.freeze(["basic-tools","creator-studio"])}),
 Object.freeze({id:"business",name:"Business",pricePaise:199900,credits:300,features:Object.freeze(["basic-tools","creator-studio","growth-copilot"])}),
 Object.freeze({id:"agency",name:"Agency",pricePaise:499900,credits:600,features:Object.freeze(["basic-tools","creator-studio","growth-copilot","agency-preview"])})
]);
const planFor=id=>SUBSCRIPTION_PLANS.find(p=>p.id===id);
const key=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,64}$/.test(v);
const assert=(ok,code)=>{if(!ok)throw Error(code);};
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const costs=Object.freeze({caption:1,bio:1,"reel-script":2,"content-calendar":5,"growth-plan":10});
const requirements=Object.freeze({caption:"basic-tools",bio:"basic-tools","reel-script":"creator-studio","content-calendar":"creator-studio","growth-plan":"growth-copilot"});
export function subscriptionFixtureEnabled(env=process.env){
 return !env.VERCEL_ENV&&env.SOCIALRUSH_SUBSCRIPTION_FIXTURE==="1"&&env.NEXT_PUBLIC_SUPABASE_URL==="http://localhost:3001";
}
export function initialSubscription(){
 return {planId:"free",cycle:0,used:0,cancelAtEnd:false,status:"active",events:[],mock:true,chargedPaise:0};
}
export function subscriptionView(state){
 const plan=planFor(state.planId);
 const start=new Date(Date.UTC(2027,state.cycle,1)).toISOString().slice(0,10);
 const end=new Date(Date.UTC(2027,state.cycle+1,1)).toISOString().slice(0,10);
 return {mock:true,planId:plan.id,planName:plan.name,pricePaise:plan.pricePaise,allocation:plan.credits,used:state.used,remaining:plan.credits-state.used,features:[...plan.features],cycle:state.cycle,periodStart:start,periodEnd:end,cancelAtEnd:state.cancelAtEnd,status:state.status,chargedPaise:0,history:state.events.map(({eventId,action,outcome,planId,cycle,quotedPaise})=>({eventId,action,outcome,planId,cycle,quotedPaise,chargedPaise:0}))};
}
export function applySubscriptionEvent(state,input){
 assert(input&&key(input.eventId),"INVALID_EVENT");
 const action=input.action;
 const fields=action==="checkout"?["eventId","action","planId","outcome"]:action==="renew"?["eventId","action","outcome"]:action==="consume"?["eventId","action","tool"]:["eventId","action"];
 assert(exact(input,fields)&&["checkout","renew","cancel","resume","consume"].includes(action),"INVALID_EVENT");
 if(action==="checkout")assert(!!planFor(input.planId)&&input.planId!=="free","INVALID_PLAN");
 if(action==="checkout"||action==="renew")assert(["success","failed"].includes(input.outcome),"INVALID_OUTCOME");
 if(action==="consume")assert(typeof input.tool==="string"&&Object.hasOwn(costs,input.tool),"INVALID_TOOL");
 const fingerprint=JSON.stringify(fields.map(k=>input[k]));
 const previous=state.events.find(e=>e.eventId===input.eventId);
 if(previous){assert(previous.fingerprint===fingerprint,"IDEMPOTENCY_CONFLICT");return state;}
 assert(state.events.length<200,"FIXTURE_EVENT_LIMIT");
 const current=planFor(state.planId);
 let next={...state},outcome="success",quotedPaise=0;
 if(action==="checkout"){
  const target=planFor(input.planId);
  assert(target.pricePaise>current.pricePaise,"UPGRADE_ONLY");
  quotedPaise=target.pricePaise;outcome=input.outcome;
  // Full illustrative monthly quote; no proration or actual checkout.
  if(outcome==="success")next={...next,planId:target.id,cancelAtEnd:false,status:"active"};
 }else if(action==="cancel"){
  assert(current.id!=="free"&&!state.cancelAtEnd,"CANCEL_NOT_AVAILABLE");
  next.cancelAtEnd=true;
 }else if(action==="resume"){
  assert(current.id!=="free"&&state.cancelAtEnd,"RESUME_NOT_AVAILABLE");
  next.cancelAtEnd=false;
 }else if(action==="renew"){
  assert(state.cycle<120,"FIXTURE_CYCLE_LIMIT");
  next.cycle++;next.used=0;next.cancelAtEnd=false;
  if(current.id==="free"){assert(input.outcome==="success","INVALID_FREE_RENEWAL");next.status="active";}
  else if(state.cancelAtEnd){next.planId="free";next.status="canceled";outcome="canceled";}
  else {quotedPaise=current.pricePaise;outcome=input.outcome;if(outcome==="failed"){next.planId="free";next.status="payment_failed";}else next.status="active";}
 }else{
  assert(current.features.includes(requirements[input.tool]),"FEATURE_NOT_ENTITLED");
  assert(state.used+costs[input.tool]<=current.credits,"INSUFFICIENT_CREDITS");
  next.used+=costs[input.tool];
 }
 const event={eventId:input.eventId,action,fingerprint,outcome,planId:next.planId,cycle:next.cycle,quotedPaise};
 return {...next,events:[...state.events,event],mock:true,chargedPaise:0};
}
// Trusted synthetic identity boundary for isolated tests only, not a hosted API.
export function createSubscriptionFixture(env=process.env){
 assert(subscriptionFixtureEnabled(env),"FIXTURE_DISABLED");
 const accounts=new Map();
 function requireActor(actor){assert(actor&&key(actor.id)&&actor.blocked===false,"AUTH_REQUIRED");return actor.id;}
 function stateFor(id){return accounts.get(id)||initialSubscription();}
 return Object.freeze({
  read(actor){return subscriptionView(stateFor(requireActor(actor)));},
  apply(actor,input){const id=requireActor(actor);assert(accounts.has(id)||accounts.size<100,"FIXTURE_ACCOUNT_LIMIT");const next=applySubscriptionEvent(stateFor(id),input);accounts.set(id,next);return subscriptionView(next);}
 });
}
