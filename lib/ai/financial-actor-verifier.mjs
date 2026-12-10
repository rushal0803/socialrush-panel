// Unwired review foundation: compose authoritative adapters, never browser-supplied identity.
import {createSupabaseProductionAuthAdapters} from './supabase-production-auth-adapters.mjs';
import {createReviewActiveSessionVerifier} from './review-active-session-verifier.mjs';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export function createFinancialActorVerifier({client,adminClient,maxAgeSeconds,idleSeconds,now=()=>Date.now()}) {
 const adapters=createSupabaseProductionAuthAdapters({client,verifyActiveSession:createReviewActiveSessionVerifier({adminClient,maxAgeSeconds,idleSeconds})});
 return async function authorize(requiredRole) {
  if(!['admin','user'].includes(requiredRole))return {ok:false,status:403};
  try {
   const s=await adapters.verifySession();
   if(!s||!uuid(s.userId)||!uuid(s.sessionId)||s.permanent!==true||!Number.isSafeInteger(s.expiresAt)||s.expiresAt<=Math.floor(now()/1000))return {ok:false,status:401};
   if(await adapters.isSessionActive(s)!==true)return {ok:false,status:401};
   const p=await adapters.readProfile(s.userId);
   if(!p||p.id!==s.userId||p.role!==requiredRole||p.is_blocked!==false)return {ok:false,status:403};
   return {ok:true,actor:Object.freeze({userId:s.userId,sessionId:s.sessionId,role:requiredRole})};
  }catch{return {ok:false,status:503};}
 };
}
