import { test, expect } from "./fixtures";

// Read-only browser release gate for the four SEO growth hubs.
// A real Chromium viewport verifies behavior that source-only tests cannot.
const platforms = ["instagram", "facebook", "linkedin", "youtube"] as const;

for (const platform of platforms) {
  const route = `/${platform}-growth-india`;
  for (const width of [390, 1440]) {
    test(`growth hub canonical and layout: ${platform} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      const response = await page.goto(route, { waitUntil: "domcontentloaded" });
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        "href", `https://www.getsocialrush.com${route}`,
      );
      // Validate the rendered head, not just the Next.js metadata source.
      await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
        "content", `https://www.getsocialrush.com${route}`,
      );
      await expect(page.locator(`[data-platform-buyer-decisions="${platform}"]`)).toBeVisible();
      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth,
        body: document.body.scrollWidth,
      }));
      expect(dimensions.document, JSON.stringify(dimensions)).toBeLessThanOrEqual(dimensions.viewport + 1);
      expect(dimensions.body, JSON.stringify(dimensions)).toBeLessThanOrEqual(dimensions.viewport + 1);
    });
  }
}
