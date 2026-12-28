import {test,expect} from "@playwright/test";
test.use({serviceWorkers:"block"});
test("Agency Pro synthetic portfolio, report credits, roles and responsive evidence",async({page},testInfo)=>{
 test.skip(process.env.SOCIALRUSH_AGENCY_FIXTURE!=="1","Explicit local fixture only");
 const unwanted:string[]=[];
 await page.route("**/*",async route=>{
  const u=new URL(route.request().url());
  if(!["localhost","127.0.0.1"].includes(u.hostname)||u.pathname.startsWith("/api/")){unwanted.push(u.href);await route.abort();return;}await route.continue();
 });
 await page.setViewportSize({width:1440,height:1000});
 const res=await page.goto("/agency-preview");expect(res?.status()).toBe(200);expect(res?.headers()["x-robots-tag"]).toContain("noindex");
 await expect(page.getByTestId("agency-client-count")).toHaveText("3");
 await expect(page.getByTestId("agency-credits")).toHaveText("600 / 600");
 await expect(page.getByRole("heading",{name:"Maple Bakery — growth report"})).toBeVisible();
 await page.getByRole("button",{name:"Save mock report · 5 credits"}).click();await expect(page.getByTestId("agency-credits")).toHaveText("595 / 600");
 await page.getByLabel("Synthetic client name").fill("Demo Bookshop");
 await page.getByLabel("Growth objective").fill("Qualified inquiries");
 await page.getByRole("button",{name:"Add demo client"}).click();await expect(page.getByTestId("agency-client-count")).toHaveText("4");
 await expect(page.getByRole("heading",{name:"Demo Bookshop — growth report"})).toBeVisible();
 await page.getByRole("button",{name:"Archive Demo Bookshop"}).click();await expect(page.getByTestId("agency-client-count")).toHaveText("3");
 await expect(page.getByRole("button",{name:"Save mock report · 5 credits"})).toBeDisabled();
 await page.getByRole("button",{name:"Restore Demo Bookshop"}).click();await expect(page.getByTestId("agency-client-count")).toHaveText("4");
 await page.getByLabel("Synthetic team identity").selectOption("analyst");await expect(page.getByTestId("agency-role")).toHaveText("analyst");
 await expect(page.getByRole("button",{name:"Add demo client"})).toBeDisabled();await expect(page.getByRole("button",{name:"Save mock report · 5 credits"})).toBeDisabled();
 await expect(page.getByLabel("Demo Manager role")).toBeDisabled();
 await page.getByLabel("Synthetic team identity").selectOption("manager");await expect(page.getByRole("button",{name:"Add demo client"})).toBeEnabled();
 await expect(page.getByLabel("Demo Analyst role")).toBeDisabled();
 await page.getByLabel("Synthetic team identity").selectOption("owner");await page.getByLabel("Demo Manager role").selectOption("analyst");
 await page.getByLabel("Synthetic team identity").selectOption("manager");await expect(page.getByTestId("agency-role")).toHaveText("analyst");
 await expect(page.getByRole("button",{name:"Add demo client"})).toBeDisabled();
 await page.getByLabel("Synthetic team identity").selectOption("owner");await page.getByRole("button",{name:"View Maple Bakery report"}).click();
 await page.screenshot({path:testInfo.outputPath("agency-desktop.png"),fullPage:true,animations:"disabled"});
 for(const width of [768,390,320]){await page.setViewportSize({width,height:900});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);if(width===390)await page.screenshot({path:testInfo.outputPath("agency-mobile.png"),fullPage:true,animations:"disabled"});}
 await page.reload();await expect(page.getByTestId("agency-client-count")).toHaveText("3");await expect(page.getByTestId("agency-credits")).toHaveText("600 / 600");expect(unwanted).toEqual([]);
});
