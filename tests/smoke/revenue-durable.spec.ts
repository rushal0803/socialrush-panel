import {test,expect} from "@playwright/test";
import {fixtureCall,psql} from "../sql/ai-local-transport.mjs";
import {createRevenueMockApi} from "../../lib/ai/revenue-mock-api.mjs";
test.use({serviceWorkers:"block"});
test("durable revenue history, cohort maturity, saved scenario recovery and owner isolation",async({page},testInfo)=>{
 test.skip(process.env.AI_FIXTURE_ONLY!=="1"||process.env.SOCIALRUSH_REVENUE_DURABLE_FIXTURE!=="1","Explicit disposable fixture only");
 const A="00000000-0000-4000-8000-000000000074",B="00000000-0000-4000-8000-000000000075",C="00000000-0000-4000-8000-000000000073";
 let actor=A,role="owner",blocked=false,drop=false;const unwanted:string[]=[];
 const handle=createRevenueMockApi({call:fixtureCall,authorize:async()=>({id:actor,role,blocked}),enabled:()=>true});
 await page.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());
  if(!["localhost","127.0.0.1"].includes(url.hostname)){unwanted.push(url.href);await route.abort();return;}
  if(url.pathname==="/api/ai/revenue-fixture"){
   const res=await handle(new Request(req.url(),{method:req.method(),headers:await req.allHeaders(),body:req.postData()??undefined}));
   if(drop&&req.method()==="POST"){drop=false;await route.abort();return;}
   await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()});return;
  }
  if(url.pathname.startsWith("/api/")){unwanted.push(url.pathname);await route.abort();return;}await route.continue();
 });
 await page.setViewportSize({width:1440,height:1000});await page.goto("/revenue-preview");
 await expect(page.getByTestId("revenue-mrr")).toHaveText("₹2,29,850");
 await expect(page.getByTestId("cohort-2027-01")).toHaveText("80%");
 await expect(page.getByTestId("cohort-2027-02")).toHaveText("75%");
 await expect(page.getByTestId("cohort-2027-03")).toHaveText("Not mature");
 await page.getByLabel("Report month").selectOption("2027-01");await expect(page.getByTestId("revenue-mrr")).toHaveText("₹1,83,880");
 await page.getByLabel("Report month").selectOption("2027-03");
 await page.getByLabel("Creator accounts",{exact:true}).fill("0");await page.getByLabel("Business accounts",{exact:true}).fill("0");await page.getByLabel("Agency accounts",{exact:true}).fill("201");
 await page.getByLabel("Scenario name").fill("Agency target");drop=true;await page.getByRole("button",{name:"Save scenario",exact:true}).click();
 await expect(page.getByTestId("revenue-saved-count")).toHaveText("1 saved scenarios");await expect(page.getByTestId("revenue-save-error")).toContainText("Connection interrupted");
 await page.reload();await expect(page.getByTestId("revenue-saved-count")).toHaveText("1 saved scenarios");await page.getByRole("button",{name:"Load Agency target"}).click();await expect(page.getByTestId("revenue-scenario")).toHaveText("₹10,04,799");
 await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:testInfo.outputPath("revenue-durable-desktop.png"),fullPage:true,animations:"disabled"});
 for(const width of [768,390,320]){await page.setViewportSize({width,height:900});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);if(width===390)await page.screenshot({path:testInfo.outputPath("revenue-durable-mobile.png"),fullPage:true,animations:"disabled"});}
 actor=B;await page.reload();await expect(page.getByTestId("revenue-saved-count")).toHaveText("0 saved scenarios");
 actor=C;await page.reload();await expect(page.getByTestId("revenue-save-error")).toContainText("Saved revenue unavailable");await expect(page.getByTestId("revenue-mrr")).toHaveCount(0);
 actor=A;role="manager";await page.reload();await expect(page.getByTestId("revenue-save-error")).toContainText("Saved revenue unavailable");
 role="owner";blocked=true;await page.reload();await expect(page.getByTestId("revenue-save-error")).toContainText("Saved revenue unavailable");
 expect(await psql("select count(*) from socialrush_ai.mock_revenue_scenarios where user_id=:'a'::uuid;",[A])).toBe("1");expect(unwanted).toEqual([]);
});
