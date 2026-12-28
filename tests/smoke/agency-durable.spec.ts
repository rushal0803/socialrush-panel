import {test,expect} from "@playwright/test";
import {fixtureCall,psql} from "../sql/ai-local-transport.mjs";
import {createAgencyMockApi} from "../../lib/ai/agency-mock-api.mjs";
test.use({serviceWorkers:"block"});
test("durable agency client and report persistence, lost response and tenant isolation",async({page},testInfo)=>{
 test.skip(process.env.AI_FIXTURE_ONLY!=="1"||process.env.SOCIALRUSH_AGENCY_DURABLE_FIXTURE!=="1","Isolated durable fixture only");
 const A="00000000-0000-4000-8000-000000000066",M="00000000-0000-4000-8000-000000000067",B="00000000-0000-4000-8000-000000000068";
 let actor=A,agencyId="browser-agency",blocked=false,drop=false;const unwanted:string[]=[];
 const handle=createAgencyMockApi({call:fixtureCall,authorize:async()=>({id:actor,agencyId,blocked}),enabled:()=>true});
 await page.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());
  if(!["localhost","127.0.0.1"].includes(url.hostname)){unwanted.push(url.href);await route.abort();return;}
  if(url.pathname==="/api/ai/agency-fixture"){
   const res=await handle(new Request(req.url(),{method:req.method(),headers:await req.allHeaders(),body:req.postData()??undefined}));
   if(drop&&req.method()==="POST"){drop=false;await route.abort();return;}
   await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()});return;
  }
  if(url.pathname.startsWith("/api/")){unwanted.push(url.pathname);await route.abort();return;}await route.continue();
 });
 await page.setViewportSize({width:1440,height:1000});await page.goto("/agency-preview");
 const credits=page.getByTestId("agency-credits"),count=page.getByTestId("agency-client-count");
 await expect(count).toHaveText("3");await expect(credits).toHaveText("600 / 600");
 await expect(page.getByLabel("Synthetic team identity")).toHaveCount(0);
 await page.getByLabel("Synthetic client name").fill("Demo Bookshop");await page.getByLabel("Growth objective").fill("Inquiries");
 await page.getByRole("button",{name:"Add demo client"}).click();await expect(count).toHaveText("4");
 await page.getByRole("button",{name:"View Maple Bakery report"}).click();
 drop=true;await page.getByRole("button",{name:"Save mock report · 5 credits"}).click();await expect(credits).toHaveText("595 / 600");
 await expect(page.getByTestId("agency-error")).toContainText("Connection interrupted");
 await expect(page.getByTestId("agency-report-count")).toHaveText("1 saved reports");
 await page.reload();await expect(count).toHaveText("4");await expect(credits).toHaveText("595 / 600");await expect(page.getByTestId("agency-report-count")).toHaveText("1 saved reports");
 await page.getByRole("button",{name:"View Maple Bakery report"}).click();
 await page.screenshot({path:testInfo.outputPath("agency-durable-desktop.png"),fullPage:true,animations:"disabled"});
 for(const width of [768,390,320]){await page.setViewportSize({width,height:900});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);if(width===390)await page.screenshot({path:testInfo.outputPath("agency-durable-mobile.png"),fullPage:true,animations:"disabled"});}
 await page.getByLabel("Demo Manager role").selectOption("analyst");await expect(page.getByTestId("agency-notice")).toContainText("Mock event saved.");
 actor=M;await page.reload();await expect(page.getByTestId("agency-role")).toHaveText("analyst");await expect(page.getByRole("button",{name:"Add demo client"})).toBeDisabled();
 await expect(page.getByRole("button",{name:"Save mock report · 5 credits"})).toBeDisabled();
 actor=B;agencyId="browser-other";await page.reload();await expect(count).toHaveText("0");await expect(credits).toHaveText("600 / 600");await expect(page.getByTestId("agency-report-count")).toHaveText("0 saved reports");
 agencyId="browser-agency";await page.reload();await expect(page.getByTestId("agency-error")).toContainText("Saved agency unavailable");await expect(count).toHaveCount(0);
 blocked=true;agencyId="browser-other";await page.reload();await expect(page.getByTestId("agency-error")).toContainText("Saved agency unavailable");
 expect(await psql("select count(*) from socialrush_ai.mock_agency_reports where agency_id='browser-agency';")).toBe("1");
 expect(unwanted).toEqual([]);
});
