// Server-only caller supplies verified actor, never request-supplied actor/session.
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export async function atomicWalletRefund({adminClient,authorization,orderId,env=process.env}){
 const deny=status=>({ok:false,status});
 // No preview, no fallback, no auto-enablement. Requires separate owner-approved cutover.
 if(env.VERCEL_ENV!=='production'||env.SOCIALRUSH_ATOMIC_WALLET_REFUND_V2!=='1')return deny(503);
 const a=authorization?.actor,p=authorization?.policy;
 if(authorization?.ok!==true||a?.role!=='admin'||!uuid(a.userId)||!uuid(a.sessionId)||!uuid(orderId))return deny(403);
 if(!Number.isSafeInteger(p?.maxAgeSeconds)||p.maxAgeSeconds<1||p.maxAgeSeconds>31536000||!Number.isSafeInteger(p?.idleSeconds)||p.idleSeconds<1||p.idleSeconds>p.maxAgeSeconds)return deny(503);
 try{
  const {data,error}=await adminClient.rpc('admin_cancel_wallet_order_v2',{p_order:orderId,p_actor:a.userId,p_session:a.sessionId,p_max_age_seconds:p.maxAgeSeconds,p_idle_seconds:p.idleSeconds});
  if(error)return deny(409);
  if(!data||typeof data.duplicate!=='boolean'||!uuid(data.refund_id)||!Number.isFinite(Number(data.amount))||Number(data.amount)<=0)return deny(503);
  return {ok:true,status:200,refund:{refunded:!data.duplicate,alreadyRefunded:data.duplicate,amount:Number(data.amount)}};
 }catch{return deny(503);}
}
