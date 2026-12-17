import {timingSafeEqual} from 'node:crypto';
import {createCanaraSyntheticPdf} from './canara-synthetic-pdf-fixture.mjs';
import {reviewCanaraSyntheticLayout} from './canara-epassbook-layout-review.mjs';

const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const deny=(error,status)=>Response.json({error},{status,headers});
const loopback=hostname=>['localhost','127.0.0.1','[::1]'].includes(hostname);
function localOrigin(url,env,request){
 if(env.VERCEL||env.VERCEL_ENV||env.NODE_ENV!=='development'||env.SOCIALRUSH_CANARA_LOCAL_FIXTURE!=='1')return null;
 // Next can reconstruct Request.url using a different loopback alias from
 // the browser address. Bind to a server-configured exact origin, never an
 // Origin or X-Forwarded-Host value supplied by the client.
 let configured;
 try{configured=new URL(env.SOCIALRUSH_CANARA_LOCAL_ORIGIN||'');}catch{return null;}
 if(configured.origin!==env.SOCIALRUSH_CANARA_LOCAL_ORIGIN||configured.protocol!=='http:'||
    !loopback(configured.hostname)||!configured.port||!loopback(url.hostname)||
    url.protocol!==configured.protocol||url.port!==configured.port||
    request.headers.get('host')!==configured.host)return null;
 return configured.origin;
}
function validPostOrigin(request,origin){
 const supplied=request.headers.get('origin');
 if(supplied!==null)return supplied===origin;
 // Some same-origin browser transports omit Origin. Require all independent
 // browser metadata plus the non-simple fixture header, not a missing Origin
 // alone. Explicit null/cross-origin origins never use this fallback.
 if(request.headers.get('sec-fetch-site')!=='same-origin'||
    request.headers.get('x-socialrush-canara-fixture')!=='1')return false;
 try{return new URL(request.headers.get('referer')||'').origin===origin;}catch{return false;}
}
// Local-only. Dependency injection permits executable request/response tests;
// production route supplies authoritative server-side admin authorization.
export function createCanaraLocalReviewHandler({authorize,limit,extract,env=process.env}){
 if([authorize,limit,extract].some(fn=>typeof fn!=='function'))throw Error('CANARA_FIXTURE_CONFIGURATION');
 return async function handle(request){
  const url=new URL(request.url);
  const origin=localOrigin(url,env,request);
  if(!origin)return deny('Not found',404);
  if(request.method!=='GET'&&request.method!=='POST')return deny('Method not allowed',405);
  if(request.method==='POST'&&!validPostOrigin(request,origin))return deny('Invalid request origin',403);
  let auth;
  try{auth=await authorize();}catch{return deny('Admin authorization unavailable',503);}
  if(auth?.response)return deny('Admin access required',auth.response.status===401?401:403);
  if(typeof auth?.user?.id!=='string'||!auth.user.id)return deny('Admin access required',403);
  const expected=createCanaraSyntheticPdf();
  if(request.method==='GET')return new Response(new Uint8Array(expected),{headers:{...headers,'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="canara-synthetic-fixture.pdf"'}});
  try{if(await limit(request,auth.user.id))return deny('Too many requests',429);}catch{return deny('Local review unavailable',503);}
  if(request.headers.get('content-type')?.toLowerCase()!=='application/pdf')return deny('PDF required',415);
  const length=request.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)!==expected.length))return deny('Only the provided synthetic fixture is accepted',422);
  if(!request.body)return deny('PDF required',422);
  const reader=request.body.getReader(),chunks=[];
  let received=0,timer;
  try{
   const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('UPLOAD_TIMEOUT')),5000);});
   for(;;){
    const {done,value}=await Promise.race([reader.read(),timeout]);
    if(done)break;
    received+=value.byteLength;
    if(received>expected.length){void reader.cancel().catch(()=>{});return deny('Only the provided synthetic fixture is accepted',413);}
    chunks.push(value);
   }
  }catch{void reader.cancel().catch(()=>{});return deny('Invalid upload',422);}
  finally{clearTimeout(timer);try{reader.releaseLock();}catch{}}
  const pdf=Buffer.concat(chunks,received);
  if(pdf.length!==expected.length||!timingSafeEqual(pdf,expected))return deny('Only the provided synthetic fixture is accepted',422);
  try{
   // Only the built-in fixture, never arbitrary client-supplied bytes.
   const review=reviewCanaraSyntheticLayout(await extract(expected));
   if(!review.ok)return deny('Synthetic review could not be completed',422);
   return Response.json({review},{headers});
  }catch{return deny('Local fixture extractor unavailable',503);}
 };
}
