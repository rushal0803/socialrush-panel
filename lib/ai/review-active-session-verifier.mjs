// Unwired review-only server dependency. Never call with a browser client.
// This function requires the separately approved service-only SQL capability.
export function createReviewActiveSessionVerifier({adminClient,maxAgeSeconds,idleSeconds}) {
  if (!adminClient || typeof adminClient.rpc !== 'function' || !Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds<1 || maxAgeSeconds>31536000 || !Number.isSafeInteger(idleSeconds) || idleSeconds<1 || idleSeconds>maxAgeSeconds) throw new TypeError('SESSION_POLICY_CONFIGURATION');
  const uuid=x=>typeof x==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
  return async ({userId,sessionId})=>{
    if (!uuid(userId)||!uuid(sessionId)) return false;
    const result=await adminClient.rpc('ai_verify_active_session_review',{p_user_id:userId,p_session_id:sessionId,p_max_age_seconds:maxAgeSeconds,p_idle_seconds:idleSeconds});
    if(result.error) throw new Error('SESSION_VERIFICATION_UNAVAILABLE');
    return result.data===true;
  };
}
