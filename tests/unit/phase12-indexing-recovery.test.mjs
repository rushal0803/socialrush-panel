import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { priorityEditorial, discoveryEditorial, getPhase12Editorial } from "../../lib/seo/phase12-editorial.ts";
const fixture = JSON.parse(readFileSync(new URL("./phase12-indexing-cohort.json", import.meta.url), "utf8"));
const source = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");

test("all and only the 50 GSC Priority 1 URLs have editorial entries", () => {
  assert.deepEqual(Object.keys(priorityEditorial).sort(), fixture.priorityPaths);
  assert.equal(fixture.priorityPaths.length, 50);
  assert.equal(getPhase12Editorial("/unrelated-route"), undefined);
  assert.equal(Object.keys(discoveryEditorial).length, 4);
});
for (const [path, entry] of Object.entries({ ...priorityEditorial, ...discoveryEditorial })) {
  test(path + ": informative editorial and audited canonical link targets", () => {
    assert.equal(getPhase12Editorial(path), entry);
    assert.ok(entry.title.length > 15);
    assert.ok(entry.guidance.split(/\s+/).length > 20);
    assert.ok(entry.example.split(/\s+/).length > 10);
    assert.ok(entry.links.length >= 1);
    assert.equal(new Set(entry.links.map((link) => link.href)).size, entry.links.length);
    for (const { href, label } of entry.links) {
      assert.ok(fixture.canonicalPaths.includes(href), href);
      assert.notEqual(href, path);
      assert.ok(label.length >= 8);
    }
  });
}
test("each priority page has unique title, guidance and example", () => {
  for (const field of ["title", "guidance", "example"]) {
    assert.equal(new Set(Object.values(priorityEditorial).map(entry => entry[field])).size, 50);
  }
});
test("the three contextual discovery gaps have inbound content links", () => {
  for (const [from, to] of [["/services", "/compare"], ["/about", "/press"], ["/creator-growth", "/tools/social-media-growth-planner"]]) {
    assert.ok(discoveryEditorial[from].links.some(link => link.href === to));
    assert.ok(source("app" + from + "/page.tsx").includes('path="' + from + '"'));
  }
});
test("the LinkedIn catalog links directly to all seven USA destinations", () => {
  const paths = fixture.priorityPaths.filter(path => path.startsWith("/services/linkedin-usa-"));
  assert.equal(paths.length, 7);
  assert.deepEqual(discoveryEditorial["/services/linkedin"].links.map(l => l.href).sort(), paths);
  assert.ok(source("components/marketing/services/PlatformServicesLanding.tsx").includes('path={`/services/${platform}`}'));
  for (const path of paths) {
    const slug = path.slice("/services/linkedin-usa-".length);
    const name = slug.split("-").map(s => s[0].toUpperCase() + s.slice(1)).join("");
    assert.ok(source("components/marketing/LinkedInUsa" + name + "Landing.tsx").includes('path="' + path + '"'));
  }
});
test("shared country, blog, catalog and planner renderers use the actual canonical route", () => {
  for (const [file, marker] of [
    ["components/marketing/services/CountryServiceLandingPage.tsx", "path={path}"],
    ["app/blog/[slug]/page.tsx", 'path={`/blog/${article.slug}`}'],
    ["components/marketing/services/PremiumCatalogServiceLanding.tsx", "path={resolvedCanonicalPath}"],
    ["app/services/[slug]/page.tsx", 'path={`/services/${params.slug}`}'],
    ["components/marketing/GrowthTools.tsx", 'path="/tools/social-media-growth-planner"'],
    ["app/compare/page.tsx", 'path="/compare"'],
    ["app/press/page.tsx", 'path="/press"'],
  ]) assert.ok(source(file).includes("<Phase12EditorialSection " + marker), file);
  const component = source("components/seo/Phase12EditorialSection.tsx");
  assert.match(component, /if \(!content\) return null/);
  assert.match(component, /<Link[^>]+href=\{href\}/);
  assert.doesNotMatch(component, /useEffect|onClick|dangerouslySetInnerHTML|fetch\(/);
});
test("new draft branch does not automatically deploy", () => {
  assert.equal(JSON.parse(source("vercel.json")).git.deploymentEnabled["fix/seo-indexing-phase12-20261229"], false);
});

test("Phase 1.3 fallback remediation is confined to a deployment-disabled branch", () => {
  assert.equal(JSON.parse(source("vercel.json")).git.deploymentEnabled["fix/seo-phase13-rendering-20261229"], false);
  const generic = source("app/services/[slug]/page.tsx");
  assert.equal(generic.split('<Phase12EditorialSection path={`/services/${params.slug}`} />').length - 1, 1);
  assert.ok(generic.indexOf('<Phase12EditorialSection path={`/services/${params.slug}`} />') < generic.lastIndexOf("</main>"));
});
