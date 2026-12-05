import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) =>
  readFileSync(new URL("../../" + path, import.meta.url), "utf8");

const growthPages = [
  "instagram-growth-india",
  "facebook-growth-india",
  "linkedin-growth-india",
  "youtube-growth-india",
] as const;

test("India growth hubs declare their own canonical paths through shared metadata", () => {
  for (const slug of growthPages) {
    const page = read(`app/${slug}/page.tsx`);
    assert.match(page, /export const metadata:\s*Metadata\s*=\s*createPageMetadata\s*\(/);
    assert.ok(page.includes(`path: "/${slug}"`), `${slug} must use its own canonical path`);
  }
});

test("shared metadata emits absolute canonical URLs on the official domain", () => {
  const metadata = read("lib/seo/metadata.ts");
  assert.match(metadata, /SEO_SITE_URL\s*=\s*"https:\/\/www\.getsocialrush\.com"/);
  assert.match(metadata, /new URL\(path,\s*`\$\{SEO_SITE_URL\}\/\`\)\.toString\(\)/);
  assert.match(metadata, /alternates:\s*\{\s*canonical:\s*canonicalUrl/);
  assert.match(metadata, /openGraph:\s*\{[\s\S]*?url:\s*canonicalUrl/);
});
