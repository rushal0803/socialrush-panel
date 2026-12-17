import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createCanaraLocalReviewHandler} from '../../lib/admin/canara-local-review-handler.mjs';
import {createCanaraSyntheticPdf} from '../../lib/admin/canara-synthetic-pdf-fixture.mjs';

const origin='http://127.0.0.1:3001',url=origin+'/api/admin/bank-receipt-review';
const pdf=createCanaraSyntheticPdf();
const env={NODE_ENV:'development',SOCIALRUSH_CANARA_LOCAL_FIXTURE:'1',SOCIALRUSH_CANARA_LOCAL_ORIGIN:origin};
const host=new URL(origin).host;
const get=(target=url,headers={})=>new Request(target,{headers:{host,...headers}});
function fixture(overrides={}){
 let authCalls=0,extractCalls=0,limitCalls=0;
 const handle=createCanaraLocalReviewHandler({
  env,
  authorize:async()=>{authCalls++;return {user:{id:'fixture-admin'}};},
  limit:async()=>{limitCalls++;return false;},
  extract:async bytes=>{
   extractCalls++;assert.deepEqual(bytes,pdf);
   const r=spawnSync('pdftotext',['-layout','-enc','UTF-8','-','-'],{input:bytes,encoding:'utf8',timeout:10000,maxBuffer:2097152});
   if(r.error||r.status!==0||r.signal)throw Error('EXTRACT_FAILED');
   return r.stdout;
  },...overrides
 });
 return {handle,calls:()=>({authCalls,extractCalls,limitCalls})};
}
const post=(body=pdf,headers={},target=url)=>new Request(target,{method:'POST',headers:{host,origin,'content-type':'application/pdf',...headers},body});
test('hosted, production, absent flag and non-loopback requests denied before authorization',async()=>{
 for(const config of [{},{...env,NODE_ENV:'production'},{...env,NODE_ENV:'test'},{...env,VERCEL:'1'},{...env,VERCEL_ENV:'preview'}]){
  const f=fixture({env:config});
  assert.equal((await f.handle(get())).status,404);
  assert.equal((await f.handle(post())).status,404);
  assert.deepEqual(f.calls(),{authCalls:0,extractCalls:0,limitCalls:0});
 }
 const f=fixture();assert.equal((await f.handle(get('https://example.invalid/api/admin/bank-receipt-review'))).status,404);
 assert.equal(f.calls().authCalls,0);
});
test('same-origin POST and admin authorization required before extraction',async()=>{
 const f=fixture();
 assert.equal((await f.handle(post(pdf,{origin:'https://example.invalid'}))).status,403);
 assert.equal((await f.handle(new Request(url,{method:'POST',headers:{host},body:pdf}))).status,403);
 assert.equal(f.calls().authCalls,0);
 for(const status of [401,403]){
  const bad=fixture({authorize:async()=>({response:new Response(null,{status})})});
  assert.equal((await bad.handle(get())).status,status);
  assert.equal((await bad.handle(post())).status,status);
  assert.equal(bad.calls().extractCalls,0);
 }
 const unavailable=fixture({authorize:async()=>{throw Error('private');}});
 assert.equal((await unavailable.handle(post())).status,503);
});
test('exact synthetic download and upload invoke extraction only for byte-identical fixture',async()=>{
 const f=fixture();
 const download=await f.handle(get());
 assert.equal(download.status,200);
 assert.equal(download.headers.get('cache-control'),'no-store');
 assert.equal(download.headers.get('content-type'),'application/pdf');
 assert.deepEqual(Buffer.from(await download.arrayBuffer()),pdf);
 const altered=Buffer.from(pdf);altered[20]^=1;
 for(const [req,status] of [[post(altered),422],[post(pdf.subarray(0,20)),422],[post(Buffer.concat([pdf,Buffer.from('x')])),413],[post(pdf,{'content-type':'text/plain'}),415],[post(pdf,{'content-length':'1'}),422]]){
  assert.equal((await f.handle(req)).status,status);
 }
 assert.equal(f.calls().extractCalls,0);
 const reviewed=await f.handle(post(pdf,{'content-length':String(pdf.length)}));
 assert.equal(reviewed.status,200);
 assert.equal(reviewed.headers.get('cache-control'),'no-store');
 const {review}=await reviewed.json();
 assert.equal(review.reviewOnly,true);
 assert.equal(review.candidates[0].amountPaise,50000);
 assert.equal(f.calls().extractCalls,1);
});
test('rate and extractor errors fail closed without returning private details',async()=>{
 const limited=fixture({limit:async()=>true});
 assert.equal((await limited.handle(post())).status,429);assert.equal(limited.calls().extractCalls,0);
 const unavailable=fixture({extract:async()=>{throw Error('private');}});
 const r=await unavailable.handle(post());assert.equal(r.status,503);assert.doesNotMatch(await r.text(),/private/);
});
test('actual Next route uses authoritative admin guard and fixture handler, no payment mutation',()=>{
 const s=readFileSync('app/api/admin/bank-receipt-review/route.ts','utf8');
 assert.match(s,/authorize: requireAdminApi/);assert.match(s,/return handle\(request\)/);
 assert.doesNotMatch(s,/\.(rpc|insert|update|delete)\(/);
});

test('configured loopback origin remains exact across Next URL alias normalization',async()=>{
 const f=fixture();
 const alias='http://localhost:3001/api/admin/bank-receipt-review';
 assert.equal((await f.handle(post(pdf,{},alias))).status,200);
 for(const req of [
  post(pdf,{origin:'http://localhost:3001'},alias),
  post(pdf,{origin:'null'},alias),
  post(pdf,{origin:'http://127.0.0.1:3002'},alias)
 ])assert.equal((await f.handle(req)).status,403);
 for(const req of [
  post(pdf,{host:'localhost:3001'},alias),
  post(pdf,{},'http://localhost:3002/api/admin/bank-receipt-review')
 ])assert.equal((await f.handle(req)).status,404);
 for(const configured of [undefined,'https://example.invalid','http://127.0.0.1:3001/path','http://127.0.0.1:3001/']){
  const bad=fixture({env:{...env,SOCIALRUSH_CANARA_LOCAL_ORIGIN:configured}});
  assert.equal((await bad.handle(post())).status,404);
  assert.equal(bad.calls().authCalls,0);
 }
});
test('missing origin accepted only with exact same-origin browser metadata and fixture header',async()=>{
 const f=fixture();
 const req=(headers={})=>new Request(url,{method:'POST',headers:{host,'content-type':'application/pdf','sec-fetch-site':'same-origin',referer:origin+'/admin/payments','x-socialrush-canara-fixture':'1',...headers},body:pdf});
 assert.equal((await f.handle(req())).status,200);
 for(const headers of [{'sec-fetch-site':'same-site'},{'sec-fetch-site':'cross-site'},{referer:'https://example.invalid'},{referer:''},{'x-socialrush-canara-fixture':''},{origin:'null'},{origin:'https://example.invalid'}])assert.equal((await f.handle(req(headers))).status,403);
 assert.equal(f.calls().extractCalls,1);
});
