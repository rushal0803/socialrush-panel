import {test,expect} from "@playwright/test";
import {createHmac} from "node:crypto";
import {psql} from "../sql/ai-local-transport.mjs";
const root="http://127.0.0.1:3001",prefix="/api/ai/";
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const A=id(81),B=id(82),O=id(83),X=id(84),N=id(85),M=id(86),P=id(87);
function token(sub:string,version=1,offset=0){
 const now=Math.floor(Date.now()/1000)+offset;
 const payload=Buffer.from(JSON.stringify({sub,ver:version,aud:"socialrush-local-ai-v1",iat:now,exp:now+300})).toString("base64url");
 return payload+"."+createHmac("sha256",Buffer.from(process.env.SOCIALRUSH_SECURE_FIXTURE_KEY||"","hex")).update(payload).digest("base64url");
}
test("actual Next routes fail closed outside secure local fixture",async({request})=>{
 test.skip(process.env.SOCIALRUSH_SECURE_FIXTURE==="1","Enabled integration uses next test");
 for(const route of ["generate","creator-studio-fixture","growth-copilot-fixture","subscription-fixture","agency-fixture","revenue-fixture"]){
  expect((await request.get(root+prefix+route)).status()).toBe(404);
 }
});
test("actual Next HTTP routes: verified identity, durable replay, tenant and owner isolation",async({request})=>{
 test.skip(process.env.SOCIALRUSH_SECURE_FIXTURE!=="1","Disposable PostgreSQL only");
 const headers=(cookie?:string)=>cookie?{cookie:"sr_ai_fixture_session="+cookie}:{};
 const get=(route:string,cookie?:string)=>request.get(root+prefix+route,{headers:headers(cookie)});
 const post=(route:string,cookie:string,data:object,origin=root)=>request.post(root+prefix+route,{headers:{...headers(cookie),origin,"content-type":"application/json"},data});
 const a=token(A),b=token(B),o=token(O),x=token(X),n=token(N),m=token(M),p=token(P);
 expect((await get("generate")).status()).toBe(401);
 expect((await get("generate",a.slice(0,-3)+"AAA")).status()).toBe(401);
 expect((await get("generate",token(A,1,-1000))).status()).toBe(401);
 expect((await get("generate",x)).status()).toBe(403);
 expect((await get("generate",n)).status()).toBe(403);
 expect((await get("generate",o)).status()).toBe(403);
 expect((await get("revenue-fixture",a)).status()).toBe(403);
 expect((await get("generate",token(id(999)))).status()).toBe(401);
 const input={requestId:"secure-replay",tool:"caption",language:"en",topic:"Synthetic bakery"};
 expect((await post("generate",a,input,"https://evil.example")).status()).toBe(403);
 const forged=await post("generate",a,{...input,userId:B});
 expect(forged.status(),await forged.text()).toBe(400);
 const first=await post("generate",a,input);expect(first.status(),await first.text()).toBe(200);const result=await first.json();expect(result.mock).toBe(true);expect(result.chargedCredits).toBe(1);
 const replay=await post("creator-studio-fixture",a,input);expect(replay.status()).toBe(200);expect(await replay.json()).toEqual(result);
 expect((await post("generate",a,{...input,topic:"Different"})).status()).toBe(409);
 expect((await (await get("generate",a)).json()).balance).toBe(9);
 const other=await (await get("generate",b)).json();expect(other.balance).toBe(10);expect(other.history).toEqual([]);
 const agencies=await (await get("agency-fixture",a)).json();expect(agencies.agency.clients[0].name).toBe("Synthetic client A");
 const others=await (await get("agency-fixture",b)).json();expect(others.agency.clients[0].name).toBe("Synthetic client B");
 expect((await post("agency-fixture",m,{event:{eventId:"no",action:"generateReport",clientId:"fixture-client"},revision:0})).status()).toBe(403);
 expect((await post("agency-fixture",b,{event:{eventId:"cross",action:"generateReport",clientId:"fixture-client"},revision:0})).status()).toBe(400);
 const saved=await post("revenue-fixture",o,{id:"owner-scenario",name:"Synthetic target",counts:{creator:0,business:0,agency:201},revision:0});expect(saved.status()).toBe(200);expect((await saved.json()).revenue.scenarios.length).toBe(1);
 expect((await (await get("revenue-fixture",p)).json()).revenue.scenarios).toEqual([]);
 expect((await get("growth-copilot-fixture",a)).status()).toBe(200);
 expect((await get("subscription-fixture",a)).status()).toBe(200);
 await psql("update socialrush_ai.mock_fixture_identities set session_version=2 where user_id=:'a'::uuid;",[A]);
 expect((await get("generate",a)).status()).toBe(401);
 expect((await get("generate",token(A,2))).status()).toBe(200);
 expect(await psql("select count(*) from socialrush_ai.credit_ledger where user_id=:'a'::uuid and event_key='reserve_secure-replay';",[A])).toBe("1");
});
