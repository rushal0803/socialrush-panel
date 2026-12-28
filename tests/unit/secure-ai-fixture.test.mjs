import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {secureFixtureEnabled,verifyFixtureSession,verifiedFixtureActor,FIXTURE_COOKIE} from "../../lib/ai/secure-fixture-auth.mjs";
import {createSecureFixtureRouter} from "../../lib/ai/secure-fixture-router.mjs";
const A="00000000-0000-4000-8000-000000000081",key="ab".repeat(32);
const env={AI_FIXTURE_ONLY:"1",SOCIALRUSH_SECURE_FIXTURE:"1",NEXT_PUBLIC_SUPABASE_URL:"http://localhost:3001",SOCIALRUSH_SECURE_FIXTURE_KEY:key,PGPASSWORD:"wallet_fixture_only"};
const token=(v,k=key)=>{const p=Buffer.from(JSON.stringify(v)).toString("base64url");return p+"."+createHmac("sha256",Buffer.from(k,"hex")).update(p).digest("base64url");};
const session={sub:A,ver:1,aud:"socialrush-local-ai-v1",iat:100,exp:200};
const req=(cookie,other={})=>new Request("http://localhost:3001/api/ai/generate",{headers:cookie?{cookie:FIXTURE_COOKIE+"="+cookie,...other}:other});
test("strict local gate and signed session validity",()=>{
 assert.equal(secureFixtureEnabled(env),true);
 for(const invalid of [{...env,VERCEL_ENV:"preview"},{...env,VERCEL_ENV:"production"},{...env,AI_FIXTURE_ONLY:"0"},{...env,SOCIALRUSH_SECURE_FIXTURE:"0"},{...env,NEXT_PUBLIC_SUPABASE_URL:"https://example.com"},{...env,SOCIALRUSH_SECURE_FIXTURE_KEY:"bad"},{...env,PGPASSWORD:"other"},{}])assert.equal(secureFixtureEnabled(invalid),false);
 assert.deepEqual(verifyFixtureSession(req(token(session)),key,150),{id:A,version:1});
 for(const v of [{...session,exp:150},{...session,iat:151},{...session,exp:1100},{...session,aud:"other"},{...session,role:"owner"},{...session,sub:"invalid"},{...session,ver:0}])assert.equal(verifyFixtureSession(req(token(v)),key,150),null);
 assert.equal(verifyFixtureSession(req(token(session,"cd".repeat(32))),key,150),null);
 assert.equal(verifyFixtureSession(req(token(session),{cookie:FIXTURE_COOKIE+"="+token(session)+"; "+FIXTURE_COOKIE+"="+token(session)}),key,150),null);
 assert.equal(verifyFixtureSession(req(null,{authorization:"Bearer "+token(session),"x-user-id":A}),key,150),null);
});
test("verified identity rechecks registry, session version and denies anonymous/blocked",async()=>{
 const row={id:A,version:1,role:"customer",blocked:false,anonymous:false,agencyId:"secure-a"};
 const read=async(name,args)=>{assert.equal(name,"read_mock_fixture_identity");assert.deepEqual(args,[A]);return row;};
 assert.deepEqual(await verifiedFixtureActor(req(token(session)),read,key,150),{id:A,role:"customer",blocked:false,agencyId:"secure-a"});
 for(const invalid of [null,{...row,version:2},{...row,id:"other"}])assert.equal(await verifiedFixtureActor(req(token(session)),async()=>invalid,key,150),null);
 for(const invalid of [{...row,blocked:true},{...row,anonymous:true},{...row,blocked:undefined},{...row,role:"admin"}])assert.equal((await verifiedFixtureActor(req(token(session)),async()=>invalid,key,150)).denied,true);
});
test("route gate before database access; no header-based identity or cross-origin writes",async()=>{
 let calls=0;const call=async()=>{calls++;throw Error("should not reach database");};
 const disabled=createSecureFixtureRouter({call,env:()=>({...env,VERCEL_ENV:"preview"})});assert.equal((await disabled(req(token(session)),"generate")).status,404);
 const h=createSecureFixtureRouter({call,env:()=>env});
 assert.equal((await h(req(null,{"x-user-id":A}),"generate")).status,401);
 assert.equal((await h(new Request("https://example.com/api/ai/generate"),"generate")).status,404);
 assert.equal((await h(req(),"unknown")).status,404);
 assert.equal((await h(new Request("http://localhost:3001/api/ai/generate",{method:"POST",headers:{origin:"https://evil.example","content-type":"application/json"},body:"{}"}),"generate")).status,403);
 assert.equal(calls,0);
});

test("canonical Next loopback URL is normalized only to the exact incoming local host",async()=>{
 const now=Math.floor(Date.now()/1000);
 const cookie=FIXTURE_COOKIE+"="+token({...session,iat:now,exp:now+300});
 const calls=[];
 const h=createSecureFixtureRouter({env:()=>env,call:async(name,args)=>{
  calls.push(name);
  if(name==="read_mock_fixture_identity")return {id:A,version:1,role:"customer",blocked:false,anonymous:false,agencyId:null};
  if(name==="record_mock_attempt")return true;
  throw Error("unexpected operation "+name);
 }});
 const post=(host,origin,forwardedHost="evil.example")=>new Request("http://localhost:3001/api/ai/generate",{method:"POST",headers:{host,origin,cookie,"x-forwarded-host":forwardedHost,"content-type":"application/json"},body:JSON.stringify({requestId:"r",tool:"caption",language:"en",topic:"Demo",userId:A})});
 const valid=await h(post("127.0.0.1:3001","http://127.0.0.1:3001"),"generate");
 assert.equal(valid.status,400);assert.equal((await valid.json()).error,"INVALID_INPUT");
 assert.deepEqual(calls,["read_mock_fixture_identity","record_mock_attempt"]);
 calls.length=0;
 assert.equal((await h(post("127.0.0.1:3001","http://localhost:3001"),"generate")).status,403);
 assert.equal((await h(post("evil.example","http://evil.example"),"generate")).status,404);
 assert.equal((await h(post("localhost:3001","https://evil.example","localhost:3001"),"generate")).status,403);
 assert.deepEqual(calls,[]);
});
