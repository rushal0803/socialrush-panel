// Synthetic, in-memory Agency Pro fixture. No network, provider, customer data or billing.
import {SUBSCRIPTION_PLANS} from "./subscription-fixture.mjs";
export const AGENCY_ROLES=Object.freeze(["owner","manager","analyst"]);
export const AGENCY_PLATFORMS=Object.freeze(["Instagram","Facebook","LinkedIn","YouTube","X"]);
const key=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,64}$/.test(v);
const assert=(ok,code)=>{if(!ok)throw Error(code);};
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const label=(v,max)=>typeof v==="string"&&v.trim().length>0&&v.length<=max;
export function agencyFixtureEnabled(env=process.env){
 return !env.VERCEL_ENV&&env.SOCIALRUSH_AGENCY_FIXTURE==="1"&&env.NEXT_PUBLIC_SUPABASE_URL==="http://localhost:3001";
}
export function initialAgency(id="agency-a"){
 assert(key(id),"INVALID_AGENCY");
 return {agencyId:id,planId:"agency",creditsUsed:0,clients:[
  {id:"bakery",name:"Maple Bakery",platform:"Instagram",goal:"Local awareness",archived:false,metrics:{reach:12000,previousReach:10000,interactions:420,leads:18}},
  {id:"cycle",name:"City Cycle Repair",platform:"Facebook",goal:"Qualified inquiries",archived:false,metrics:{reach:8500,previousReach:8000,interactions:255,leads:12}},
  {id:"studio",name:"North Design Studio",platform:"LinkedIn",goal:"Brand credibility",archived:false,metrics:{reach:6000,previousReach:5000,interactions:180,leads:7}}
 ],members:[{id:"owner",name:"Demo Owner",role:"owner"},{id:"manager",name:"Demo Manager",role:"manager"},{id:"analyst",name:"Demo Analyst",role:"analyst"}],events:[]};
}
function access(state,actor){
 assert(actor&&actor.blocked===false&&actor.agencyId===state.agencyId&&key(actor.memberId),"ACCESS_DENIED");
 const member=state.members.find(m=>m.id===actor.memberId);
 assert(member,"ACCESS_DENIED");
 const plan=SUBSCRIPTION_PLANS.find(p=>p.id===state.planId);
 assert(plan?.features.includes("agency-preview"),"AGENCY_ENTITLEMENT_REQUIRED");
 return {member,plan};
}
export function agencyReport(client){
 const m=client.metrics;
 return {reach:m.reach,interactions:m.interactions,leads:m.leads,reachChange:m.previousReach?Math.round((m.reach-m.previousReach)/m.previousReach*1000)/10:null,interactionRate:m.reach?Math.round(m.interactions/m.reach*1000)/10:null};
}
export function agencyView(state,actor){
 const {member,plan}=access(state,actor);
 const clients=state.clients.map(c=>({...c,metrics:{...c.metrics},report:agencyReport(c)}));
 const active=clients.filter(c=>!c.archived);
 return {mock:true,agencyId:state.agencyId,role:member.role,planId:plan.id,allocation:plan.credits,remaining:plan.credits-state.creditsUsed,permissions:{manageClients:member.role!=="analyst",manageTeam:member.role==="owner",useCredits:member.role!=="analyst"},clients,members:state.members.map(m=>({...m})),totals:{clients:active.length,reach:active.reduce((n,c)=>n+c.metrics.reach,0),leads:active.reduce((n,c)=>n+c.metrics.leads,0)},events:state.events.map(({id,action,clientId})=>({id,action,clientId}))};
}
export function applyAgencyEvent(state,actor,input){
 const {member,plan}=access(state,actor);
 assert(input&&key(input.eventId),"INVALID_EVENT");
 const action=input.action;
 const keys=action==="addClient"?["eventId","action","clientId","name","platform","goal"]:action==="archiveClient"||action==="restoreClient"||action==="generateReport"?["eventId","action","clientId"]:action==="setRole"?["eventId","action","memberId","role"]:[];
 assert(keys.length&&exact(input,keys),"INVALID_EVENT");
 assert(member.role!=="analyst"&&(action!=="setRole"||member.role==="owner"),"ROLE_FORBIDDEN");
 const fingerprint=JSON.stringify([member.id,...keys.map(k=>input[k])]);
 const prior=state.events.find(e=>e.id===input.eventId);
 if(prior){assert(prior.fingerprint===fingerprint,"IDEMPOTENCY_CONFLICT");return state;}
 assert(state.events.length<200,"EVENT_LIMIT");
 let next={...state};
 if(action==="setRole"){
  assert(key(input.memberId)&&["manager","analyst"].includes(input.role),"INVALID_ROLE");
  const target=state.members.find(m=>m.id===input.memberId);
  assert(target&&target.role!=="owner","OWNER_PROTECTED");
  next.members=state.members.map(m=>m.id===target.id?{...m,role:input.role}:m);
 }else{
  assert(key(input.clientId),"INVALID_CLIENT");
  const existing=state.clients.find(c=>c.id===input.clientId);
  if(action==="addClient"){
   assert(!existing&&state.clients.length<25,"CLIENT_LIMIT_OR_DUPLICATE");
   assert(label(input.name,80)&&label(input.goal,100)&&AGENCY_PLATFORMS.includes(input.platform),"INVALID_CLIENT");
   next.clients=[...state.clients,{id:input.clientId,name:input.name.trim(),platform:input.platform,goal:input.goal.trim(),archived:false,metrics:{reach:0,previousReach:0,interactions:0,leads:0}}];
  }else{
   assert(existing,"CLIENT_NOT_FOUND");
   if(action==="generateReport"){
    assert(!existing.archived,"CLIENT_ARCHIVED");
    assert(state.creditsUsed+5<=plan.credits,"INSUFFICIENT_CREDITS");
    next.creditsUsed=state.creditsUsed+5;
   }else{
    const archived=action==="archiveClient";assert(existing.archived!==archived,"CLIENT_STATE_CONFLICT");
    next.clients=state.clients.map(c=>c.id===existing.id?{...c,archived}:c);
   }
  }
 }
 return {...next,events:[...state.events,{id:input.eventId,action,clientId:input.clientId||null,fingerprint}]};
}
export function createAgencyFixture(env=process.env){
 assert(agencyFixtureEnabled(env),"FIXTURE_DISABLED");
 const states=new Map([["agency-a",initialAgency("agency-a")],["agency-b",{...initialAgency("agency-b"),clients:[]}],["business-demo",{...initialAgency("business-demo"),planId:"business",clients:[]}]]);
 function state(actor){const s=states.get(actor?.agencyId);assert(s,"ACCESS_DENIED");return s;}
 return Object.freeze({read(actor){return agencyView(state(actor),actor);},apply(actor,input){const s=state(actor),next=applyAgencyEvent(s,actor,input);states.set(s.agencyId,next);return agencyView(next,actor);}});
}
