import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { adapter,psql } from "../sql/ai-local-transport.mjs";
import { createDurableMockApi,recoverMockBatch } from "../../lib/ai/durable-mock-api.mjs";
import { generateStudio,initialStudio } from "../../lib/ai/creator-studio-fixture.mjs";

test.use({serviceWorkers:"block"});
test("durable Creator Studio browser: success, refund, reload, isolation and screenshots",async({page})=>{
 test.skip(process.env.AI_FIXTURE_ONLY!=="1"||process.env.SOCIALRUSH_CREATOR_STUDIO_DURABLE_FIXTURE!=="1","Explicit local durable fixture only");
 test.setTimeout(90000);
 const A="00000000-0000-4000-8000-000000000031",B="00000000-0000-4000-8000-000000000032";
 await psql("insert into auth.users values (:'a'::uuid),(:'b'::uuid); select socialrush_ai.apply_credit_event(:'a'::uuid,'studio-seed','grant',10); select socialrush_ai.apply_credit_event(:'b'::uuid,'studio-seed','grant',10);",[A,B]);
 let actor=A,blocked=false,fail=false,dropResponse=false;
 const unwanted:string[]=[];
 const handle=createDurableMockApi({adapter:adapter(),enabled:()=>true,authorize:async()=>({id:actor,blocked}),provider:async input=>{
  await new Promise(resolve=>setTimeout(resolve,600));
  if(fail)throw Error("MOCK_FAILURE");
  const language=({en:"English",hi:"Hindi",hinglish:"Hinglish"} as Record<string,string>)[input.language];
  const draft=generateStudio(initialStudio(),input.tool,input.topic,language);
  return {mock:true,providerCostPaise:0,content:"[MOCK ONLY]\n"+draft.output.split("\n").slice(1).join("\n")};
 }});
 await page.route("**/*",async route=>{
  const request=route.request(),url=new URL(request.url());
  if(!["localhost","127.0.0.1"].includes(url.hostname)){unwanted.push(url.href);await route.abort();return;}
  if(url.pathname==="/api/ai/creator-studio-fixture"){
   const response=await handle(new Request(request.url(),{method:request.method(),headers:await request.allHeaders(),body:request.postData()??undefined}));
   if(dropResponse&&request.method()==="POST"){dropResponse=false;await route.abort();return;}
   await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});return;
  }
  if(url.pathname.startsWith("/api/")){unwanted.push(url.pathname);await route.abort();return;}
  await route.continue();
 });
 mkdirSync("artifacts/creator-studio",{recursive:true});
 await page.setViewportSize({width:1440,height:1000});
 await page.goto("/creator-studio-preview");
 await expect(page.getByTestId("studio-balance")).toHaveText("10 / 10");
 await page.getByLabel("Topic or business").fill("Local bakery");
 await page.getByRole("button",{name:"Generate mock content · 1 credit",exact:true}).click();
 await expect(page.getByTestId("studio-loading")).toBeVisible();
 await expect(page.getByRole("button",{name:"Working…"})).toBeDisabled();
 await expect(page.getByTestId("studio-notice")).toHaveText("Draft saved.");
 await expect(page.getByTestId("studio-balance")).toHaveText("9 / 10");
 await expect(page.getByTestId("studio-output")).toContainText("Discover Local bakery");
 await expect(page.locator("#generation-history li")).toHaveCount(1);
 await page.screenshot({path:"artifacts/creator-studio/desktop-1440.png",fullPage:true,animations:"disabled"});
 for(const width of [768,390,320]){
  await page.setViewportSize({width,height:900});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await expect(page.getByLabel("Topic or business")).toBeVisible();
  if(width===390)await page.screenshot({path:"artifacts/creator-studio/mobile-390.png",fullPage:true,animations:"disabled"});
 }
 fail=true;
 await page.getByRole("navigation",{name:"Creator tools"}).getByRole("button",{name:"Reel Script Generator"}).click();
 await page.getByRole("button",{name:"Generate mock content · 2 credits",exact:true}).click();
 await expect(page.getByTestId("studio-notice")).toContainText("2 credit(s) refunded");
 await expect(page.getByTestId("studio-balance")).toHaveText("9 / 10");
 await expect(page.locator("#generation-history li")).toHaveCount(2);
 await expect(page.getByText("Refunded · Mock failure")).toBeVisible();
 await expect(page.getByTestId("studio-output")).not.toContainText("Discover Local bakery");
 await expect(page.getByRole("button",{name:"Copy draft"})).toBeDisabled();
 await page.setViewportSize({width:390,height:900});
 await page.screenshot({path:"artifacts/creator-studio/mobile-refund.png",fullPage:true,animations:"disabled"});
 await page.reload();
 await expect(page.getByTestId("studio-balance")).toHaveText("9 / 10");
 await expect(page.locator("#generation-history li")).toHaveCount(2);
 // Simulate a committed success whose response is lost in transit.
 fail=false;dropResponse=true;
 await page.getByLabel("Topic or business").fill("Interrupted response");
 await page.getByRole("button",{name:"Generate mock content · 1 credit",exact:true}).click();
 await expect(page.getByTestId("studio-notice")).toContainText("Connection interrupted");
 await expect(page.getByTestId("studio-balance")).toHaveText("8 / 10");
 await expect(page.locator("#generation-history li")).toHaveCount(3);
 await page.reload();
 await expect(page.getByTestId("studio-balance")).toHaveText("8 / 10");
 await expect(page.locator("#generation-history li")).toHaveCount(3);
 await page.locator("#generation-history li").first().getByRole("button",{name:"View draft"}).click();
 await expect(page.getByTestId("studio-output")).toContainText("Interrupted response");
 // A worker disappears after reserving, before finalization. Reload reads
 // persisted status without storing a prompt or claiming another job.
 const db=adapter();
 await db.reserve(A,{requestId:"orphan-browser",tool:"reel-script",language:"en",topic:"Orphan"});
 await page.reload();
 await expect(page.getByTestId("studio-balance")).toHaveText("6 / 10");
 await expect(page.getByTestId("studio-recovery")).toBeVisible();
 await page.getByLabel("Topic or business").fill("Do not charge twice");
 await expect(page.getByRole("button",{name:"Generate mock content · 1 credit",exact:true})).toBeDisabled();
 await psql("update socialrush_ai.generation_reservations set expires_at=clock_timestamp()-interval '1 second' where user_id=:'a'::uuid and request_id='orphan-browser';",[A]);
 await recoverMockBatch(db,100);
 await page.getByRole("button",{name:"Refresh history"}).click();
 await expect(page.getByTestId("studio-balance")).toHaveText("8 / 10");
 await expect(page.getByTestId("studio-recovery")).toHaveCount(0);
 await expect(page.getByRole("button",{name:"Generate mock content · 1 credit",exact:true})).toBeEnabled();
 await expect(page.getByText("Refunded · Mock failure")).toHaveCount(2);
 actor=B;
 await page.reload();
 await expect(page.getByTestId("studio-balance")).toHaveText("10 / 10");
 await expect(page.locator("#generation-history li")).toHaveCount(0);
 blocked=true;
 await page.reload();
 await expect(page.getByTestId("studio-notice")).toContainText("Unable to load demo credits");
 await expect(page.getByTestId("studio-balance")).toHaveText("— / 10");
 expect(unwanted).toEqual([]);
});
