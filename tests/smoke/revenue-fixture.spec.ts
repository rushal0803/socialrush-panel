import {test,expect} from "@playwright/test";
test.use({serviceWorkers:"block"});
test("owner revenue dashboard, target calculation, validation and responsive evidence",async({page},testInfo)=>{
 test.skip(process.env.AI_FIXTURE_ONLY!=="1"||process.env.SOCIALRUSH_REVENUE_FIXTURE!=="1","Explicit local owner fixture only");
 const unwanted:string[]=[];
 await page.route("**/*",async route=>{
  const u=new URL(route.request().url());
  if(!["localhost","127.0.0.1"].includes(u.hostname)||u.pathname.startsWith("/api/")){unwanted.push(u.href);await route.abort();return;}await route.continue();
 });
 await page.setViewportSize({width:1440,height:1000});
 const res=await page.goto("/revenue-preview");expect(res?.status()).toBe(200);expect(res?.headers()["x-robots-tag"]).toContain("noindex");
 await expect(page.getByText("SYNTHETIC DATA",{exact:true})).toBeVisible();
 await expect(page.getByTestId("revenue-mrr")).toHaveText("₹2,29,850");
 await expect(page.getByTestId("revenue-arr")).toHaveText("₹27,58,200");
 await expect(page.getByTestId("revenue-cac")).toHaveText("₹2,000");
 await expect(page.getByTestId("revenue-ltv")).toHaveText("₹11,492.5");
 await expect(page.getByTestId("revenue-churn")).toHaveText("10%");
 await expect(page.getByTestId("revenue-conversion")).toHaveText("1.5%");
 await expect(page.getByTestId("revenue-gap")).toContainText("₹7,70,150 remaining");
 await expect(page.getByTestId("revenue-needed-agency")).toHaveText("155");
 await page.getByLabel("Creator accounts",{exact:true}).fill("0");
 await page.getByLabel("Business accounts",{exact:true}).fill("0");
 await page.getByLabel("Agency accounts",{exact:true}).fill("201");
 await expect(page.getByTestId("revenue-scenario")).toHaveText("₹10,04,799");
 await expect(page.getByTestId("revenue-gap")).toContainText("₹0 remaining");
 await expect(page.getByTestId("revenue-needed-agency")).toHaveText("0");
 await page.getByLabel("Agency accounts",{exact:true}).fill("-1");
 await expect(page.getByTestId("revenue-error")).toBeVisible();await expect(page.getByTestId("revenue-scenario")).toHaveCount(0);
 await page.getByRole("button",{name:"Reset sample scenario"}).click();await expect(page.getByTestId("revenue-scenario")).toHaveText("₹2,29,850");
 await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:testInfo.outputPath("revenue-desktop.png"),fullPage:true,animations:"disabled"});
 for(const width of [768,390,320]){
  await page.setViewportSize({width,height:900});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  if(width===390)await page.screenshot({path:testInfo.outputPath("revenue-mobile.png"),fullPage:true,animations:"disabled"});
 }
 await page.getByLabel("Agency accounts",{exact:true}).fill("20");await expect(page.getByTestId("revenue-scenario")).toHaveText("₹2,79,840");
 await page.reload();await expect(page.getByTestId("revenue-scenario")).toHaveText("₹2,29,850");expect(unwanted).toEqual([]);
});
