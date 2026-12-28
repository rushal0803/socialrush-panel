import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SERVICE_PRICES, calculateServiceTotal } from "../../lib/service-pricing.ts";
import { getServiceById } from "../../lib/smm-service-catalog.ts";
import { searchDemandPriceGuideArticles } from "../../components/marketing/blog/searchDemandPriceGuides.ts";
import { articleSlugs } from "../../components/marketing/blog/blogData.ts";
import {
  buildPricingAuthorityEntries,
  pricingAuthorityDefinitions,
} from "../../lib/seo/pricing-authority.ts";

test("pricing authority definitions keep one canonical service target per platform card", () => {
  const servicePaths = pricingAuthorityDefinitions.map((item) => item.servicePath);
  assert.equal(new Set(servicePaths).size, servicePaths.length);
  assert.equal(pricingAuthorityDefinitions.length, 7);
  for (const item of pricingAuthorityDefinitions) {
    assert.match(item.servicePath, /^\//);
    assert.equal(item.servicePath.includes("?"), false);
  }
});

test("pricing authority guide links resolve to published search-demand guides", () => {
  const published = new Set(articleSlugs);
  const guides = pricingAuthorityDefinitions.flatMap((item) => item.guidePath ? [item.guidePath] : []);
  assert.equal(guides.length, 6);
  for (const href of guides) {
    assert.match(href, /^\/blog\//);
    assert.ok(published.has(href.replace("/blog/", "")), `${href} must be a published article`);
  }
});

test("pricing authority entries calculate 1K and 5K planning totals from the supplied rate", () => {
  const entries = buildPricingAuthorityEntries([
    { code: "instagram-followers", pricePer1000: 799 },
    { code: "youtube-subscribers", pricePer1000: 3999 },
    { code: "x-followers", pricePer1000: 1499 },
  ]);
  const instagram = entries.find((item) => item.code === "instagram-followers");
  const youtube = entries.find((item) => item.code === "youtube-subscribers");
  const tiktok = entries.find((item) => item.code === "tiktok-followers");
  assert.deepEqual(instagram?.planning, [
    { quantity: 1000, total: 799 },
    { quantity: 5000, total: 3995 },
  ]);
  assert.deepEqual(youtube?.planning, [
    { quantity: 1000, total: 3999 },
    { quantity: 5000, total: 19995 },
  ]);
  assert.equal(tiktok?.pricePer1000, null);
  assert.deepEqual(tiktok?.planning, []);
});

test("pricing page exposes the authority hub and structured item list", () => {
  const source = readFileSync(new URL("../../app/pricing/page.tsx", import.meta.url), "utf8");
  assert.match(source, /<PricingAuthorityHub serviceCatalog=\{serviceCatalog\}/);
  assert.match(source, /"@type": "ItemList"/);
  assert.match(source, /monthly social media management pricing/i);
});


test("December 23 service rate changes propagate to catalog, calculators, SEO guide and live checkout", () => {
  for (const [code, rate] of [["youtube-views", 499], ["x-followers", 3999]] as const) {
    assert.equal(SERVICE_PRICES[code], rate);
    assert.equal(getServiceById(code)?.pricePer1000, rate);
    for (const quantity of [100, 1000, 5000, 10000]) {
      assert.equal(calculateServiceTotal(code, quantity), quantity * rate / 1000);
    }
  }
  assert.equal(SERVICE_PRICES["twitter-crypto-followers"], 4999);
  const guide = searchDemandPriceGuideArticles.find((article) => article.slug === "twitter-followers-price-in-india");
  assert.match(guide?.intro ?? "", /₹3,999/);
  assert.match(guide?.intro ?? "", /₹19,995/);
  assert.match(guide?.intro ?? "", /₹39,990/);
  const checkout = readFileSync("app/api/checkout/intent/route.ts", "utf8");
  const liveCodes = checkout.match(/const liveCatalogServiceCodes = new Set<ServiceCode>\(\[([^\]]+)\]\)/)?.[1] ?? "";
  assert.match(liveCodes, /"youtube-views"/);
  assert.match(liveCodes, /"x-followers"/);
  assert.match(checkout, /requestedQuantity \* Number\(matchedService\.rate\)/);
  const order = readFileSync("app/dashboard/new-order/page.tsx", "utf8");
  assert.match(order, /const clientLiveServiceDefinitions = \[\s*\{ code: "youtube-views"/);
});


test("LinkedIn Likes uses INR 3999 per 1K and live checkout rates without changing USA Post Likes", () => {
  assert.equal(SERVICE_PRICES["linkedin-likes"], 3999);
  assert.equal(getServiceById("linkedin-likes")?.pricePer1000, 3999);
  for (const [quantity, total] of [[100, 399.9], [1000, 3999], [5000, 19995], [10000, 39990]]) {
    assert.equal(calculateServiceTotal("linkedin-likes", quantity), total);
  }
  assert.equal(SERVICE_PRICES["linkedin-usa-post-likes"], 4999);
  const checkout = readFileSync("app/api/checkout/intent/route.ts", "utf8");
  const liveCodes = checkout.match(/const liveCatalogServiceCodes = new Set<ServiceCode>\(\[([^\]]+)\]\)/)?.[1] ?? "";
  assert.match(liveCodes, /"linkedin-likes"/);
  const order = readFileSync("app/dashboard/new-order/page.tsx", "utf8");
  assert.match(order, /code: "linkedin-likes", name: "LinkedIn Likes", platform: "linkedin"/);
});
