import {timingSafeEqual} from 'node:crypto';
import {createCanaraSyntheticPdf} from './canara-synthetic-pdf-fixture.mjs';
import {reviewCanaraSyntheticLayout} from './canara-epassbook-layout-review.mjs';

const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const deny=(error,status)=>Response.json({error},{status,headers});
function enabled(url,env){
 return !env.VERCEL&&!env.VERCEL_ENV&&env.NODE_ENV==='development'&&env.SOCIALRUSH_CANARA_LOCAL_FIXTURE==='1'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname);
}
// Local-only. Dependency injection permits executable request/response tests;
// production route supplies authoritative server-side admin authorization.
export function createCanaraLocalReviewHandler({authorize,limit,extract,env=process.env}){
 if([authorize,limit,extract].some(fn=>typeof fn!=='function'))throw Error('CANARA_FIXTURE_CONFIGURATION');
 return async function handle(request){
  const url=new URL(request.url);
  if(!enabled(url,env))return deny('Not found',404);
  if(request.method!=='GET'&&request.method!=='POST')return deny('Method not allowed',405);
  if(request.method==='POST'&&request.headers.get('origin')!==url.origin)return deny('Invalid request origin',403);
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
