import { test, expect } from "./fixtures";
import { getPhase12Editorial } from "../../lib/seo/phase12-editorial";

// Cover every changed shared renderer that is independent of authenticated or
// live provider state; existing smoke tests verify planner interaction and checkout.
const routes = [
  "/services", "/services/linkedin", "/services/telegram", "/services/twitter-likes",
  "/services/telegram-post-views", "/services/telegram-post-reactions", "/services/telegram-poll-votes",
  "/services/twitter-views", "/services/twitter-retweets", "/services/twitter-crypto-followers",
  "/services/twitter-crypto-likes", "/services/twitter-crypto-retweets", "/services/twitter-crypto-custom-comments",
  "/about", "/press", "/compare", "/creator-growth",
  "/us/buy-linkedin-followers", "/ca/buy-youtube-views", "/ae/buy-instagram-followers",
  "/blog/is-it-safe-to-buy-youtube-subscribers", "/blog/linkedin-followers-price-in-india",
  "/tools/social-media-growth-planner",
];
for (const path of routes) {
  test("editorial recovery and canonical " + path, async ({ page, baseURL }) => {
    // This test is strictly isolated; never exercise these paths on a hosted site.
    expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
    await page.setViewportSize({ width: 390, height: 844 });
    const response = await page.goto(path, { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveCount(1);
    expect(new URL((await canonical.getAttribute("href"))!).pathname).toBe(path);
    const section = page.locator('[data-phase12-editorial="' + path + '"]');
    await expect(section).toHaveCount(1);
    await expect(section.getByRole("heading", { level: 2 })).toBeVisible();
    const expected = getPhase12Editorial(path)!;
    await expect(section.getByRole("heading", { name: expected.title })).toBeVisible();
    for (const { href, label } of expected.links) {
      const anchor = section.getByRole("link", { name: label, exact: true });
      await expect(anchor).toBeVisible();
      await expect(anchor).toHaveAttribute("href", href);
    }
    const bounds = await section.evaluate(node => ({ scroll: node.scrollWidth, client: node.clientWidth }));
    expect(bounds.scroll).toBeLessThanOrEqual(bounds.client + 1);
  });
}
