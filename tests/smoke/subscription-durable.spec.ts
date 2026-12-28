import {test,expect} from "@playwright/test";
import {psql,fixtureCall} from "../sql/ai-local-transport.mjs";
import {createSubscriptionMockApi} from "../../lib/ai/subscription-mock-api.mjs";
test.use({serviceWorkers:"block"});
test("durable subscription persists and recovers committed renewals and isolates customers",async({page},testInfo)=>{
 test.skip(process.env.AI_FIXTURE_ONLY!=="1"||process.env.SOCIALRUSH_SUBSCRIPTION_DURABLE_FIXTURE!=="1","Explicit durable fixture only");
 const A="00000000-0000-4000-8000-000000000053",B="00000000-0000-4000-8000-000000000054";
 await psql("insert into auth.users values (:'a'::uuid),(:'b'::uuid);",[A,B]);
 let actor=A,blocked=false,drop=false;const unwanted:string[]=[];
 const handle=createSubscriptionMockApi({call:fixtureCall,enabled:()=>true,authorize:async()=>({id:actor,blocked})});
 await page.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());
  if(!["localhost","127.0.0.1"].includes(url.hostname)){unwanted.push(url.href);await route.abort();return;}
  if(url.pathname==="/api/ai/subscription-fixture"){
   const res=await handle(new Request(req.url(),{method:req.method(),headers:await req.allHeaders(),body:req.postData()??undefined}));
   if(drop&&req.method()==="POST"){drop=false;await route.abort();return;}
   await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()});return;
  }
  if(url.pathname.startsWith("/api/")){unwanted.push(url.pathname);await route.abort();return;}await route.continue();
 });
 await page.setViewportSize({width:1440,height:1000});await page.goto("/subscription-preview");
 const plan=page.getByTestId("subscription-plan"),credits=page.getByTestId("subscription-credits");
 await expect(plan).toHaveText("Free");
 await page.getByRole("button",{name:"Caption · 1 credit",exact:true}).click();await expect(credits).toHaveText("9 / 10");
 await page.getByRole("button",{name:"Preview Business checkout"}).click();await page.getByRole("button",{name:"Simulate successful checkout"}).click();await expect(credits).toHaveText("299 / 300");
 await page.getByRole("button",{name:"Growth plan · 10 credits",exact:true}).click();await expect(credits).toHaveText("289 / 300");
 await page.reload();await expect(plan).toHaveText("Business");await expect(credits).toHaveText("289 / 300");
 await page.screenshot({path:testInfo.outputPath("subscription-durable-desktop.png"),fullPage:true,animations:"disabled"});
 for(const width of [768,390,320]){await page.setViewportSize({width,height:900});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);if(width===390)await page.screenshot({path:testInfo.outputPath("subscription-durable-mobile.png"),fullPage:true,animations:"disabled"});}
 drop=true;await page.getByRole("button",{name:"Simulate next month"}).click();
 await expect(credits).toHaveText("300 / 300");await expect(page.getByTestId("subscription-error")).toContainText("Connection interrupted");
 await expect(page.getByRole("button",{name:"Simulate next month"})).toBeEnabled();
 await page.reload();await expect(credits).toHaveText("300 / 300");await expect(page.getByText("Mock period: 2027-02-01 – 2027-03-01",{exact:true})).toBeVisible();
 const count=await psql("select count(*) from socialrush_ai.mock_subscription_events where user_id=:'a'::uuid and input->>'action'='renew';",[A]);expect(count).toBe("1");
 await page.getByRole("button",{name:"Schedule cancellation"}).click();await expect(page.getByText("Cancellation scheduled",{exact:true})).toBeVisible();
 await page.reload();await expect(page.getByText("Cancellation scheduled",{exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Simulate next month"}).click();await expect(plan).toHaveText("Free");await expect(credits).toHaveText("10 / 10");
 actor=B;await page.reload();await expect(plan).toHaveText("Free");await expect(page.getByText("No events yet.",{exact:true})).toBeVisible();
 blocked=true;await page.reload();await expect(page.getByTestId("subscription-error")).toContainText("Saved subscription unavailable");await expect(plan).toHaveCount(0);
 expect(unwanted).toEqual([]);
});
