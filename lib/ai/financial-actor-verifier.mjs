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

// Require an explicit server policy and compare the independently verified actor
// to the user bound to the surrounding action. No missing-RPC or cookie fallback.
export async function verifyFinancialSession({client,adminClient,expectedUserId,env=process.env}) {
 const deny=status=>({ok:false,status});
 try {
  const age=env.SOCIALRUSH_FINANCIAL_SESSION_MAX_AGE_SECONDS;
  const idle=env.SOCIALRUSH_FINANCIAL_SESSION_IDLE_SECONDS;
  if(typeof age!=='string'||typeof idle!=='string'||!/^\d{1,8}$/.test(age)||!/^\d{1,8}$/.test(idle))return deny(503);
  if(!uuid(expectedUserId))return deny(401);
  const authorize=createFinancialActorVerifier({client,adminClient,maxAgeSeconds:Number(age),idleSeconds:Number(idle)});
  const result=await authorize('admin');
  if(!result.ok)return deny(result.status);
  return result.actor.userId===expectedUserId?{ok:true,status:200,actor:result.actor,policy:Object.freeze({maxAgeSeconds:Number(age),idleSeconds:Number(idle)})}:deny(401);
 }catch{return deny(503);}
}
