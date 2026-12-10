// Revenue intelligence: synthetic data and integer paise only. No DB, live analytics or network.
import {SUBSCRIPTION_PLANS} from "./subscription-fixture.mjs";
export const REVENUE_TARGET_PAISE=100000000;
export const PAID_PLANS=SUBSCRIPTION_PLANS.filter(p=>p.pricePaise>0);
const assert=(ok,code)=>{if(!ok)throw Error(code);};
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const integer=(v,max=1000000)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
const ratio=(n,d)=>d===0?null:n/d;
export function revenueFixtureEnabled(env=process.env){
 return !env.VERCEL_ENV&&env.AI_FIXTURE_ONLY==="1"&&env.SOCIALRUSH_REVENUE_FIXTURE==="1"&&env.NEXT_PUBLIC_SUPABASE_URL==="http://localhost:3001";
}
export function revenueOwnerAllowed(actor){
 return !!actor&&actor.id==="synthetic-owner"&&actor.role==="owner"&&actor.blocked===false;
}
export function sampleRevenue(){
 return {counts:{free:850,creator:100,business:40,agency:10},openingPaid:150,newPaid:15,churnedPaid:15,visitors:20000,signups:1000,acquisitionSpendPaise:3000000,grossMarginBps:7500};
}
export function calculateRevenue(input){
 assert(exact(input,["counts","openingPaid","newPaid","churnedPaid","visitors","signups","acquisitionSpendPaise","grossMarginBps"]),"INVALID_DATA");
 const {counts,openingPaid,newPaid,churnedPaid,visitors,signups,acquisitionSpendPaise,grossMarginBps}=input;
 assert(exact(counts,["free","creator","business","agency"])&&Object.values(counts).every(n=>integer(n)),"INVALID_COUNTS");
 assert([openingPaid,newPaid,churnedPaid,visitors,signups].every(n=>integer(n))&&integer(acquisitionSpendPaise,100000000000)&&integer(grossMarginBps,10000),"INVALID_DATA");
 const plans=SUBSCRIPTION_PLANS.map(p=>({id:p.id,name:p.name,count:counts[p.id],pricePaise:p.pricePaise,mrrPaise:counts[p.id]*p.pricePaise}));
 const paid=plans.filter(p=>p.pricePaise>0).reduce((n,p)=>n+p.count,0);
 assert(churnedPaid<=openingPaid&&openingPaid+newPaid-churnedPaid===paid&&newPaid<=signups&&signups<=visitors,"INCONSISTENT_PERIOD");
 const mrrPaise=plans.reduce((n,p)=>n+p.mrrPaise,0),arpaPaise=ratio(mrrPaise,paid),churn=ratio(churnedPaid,openingPaid),cacPaise=ratio(acquisitionSpendPaise,newPaid);
 const ltvPaise=arpaPaise===null||churn===null||churn===0?null:Math.round(arpaPaise*grossMarginBps/10000/churn);
 return {mock:true,plans,paid,accounts:paid+counts.free,mrrPaise,arrPaise:mrrPaise*12,arpaPaise:arpaPaise===null?null:Math.round(arpaPaise),cacPaise:cacPaise===null?null:Math.round(cacPaise),ltvPaise,churn,retention:churn===null?null:1-churn,ltvCac:ltvPaise===null||cacPaise===null||cacPaise===0?null:ltvPaise/cacPaise,visitors,signups,newPaid,churnedPaid,openingPaid,signupRate:ratio(signups,visitors),signupPaidRate:ratio(newPaid,signups),visitorPaidRate:ratio(newPaid,visitors),acquisitionSpendPaise,grossMarginBps};
}
export function readRevenueFixture(env,actor){
 assert(revenueFixtureEnabled(env),"FIXTURE_DISABLED");assert(revenueOwnerAllowed(actor),"OWNER_REQUIRED");
 return calculateRevenue(sampleRevenue());
}
export function simulateRevenue(counts){
 assert(exact(counts,["creator","business","agency"])&&Object.values(counts).every(v=>integer(v,100000)),"INVALID_SCENARIO");
 const totalPaise=PAID_PLANS.reduce((n,p)=>n+counts[p.id]*p.pricePaise,0);
 const gapPaise=Math.max(0,REVENUE_TARGET_PAISE-totalPaise);
 return {mock:true,totalPaise,gapPaise,targetPaise:REVENUE_TARGET_PAISE,progress:totalPaise/REVENUE_TARGET_PAISE,additional:PAID_PLANS.map(p=>({id:p.id,name:p.name,count:Math.ceil(gapPaise/p.pricePaise)}))};
}
