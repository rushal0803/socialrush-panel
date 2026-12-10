import { test, expect } from "@playwright/test";
test("Creator Studio fixture: responsive tools, credits and history without API calls",async({page})=>{
 test.skip(process.env.SOCIALRUSH_CREATOR_STUDIO_FIXTURE!=="1","Explicit isolated fixture only");
 const requests:string[]=[];
 await page.route("**/*",async route=>{
  const url=new URL(route.request().url());
  if(url.pathname.startsWith("/api/")||!["localhost","127.0.0.1"].includes(url.hostname)){
   requests.push(url.pathname);await route.abort();return;
  }
  await route.continue();
 });
 await page.setViewportSize({width:1440,height:1000});
 await page.goto("/creator-studio-preview");
 await expect(page.getByRole("heading",{name:"Create content. Find your next idea."})).toBeVisible();
 await expect(page.getByTestId("studio-balance")).toHaveText("10 / 10");
 await page.getByLabel("Topic or business").fill("Local bakery");
 await page.getByRole("button",{name:"Generate mock content · 1 credit",exact:true}).click();
 await expect(page.getByTestId("studio-balance")).toHaveText("9 / 10");
 await expect(page.getByTestId("studio-output")).toContainText("Local bakery");
 const nav=page.getByRole("navigation",{name:"Creator tools"});
 await nav.getByRole("button",{name:"Bio Generator"}).click();
 await page.getByRole("button",{name:"Generate mock content · 1 credit",exact:true}).click();
 await nav.getByRole("button",{name:"Reel Script Generator"}).click();
 await page.getByRole("button",{name:"Generate mock content · 2 credits",exact:true}).click();
 await nav.getByRole("button",{name:"Content Calendar"}).click();
 await page.getByRole("button",{name:"Generate mock content · 5 credits",exact:true}).click();
 await expect(page.getByTestId("studio-balance")).toHaveText("1 / 10");
 await expect(page.getByRole("button",{name:"Generate mock content · 5 credits",exact:true})).toBeDisabled();
 await expect(page.locator("#generation-history li")).toHaveCount(4);
 await page.locator("#generation-history li").last().getByRole("button",{name:"View draft"}).click();
 await expect(page.getByTestId("studio-output")).toContainText("Discover Local bakery");
 for(const width of [1440,768,390,320]){
  await page.setViewportSize({width,height:900});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await expect(page.getByLabel("Topic or business")).toBeVisible();
 }
 await page.getByRole("button",{name:"Reset demo"}).click();
 await expect(page.getByTestId("studio-balance")).toHaveText("10 / 10");
 await expect(page.locator("#generation-history li")).toHaveCount(0);
 expect(requests).toEqual([]);
});
