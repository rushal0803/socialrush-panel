import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { test } from "node:test";
import { commercialCanonicalRedirects } from "../../lib/seo/query-ownership.ts";

const read = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const footer = read("components/marketing/MarketingFooter.tsx");
const sitemap = read("app/sitemap.xml/route.ts");
const robots = read("app/robots.txt/route.ts");
const serviceGroup = footer.match(/\{ title: "Services", links: \[(.*?)\] \}/)?.[1] ?? "";
const servicePaths = [...serviceGroup.matchAll(/\["[^"]+", "([^"]+)"\]/g)].map((m) => m[1]);
const expected = [
  "/instagram-growth-india",
  "/youtube-growth-india",
  "/facebook-growth-india",
  "/services/linkedin",
  "/services/twitter-x",
  "/services/tiktok",
  "/services/telegram"
];

test("global service footer links directly to canonical public platform destinations", () => {
  assert.deepEqual(servicePaths, expected);
  for (const path of servicePaths) {
    assert.equal(commercialCanonicalRedirects[path], undefined, path);
    assert.ok(sitemap.includes(`"${path}"`), path);
    assert.ok(existsSync(new URL(`../../app${path}/page.tsx`, import.meta.url)), path);
    assert.doesNotMatch(path, /[?#]/);
  }
});

test("robots preserves public discovery and private checkout exclusions", () => {
  for (const path of servicePaths) assert.ok(!robots.includes(`Disallow: ${path}`));
  for (const path of ["/dashboard", "/login", "/packages/checkout"]) {
    assert.equal(robots.split(`Disallow: ${path}\n`).length - 1, 2);
  }
});

test("legacy GSC paths remain permanent canonical redirects", () => {
  assert.equal(commercialCanonicalRedirects["/services/linkedin-professional-growth"], "/linkedin-followers");
  assert.equal(commercialCanonicalRedirects["/services/facebook-brand-engagement"], "/buy-facebook-followers-india");
  assert.equal(commercialCanonicalRedirects["/buy-youtube-subscribers-india"], "/youtube-subscribers");
});

test("sampled unlinked creator and TikTok growth hubs gain direct global navigation", () => {
  for (const path of ["/creator-growth", "/tiktok-growth-india"]) {
    assert.ok(footer.includes(`"${path}"`));
    assert.ok(sitemap.includes(`"${path}"`));
    assert.ok(existsSync(new URL(`../../app${path}/page.tsx`, import.meta.url)));
    assert.equal(commercialCanonicalRedirects[path], undefined);
  }
});
