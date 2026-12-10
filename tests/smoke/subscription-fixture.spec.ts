import {test,expect} from "@playwright/test";
test.use({serviceWorkers:"block"});
test("subscription mock pricing, credits, checkout, renewal, cancellation and responsive evidence",async({page},testInfo)=>{
 test.skip(process.env.SOCIALRUSH_SUBSCRIPTION_FIXTURE!=="1","Explicit localhost fixture only");
 const unwanted:string[]=[];
 await page.route("**/*",async route=>{
  const url=new URL(route.request().url());
  if(!["localhost","127.0.0.1"].includes(url.hostname)||url.pathname.startsWith("/api/")){unwanted.push(url.href);await route.abort();return;}
  await route.continue();
 });
 await page.setViewportSize({width:1440,height:1000});
 const res=await page.goto("/subscription-preview");expect(res?.status()).toBe(200);expect(res?.headers()["x-robots-tag"]).toContain("noindex");
 const plan=page.getByTestId("subscription-plan"),credits=page.getByTestId("subscription-credits");
 await expect(plan).toHaveText("Free");await expect(credits).toHaveText("10 / 10");
 for(const name of ["Creator","Business","Agency"])await expect(page.getByRole("button",{name:"Preview "+name+" checkout"})).toBeEnabled();
 await expect(page.getByRole("button",{name:"Growth plan · 10 credits",exact:true})).toBeDisabled();
 await page.getByRole("button",{name:"Caption · 1 credit",exact:true}).click();await expect(credits).toHaveText("9 / 10");
 await page.getByRole("button",{name:"Preview Creator checkout"}).click();
 await expect(page.getByRole("heading",{name:"Creator mock checkout"})).toBeVisible();
 await page.getByRole("button",{name:"Simulate failed checkout"}).click();await expect(plan).toHaveText("Free");await expect(credits).toHaveText("9 / 10");
 await page.getByRole("button",{name:"Preview Creator checkout"}).click();await page.getByRole("button",{name:"Simulate successful checkout"}).click();await expect(plan).toHaveText("Creator");await expect(credits).toHaveText("149 / 150");
 await page.getByRole("button",{name:"Reel script · 2 credits"}).click();await expect(credits).toHaveText("147 / 150");
 await page.getByRole("button",{name:"Preview Business checkout"}).click();await page.getByRole("button",{name:"Simulate successful checkout"}).click();await expect(plan).toHaveText("Business");await expect(credits).toHaveText("297 / 300");await expect(page.getByTestId("entitlement-growth-copilot")).toHaveText("Included");
 await page.screenshot({path:testInfo.outputPath("subscription-desktop.png"),fullPage:true,animations:"disabled"});
 for(const width of [768,390,320]){
  await page.setViewportSize({width,height:900});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  if(width===390)await page.screenshot({path:testInfo.outputPath("subscription-mobile.png"),fullPage:true,animations:"disabled"});
 }
 await page.getByRole("button",{name:"Simulate next month"}).click();await expect(credits).toHaveText("300 / 300");
 await page.getByRole("button",{name:"Schedule cancellation"}).click();await expect(page.getByText("Cancellation scheduled",{exact:true})).toBeVisible();await expect(plan).toHaveText("Business");
 await page.getByRole("button",{name:"Keep subscription"}).click();await expect(page.getByText("Active fixture",{exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Schedule cancellation"}).click();await page.getByRole("button",{name:"Simulate next month"}).click();await expect(plan).toHaveText("Free");await expect(credits).toHaveText("10 / 10");
 await page.getByRole("button",{name:"Preview Agency checkout"}).click();await page.getByRole("button",{name:"Simulate successful checkout"}).click();await expect(credits).toHaveText("600 / 600");
 await page.getByRole("button",{name:"Simulate failed renewal"}).click();await expect(plan).toHaveText("Free");await expect(page.getByText("Renewal failed · Free fallback",{exact:true})).toBeVisible();
 await expect(page.getByTestId("entitlement-growth-copilot")).toHaveText("Locked");
 await page.reload();await expect(credits).toHaveText("10 / 10");expect(unwanted).toEqual([]);
});
