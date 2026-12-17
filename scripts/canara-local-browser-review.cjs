// Browser QA only: owned loopback Next dev server and read-only synthetic auth/data service.
// Never point this runner at a hosted URL, real account, or payment provider.
const { chromium, expect } = require('@playwright/test');
const { createServer } = require('node:http');
const { spawn } = require('node:child_process');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');

const base='http://127.0.0.1:3109', backend='http://127.0.0.1:3110';
const route='/api/admin/bank-receipt-review';
const profiles=[
 {id:'11111111-1111-4111-8111-111111111111',role:'admin',is_blocked:false},
 {id:'22222222-2222-4222-8222-222222222222',role:'user',is_blocked:false},
 {id:'33333333-3333-4333-8333-333333333333',role:'admin',is_blocked:true}
].map((p,i)=>({...p,email:'fixture-'+i+'@example.invalid',full_name:'Canara Fixture '+i,balance:0}));
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const sessions=profiles.map(p=>{
 const expires_at=Math.floor(Date.now()/1000)+3600;
 const user={id:p.id,email:p.email,role:'authenticated',aud:'authenticated',is_anonymous:false,app_metadata:{},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
 const access_token=[encode({alg:'HS256',typ:'JWT'}),encode({sub:p.id,role:'authenticated',aud:'authenticated',is_anonymous:false,exp:expires_at}), 'dGVzdA'].join('.');
 return {access_token,refresh_token:'fixture',expires_at,expires_in:3600,token_type:'bearer',user};
});
const tokenMap=new Map(sessions.map((s,i)=>[s.access_token,{session:s,profile:profiles[i]}]));
let writes=0;
const fixture=createServer((req,res)=>{
 const url=new URL(req.url,backend);
 const json=(body,status=200)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':base,'Access-Control-Allow-Headers':'*','Content-Range':'0-0/1'});res.end(JSON.stringify(body));};
 if(req.method==='OPTIONS'){res.writeHead(204,{'Access-Control-Allow-Origin':base,'Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,OPTIONS'});return res.end();}
 if(req.method!=='GET'&&req.method!=='HEAD'){writes++;return json({message:'Writes prohibited in fixture'},403);}
 const actor=tokenMap.get((req.headers.authorization||'').replace(/^Bearer /,''));
 if(url.pathname==='/auth/v1/.well-known/jwks.json')return json({keys:[]});
 if(!actor)return json({message:'Not authenticated'},401);
 if(url.pathname==='/auth/v1/user')return json(actor.session.user);
 if(url.pathname==='/rest/v1/profiles'){
  if(url.searchParams.get('id')!=='eq.'+actor.profile.id)return json({message:'Wrong fixture identity'},403);
  return json(req.headers.accept?.includes('object')?actor.profile:[actor.profile]);
 }
 if(url.pathname.startsWith('/rest/v1/'))return json(req.headers.accept?.includes('object')?null:[]);
 return json({message:'Unknown fixture route'},404);
});
async function listen(){await new Promise((resolve,reject)=>{fixture.once('error',reject);fixture.listen(3110,'127.0.0.1',resolve);});}
async function close(){await new Promise(resolve=>fixture.close(resolve));}
async function stop(child){
 if(!child||child.exitCode!==null||child.signalCode!==null)return;
 const exited=new Promise(resolve=>child.once('exit',resolve));
 child.kill('SIGTERM');let timer;
 try{await Promise.race([exited,new Promise(resolve=>{timer=setTimeout(()=>{child.kill('SIGKILL');resolve();},5000);})]);}finally{clearTimeout(timer);}
}
async function main(){
 assert.equal(process.env.GITHUB_ACTIONS,'true','CI-only fixture runner');
 assert.equal(process.env.SOCIALRUSH_CANARA_BROWSER_QA,'1','Explicit browser fixture opt-in required');
 await listen();
 let child,browser;
 try{
  try{await fetch(base,{signal:AbortSignal.timeout(500)});throw Error('Port already occupied');}
  catch(e){if(e.message==='Port already occupied')throw e;}
  // Never inherit hosted URL, API keys, payment flags or secrets.
  const env={PATH:process.env.PATH,HOME:process.env.HOME,CI:'true',NODE_ENV:'development',NEXT_TELEMETRY_DISABLED:'1',
   NEXT_PUBLIC_SUPABASE_URL:backend,NEXT_PUBLIC_SUPABASE_ANON_KEY:'fixture-anon-key',SUPABASE_SERVICE_ROLE_KEY:'fixture-service-key',
   SOCIALRUSH_CANARA_LOCAL_FIXTURE:'1',SOCIALRUSH_CANARA_LOCAL_ORIGIN:base};
  child=spawn(process.execPath,[require.resolve('next/dist/bin/next'),'dev','--hostname','127.0.0.1','--port','3109'],{env,stdio:['ignore','inherit','inherit']});
  let spawnError;child.on('error',e=>{spawnError=e;});
  const deadline=Date.now()+90000;
  for(;;){
   if(spawnError)throw spawnError;
   if(child.exitCode!==null||child.signalCode!==null)throw Error('Local Next exited');
   try{const r=await fetch(base+route,{signal:AbortSignal.timeout(30000)});if(r.status===401)break;}catch{}
   if(Date.now()>deadline)throw Error('Local Canara route did not become ready');
   await new Promise(resolve=>setTimeout(resolve,250));
  }
  browser=await chromium.launch();
  async function context(session){
   const c=await browser.newContext({acceptDownloads:true,serviceWorkers:'block',viewport:{width:1280,height:900}});
   await c.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort('blockedbyclient'));
   await c.routeWebSocket('**/*',ws=>ws.close());
   if(session){
    await c.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:base}]);
    await c.addInitScript(()=>Object.defineProperty(navigator,'doNotTrack',{configurable:true,get:()=> '1'}));
   }
   return c;
  }
  const anonymous=await context();
  assert.equal((await anonymous.request.get(base+route)).status(),401);
  await anonymous.close();
  for(const session of sessions.slice(1)){
   const c=await context(session);
   assert.equal((await c.request.get(base+route)).status(),403);
   assert.equal((await c.request.post(base+route,{headers:{origin:base,'content-type':'application/pdf'},data:Buffer.from('invalid')})).status(),403);
   await c.close();
  }
  const admin=await context(sessions[0]),page=await admin.newPage();
  page.on('pageerror',error=>console.error('Local QA browser error:',error.message));
  page.on('console',msg=>{if(msg.type()==='error')console.error('Local QA console:',msg.text());});
  const loaded=await page.goto(base+'/admin/payments',{waitUntil:'domcontentloaded',timeout:90000});
  assert.equal(loaded?.status(),200);
  assert.equal(new URL(page.url()).pathname,'/admin/payments');
  await expect(page.getByRole('heading',{name:'Canara Bank — local synthetic PDF review'})).toBeVisible({timeout:30000});
  await expect(page.getByLabel('Select synthetic sample PDF')).toBeEnabled({timeout:45000});
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('link',{name:'Download synthetic sample PDF'}).click()]);
  assert.equal(download.suggestedFilename(),'canara-synthetic-fixture.pdf');
  const pdf=readFileSync(await download.path());
  await expect(page.getByLabel('Select synthetic sample PDF')).toBeEnabled({timeout:45000});
  await page.getByLabel('Select synthetic sample PDF').setInputFiles({name:'fixture.pdf',mimeType:'application/pdf',buffer:pdf});
  await expect(page.getByRole('button',{name:'Review synthetic PDF'})).toBeEnabled({timeout:15000});
  const [reviewResponse]=await Promise.all([
   page.waitForResponse(r=>new URL(r.url()).pathname===route&&r.request().method()==='POST'),
   page.getByRole('button',{name:'Review synthetic PDF'}).click()
  ]);
  if(reviewResponse.status()!==200){
   const h=await reviewResponse.request().allHeaders();
   console.error('Local fixture POST diagnostic:',JSON.stringify({status:reviewResponse.status(),origin:h.origin??null,referer:h.referer??null,fetchSite:h['sec-fetch-site']??null,body:await reviewResponse.text()}));
  }
  assert.equal(reviewResponse.status(),200);
  await expect(page.getByText('Review candidates (not approved payments)')).toBeVisible({timeout:30000});
  await expect(page.getByText('FIXTURE-000000000001 — INR 500.00 — manual_upi')).toBeVisible();
  const modified=Buffer.from(pdf);modified[20]^=1;
  await expect(page.getByLabel('Select synthetic sample PDF')).toBeEnabled({timeout:45000});
  await page.getByLabel('Select synthetic sample PDF').setInputFiles({name:'modified.pdf',mimeType:'application/pdf',buffer:modified});
  await expect(page.getByRole('button',{name:'Review synthetic PDF'})).toBeEnabled({timeout:15000});
  const [modifiedResponse]=await Promise.all([
   page.waitForResponse(r=>new URL(r.url()).pathname===route&&r.request().method()==='POST'),
   page.getByRole('button',{name:'Review synthetic PDF'}).click()
  ]);
  assert.equal(modifiedResponse.status(),422);
  const panel=page.getByRole('region',{name:'Canara Bank — local synthetic PDF review'});
  await expect(panel.getByRole('alert')).toHaveText('Only the provided synthetic fixture is accepted',{timeout:30000});
  await expect(panel.getByText('Review candidates (not approved payments)')).toHaveCount(0);
  assert.equal((await admin.request.post(base+route,{headers:{origin:'https://example.invalid','content-type':'application/pdf'},data:pdf})).status(),403);
  assert.equal(writes,0,'No auth/database write calls permitted');
  await admin.close();
  console.log('PASS: authenticated local Canara admin browser download, upload and review; anonymous/nonadmin/blocked/cross-origin/altered bytes denied; zero backend writes');
 }finally{await browser?.close();await stop(child);await close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
