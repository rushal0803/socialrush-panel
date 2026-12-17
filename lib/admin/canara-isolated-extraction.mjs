// Offline review preparation only. No HTTP route or payment integration.
// Run against a separately provisioned, audited local image containing Poppler.
// Do not use this module with a remote Docker daemon or untrusted image.
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {prepareCanaraStatementReview} from './canara-epassbook-layout-review.mjs';

const MAX_PDF=8*1024*1024,MAX_TEXT=2*1024*1024;
const fail=reason=>({ok:false,reason});
const imageId=/^sha256:[0-9a-f]{64}$/;
const containerName=/^canara-review-[0-9a-f-]{36}$/;
export function buildCanaraExtractionArgs(image,name){
 if(!imageId.test(image)||!containerName.test(name))throw Error('INVALID_SANDBOX_CONFIGURATION');
 return ['run','--rm','--name',name,'--pull=never','--network=none','--read-only',
  '--cap-drop=ALL','--security-opt=no-new-privileges','--user=65534:65534',
  '--memory=192m','--memory-swap=192m','--cpus=0.5','--pids-limit=32',
  '--ulimit=nofile=128:128','--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=16m',
  '--log-driver=none','--interactive','--entrypoint=/usr/bin/pdftotext',
  image,'-layout','-enc','UTF-8','-','-'];
}
// Explicit Unix socket only; reject remote contexts, inherited DOCKER_HOST,
// TLS settings, credential helpers, or user-selected executable arguments.
// Docker privileges remain an operator responsibility, not a web-server role.
function localDockerEnv(){
 if(process.platform!=='linux')throw Error('LOCAL_LINUX_SANDBOX_REQUIRED');
 return {PATH:'/usr/bin:/bin',HOME:'/nonexistent',DOCKER_CONFIG:'/nonexistent'};
}
function runBounded(args,{input,maxOutput=MAX_TEXT,timeoutMs=15000}={}){
 return new Promise((resolve,reject)=>{
  let child;
  try{child=spawn('/usr/bin/docker',['--host=unix:///var/run/docker.sock',...args],{
   shell:false,env:localDockerEnv(),stdio:['pipe','pipe','ignore'],windowsHide:true
  });}catch{return reject(Error('SANDBOX_UNAVAILABLE'));}
  let bytes=0,failed=false,timedOut=false,done=false;
  const chunks=[];
  const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve(result);};
  const timer=setTimeout(()=>{timedOut=true;child.kill('SIGKILL');},timeoutMs);
  child.on('error',()=>finish(Error('SANDBOX_UNAVAILABLE')));
  child.stdout.on('data',chunk=>{
   bytes+=chunk.length;
   if(bytes>maxOutput){failed=true;child.kill('SIGKILL');return;}
   if(!failed)chunks.push(chunk);
  });
  child.stdout.on('error',()=>{failed=true;child.kill('SIGKILL');});
  child.stdin.on('error',()=>{failed=true;child.kill('SIGKILL');});
  child.on('close',code=>{
   if(timedOut||failed||code!==0)return finish(Error('EXTRACTION_FAILED'));
   finish(null,Buffer.concat(chunks));
  });
  child.stdin.end(input);
 });
}
export async function prepareCanaraOfflinePdfReview({pdf,expectedAccount,image,enabled=false}={}){
 if(enabled!==true||process.env.VERCEL||process.env.VERCEL_ENV||process.env.NODE_ENV==='production')return fail('OFFLINE_REVIEW_DISABLED');
 if(!Buffer.isBuffer(pdf)||pdf.length<8||pdf.length>MAX_PDF||!pdf.subarray(0,5).equals(Buffer.from('%PDF-')))return fail('INVALID_PDF');
 if(typeof image!=='string'||!imageId.test(image))return fail('AUDITED_LOCAL_IMAGE_REQUIRED');
 if(typeof expectedAccount?.accountNumber!=='string'||!/^\d{10,18}$/.test(expectedAccount.accountNumber)||
    typeof expectedAccount?.ifsc!=='string'||!/^CNRB0[A-Z0-9]{6}$/.test(expectedAccount.ifsc))return fail('ACCOUNT_CONFIGURATION_REQUIRED');
 const name='canara-review-'+randomUUID();
 let raw;
 try{
  // Image ID must resolve to a preprovisioned image; --pull=never is mandatory.
  raw=await runBounded(buildCanaraExtractionArgs(image,name),{input:pdf});
 }catch{return fail('ISOLATED_EXTRACTION_FAILED');}
 finally{
  // Kill/remove by the unique generated name even if the Docker CLI timed out.
  // The daemon may be unavailable; operator must inspect leftover containers.
  try{await runBounded(['rm','--force',name],{maxOutput:1024,timeoutMs:5000});}catch{}
 }
 try{
  const text=new TextDecoder('utf-8',{fatal:true}).decode(raw);
  // Only the existing canonical layout is supported at this stage. Do not
  // guess or strip unexpected metadata/footer lines from actual statements.
  const review=prepareCanaraStatementReview(text,expectedAccount);
  return review.ok?review:fail(review.reason);
 }catch{return fail('INVALID_EXTRACTED_LAYOUT');}
 finally{raw?.fill(0);}
}
