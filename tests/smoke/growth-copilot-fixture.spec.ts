import {test,expect} from "@playwright/test";
test.use({serviceWorkers:"block"});
test("Growth Copilot personalized mock plan, all 30 days, task state and responsive evidence",async({page},testInfo)=>{
 test.skip(process.env.SOCIALRUSH_GROWTH_COPILOT_FIXTURE!=="1","Explicit local fixture only");
 const unwanted:string[]=[];
 await page.route("**/*",async route=>{
  const url=new URL(route.request().url());
  if(!["localhost","127.0.0.1"].includes(url.hostname)||url.pathname.startsWith("/api/")){unwanted.push(url.pathname);await route.abort();return;}
  await route.continue();
 });
 await page.setViewportSize({width:1440,height:1000});
 const response=await page.goto("/growth-copilot-preview");expect(response?.status()).toBe(200);expect(response?.headers()["x-robots-tag"]).toContain("noindex");
 await expect(page.getByRole("heading",{name:"Grow with a plan. Build real connections."})).toBeVisible();
 await expect(page.getByTestId("growth-score")).toHaveText("33%");
 await page.getByLabel("Platform",{exact:true}).selectOption("LinkedIn");
 await page.getByLabel("Business or content niche").fill("Bicycle repair");
 await page.getByLabel("Primary goal").selectOption("Audience growth");
 await page.getByLabel("Clear bio / value proposition").check();
 await page.getByRole("button",{name:"Build my mock growth plan"}).click();
 await expect(page.getByTestId("growth-score")).toHaveText("50%");
 await expect(page.getByRole("heading",{name:"Audience growth strategy"})).toBeVisible();
 await expect(page.getByText("Reach and profile visits",{exact:true})).toBeVisible();
 await expect(page.getByTestId("growth-roadmap").locator("li")).toHaveCount(7);
 await expect(page.getByTestId("growth-roadmap")).toContainText("Bicycle repair");
 await page.getByRole("button",{name:"Mark day 1 complete"}).click();
 await expect(page.getByTestId("growth-progress")).toHaveText("1 / 30");
 await expect(page.getByRole("checkbox",{name:"Complete day 1",exact:true})).toBeChecked();
 await page.getByRole("checkbox",{name:"Complete day 1",exact:true}).uncheck();
 await expect(page.getByTestId("growth-progress")).toHaveText("0 / 30");
 await page.screenshot({path:testInfo.outputPath("growth-copilot-desktop.png"),fullPage:true,animations:"disabled"});
 for(const [label,count] of [["Days 1–7",7],["Days 8–14",7],["Days 15–21",7],["Days 22–30",9]] as const){
  await page.getByRole("button",{name:label,exact:true}).click();
  await expect(page.getByTestId("growth-roadmap").locator("li")).toHaveCount(count);
  for(const box of await page.getByTestId("growth-roadmap").getByRole("checkbox").all())await box.check();
 }
 await expect(page.getByTestId("growth-progress")).toHaveText("30 / 30");
 await expect(page.getByText("All 30 tasks completed.",{exact:false})).toBeVisible();
 for(const width of [768,390,320]){
  await page.setViewportSize({width,height:900});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  if(width===390)await page.screenshot({path:testInfo.outputPath("growth-copilot-mobile.png"),fullPage:true,animations:"disabled"});
 }
 await page.reload();await expect(page.getByTestId("growth-progress")).toHaveText("0 / 30");
 expect(unwanted).toEqual([]);
});
