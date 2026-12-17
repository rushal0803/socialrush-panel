// Operator-only Linux CLI. Never invoke from a web route or CI with real data.
// Use a private, non-repository directory and a separately audited local image.
import { constants as C } from 'node:fs';
import { open, lstat, realpath, unlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { prepareCanaraOfflinePdfReview } from '../lib/admin/canara-isolated-extraction.mjs';
import { createCanaraRedactedReport, readCanaraRedactedReport } from '../lib/admin/canara-redacted-review-report.mjs';
const fail=()=>{throw Error('OFFLINE_REVIEW_REFUSED');};
const ownedPrivate=s=>s.uid===process.getuid()&&(s.mode&0o077)===0;
async function readPrivate(path,max){
 const file=await open(path,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);
 let bytes;
 try{
  const s=await file.stat();
  if(!s.isFile()||s.nlink!==1||!ownedPrivate(s)||s.size<1||s.size>max)fail();
  bytes=Buffer.alloc(s.size+1);
  let n=0;
  while(n<bytes.length){
   const r=await file.read(bytes,n,bytes.length-n,null);
   if(!r.bytesRead)break;
   n+=r.bytesRead;
  }
  const after=await file.stat();
  if(n!==s.size||after.size!==s.size||after.mtimeMs!==s.mtimeMs||after.ctimeMs!==s.ctimeMs)fail();
  const out=Buffer.from(bytes.subarray(0,n));
  return out;
 }finally{bytes?.fill(0);await file.close();}
}
async function main(){
 if(process.platform!=='linux'||process.env.GITHUB_ACTIONS||process.env.CI||process.env.VERCEL||process.env.VERCEL_ENV||
    process.env.NODE_ENV==='production'||process.env.SOCIALRUSH_CANARA_OFFLINE_REVIEW!=='1'||process.argv.length!==3)fail();
 const dir=resolve(process.argv[2]);
 if(await realpath(dir)!==dir)fail();
 const s=await lstat(dir);
 if(!s.isDirectory()||!ownedPrivate(s))fail();
 // Never export a report inside this checkout. A private dedicated directory is
 // required; operators must also exclude it from all other sync/backup services.
 const repo=await realpath(new URL('..',import.meta.url));
 if(dir===repo||dir.startsWith(repo+'/'))fail();
 for(let d=dir;;){
  try{await lstat(join(d,'.git'));fail();}catch(e){if(e.code!=='ENOENT')throw e;}
  const parent=resolve(d,'..');if(parent===d)break;d=parent;
 }
 const output=join(dir,'review-redacted.json');
 try{await lstat(output);fail();}catch(e){if(e.code!=='ENOENT')throw e;}
 let configBytes,pdf,reportBytes,created=false;
 try{
  configBytes=await readPrivate(join(dir,'review-config.json'),4096);
  const config=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(configBytes));
  if(!config||typeof config!=='object'||Array.isArray(config)||Object.keys(config).sort().join(',')!=='accountNumber,ifsc,image')fail();
  if(typeof config.accountNumber!=='string'||!/^\d{10,18}$/.test(config.accountNumber)||
    typeof config.ifsc!=='string'||!/^CNRB0[A-Z0-9]{6}$/.test(config.ifsc)||
    typeof config.image!=='string'||!/^sha256:[0-9a-f]{64}$/.test(config.image))fail();
  pdf=await readPrivate(join(dir,'statement.pdf'),8*1024*1024);
  const review=await prepareCanaraOfflinePdfReview({pdf,expectedAccount:{accountNumber:config.accountNumber,ifsc:config.ifsc},image:config.image,enabled:true});
  if(!review.ok)fail();
  const projected=createCanaraRedactedReport(review);
  if(!projected.ok)fail();
  const json=JSON.stringify(projected.report);
  if(!readCanaraRedactedReport(json).ok)fail();
  reportBytes=Buffer.from(json,'utf8');
  const fd=await open(output,C.O_WRONLY|C.O_CREAT|C.O_EXCL|C.O_NOFOLLOW,0o600);
  created=true;
  try{await fd.writeFile(reportBytes);await fd.sync();}finally{await fd.close();}
 }catch(e){
  if(created)await unlink(output).catch(()=>{});
  throw e;
 }finally{configBytes?.fill(0);pdf?.fill(0);reportBytes?.fill(0);}
 process.stdout.write('Redacted unverified report created. No settlement performed.\n');
}
main().catch(()=>{process.stderr.write('Offline review refused or failed. No payment approval performed. Inspect local configuration and sandbox readiness privately.\n');process.exitCode=1;});
