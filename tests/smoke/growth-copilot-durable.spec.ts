import {test,expect} from "@playwright/test";
import {psql,fixtureCall} from "../sql/ai-local-transport.mjs";
import {createGrowthMockApi} from "../../lib/ai/growth-mock-api.mjs";
test.use({serviceWorkers:"block"});
test("durable Growth Copilot saves plan and tasks after reload; isolates identities",async({page},testInfo)=>{
 test.skip(process.env.AI_FIXTURE_ONLY!=="1"||process.env.SOCIALRUSH_GROWTH_COPILOT_DURABLE_FIXTURE!=="1","Isolated durable fixture only");
 const A="00000000-0000-4000-8000-000000000043",B="00000000-0000-4000-8000-000000000044";
 await psql("insert into auth.users values (:'a'::uuid),(:'b'::uuid);",[A,B]);
 let actor=A,blocked=false,drop=false;const unwanted:string[]=[];
 const handle=createGrowthMockApi({call:fixtureCall,enabled:()=>true,authorize:async()=>({id:actor,blocked})});
 await page.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());
  if(!["localhost","127.0.0.1"].includes(url.hostname)){unwanted.push(url.href);await route.abort();return;}
  if(url.pathname==="/api/ai/growth-copilot-fixture"){
   const res=await handle(new Request(req.url(),{method:req.method(),headers:await req.allHeaders(),body:req.postData()??undefined}));
   if(drop&&req.method()==="POST"){drop=false;await route.abort();return;}
   await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()});return;
  }
  if(url.pathname.startsWith("/api/")){unwanted.push(url.pathname);await route.abort();return;}await route.continue();
 });
 await page.setViewportSize({width:1440,height:1000});
 await page.goto("/growth-copilot-preview");
 await expect(page.getByRole("button",{name:"Build my mock growth plan"})).toBeEnabled();
 await expect(page.getByRole("button",{name:"Mark day 1 complete"})).toBeDisabled();
 await page.getByLabel("Business or content niche").fill("Bicycle repair");
 await page.getByLabel("Platform",{exact:true}).selectOption("LinkedIn");
 await page.getByLabel("Primary goal").selectOption("Audience growth");
 await page.getByRole("button",{name:"Build my mock growth plan"}).click();
 await expect(page.getByText("Mock growth plan saved.",{exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Mark day 1 complete"}).click();
 await expect(page.getByTestId("growth-progress")).toHaveText("1 / 30");
 drop=true;await page.getByRole("button",{name:"Mark day 2 complete"}).click();
 await expect(page.getByTestId("growth-progress")).toHaveText("2 / 30");
 await expect(page.getByRole("button",{name:"Build my mock growth plan"})).toBeEnabled();
 await page.reload();
 await expect(page.getByTestId("growth-progress")).toHaveText("2 / 30");
 await expect(page.getByLabel("Business or content niche")).toHaveValue("Bicycle repair");
 await expect(page.getByTestId("growth-roadmap")).toContainText("Bicycle repair");
 await page.screenshot({path:testInfo.outputPath("growth-durable-desktop.png"),fullPage:true,animations:"disabled"});
 for(const width of [768,390,320]){await page.setViewportSize({width,height:900});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);await expect.poll(()=>page.getByTestId("growth-day").first().locator("strong").evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);return r.getClientRects().length===1;})).toBe(true);if(width===390)await page.screenshot({path:testInfo.outputPath("growth-durable-mobile.png"),fullPage:true,animations:"disabled"});}
 drop=true;await page.getByLabel("Business or content niche").fill("Bookshop");await page.getByRole("button",{name:"Build my mock growth plan"}).click();
 await expect(page.getByTestId("growth-error")).toContainText("Connection interrupted");
 await expect(page.getByLabel("Business or content niche")).toHaveValue("Bookshop");
 await expect(page.getByTestId("growth-progress")).toHaveText("0 / 30");
 await expect(page.getByTestId("growth-roadmap")).toContainText("Bookshop");
 await expect(page.getByRole("button",{name:"Build my mock growth plan"})).toBeEnabled();
 { const count=await psql("select count(*) from socialrush_ai.growth_plans where user_id=:\'a\'::uuid;",[A]);expect(count).toBe("2"); }
 actor=B;await page.reload();await expect(page.getByRole("button",{name:"Build my mock growth plan"})).toBeEnabled();await expect(page.getByTestId("growth-progress")).toHaveText("0 / 30");await expect(page.getByLabel("Business or content niche")).toHaveValue("Local bakery");
 blocked=true;await page.reload();await expect(page.getByTestId("growth-error")).toContainText("Saved workspace unavailable");await expect(page.getByRole("button",{name:"Build my mock growth plan"})).toBeDisabled();
 expect(unwanted).toEqual([]);
});
