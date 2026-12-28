// Server-only fixture protocol. No production authentication or token issuance endpoint.
import {createHmac,timingSafeEqual} from "node:crypto";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const B64=/^[A-Za-z0-9_-]+$/;
export const FIXTURE_COOKIE="sr_ai_fixture_session";
export const FIXTURE_ORIGIN="http://localhost:3001";
const AUD="socialrush-local-ai-v1";
export function secureFixtureEnabled(env=process.env){
 return !env.VERCEL_ENV&&env.AI_FIXTURE_ONLY==="1"&&env.SOCIALRUSH_SECURE_FIXTURE==="1"&&env.NEXT_PUBLIC_SUPABASE_URL===FIXTURE_ORIGIN&&typeof env.SOCIALRUSH_SECURE_FIXTURE_KEY==="string"&&/^[0-9a-f]{64}$/.test(env.SOCIALRUSH_SECURE_FIXTURE_KEY)&&env.PGPASSWORD==="wallet_fixture_only";
}
const sign=(encoded,key)=>createHmac("sha256",Buffer.from(key,"hex")).update(encoded).digest();
export function verifyFixtureSession(req,key,now=Math.floor(Date.now()/1000)){
 if(typeof key!=="string"||!/^[0-9a-f]{64}$/.test(key))return null;
 const matches=(req.headers.get("cookie")||"").split(";").map(x=>x.trim()).filter(x=>x.startsWith(FIXTURE_COOKIE+"="));
 if(matches.length!==1)return null;
 const token=matches[0].slice(FIXTURE_COOKIE.length+1);
 if(token.length>1024)return null;
 const parts=token.split(".");if(parts.length!==2||parts.some(p=>!B64.test(p)))return null;
 const [encoded,mac]=parts;
 try{
  const supplied=Buffer.from(mac,"base64url"),expected=sign(encoded,key);
  if(supplied.length!==expected.length||supplied.toString("base64url")!==mac||!timingSafeEqual(supplied,expected))return null;
  const payload=Buffer.from(encoded,"base64url");if(payload.toString("base64url")!==encoded)return null;
  const v=JSON.parse(payload.toString("utf8"));
  if(!v||Object.keys(v).length!==5||v.aud!==AUD||typeof v.sub!=="string"||!UUID.test(v.sub)||!Number.isSafeInteger(v.ver)||v.ver<1||!Number.isSafeInteger(v.iat)||!Number.isSafeInteger(v.exp)||v.iat>now||v.exp<=now||v.exp-v.iat>900||v.exp<=v.iat)return null;
  return {id:v.sub,version:v.ver};
 }catch{return null;}
}
export async function verifiedFixtureActor(req,call,key,now){
 const session=verifyFixtureSession(req,key,now);
 if(!session)return null;
 const row=await call("read_mock_fixture_identity",[session.id]);
 if(!row||row.id!==session.id||row.version!==session.version)return null;
 if(!["customer","owner"].includes(row.role)||row.blocked!==false||row.anonymous!==false)return {id:session.id,denied:true};
 return {id:session.id,role:row.role,blocked:false,agencyId:row.agencyId};
}
