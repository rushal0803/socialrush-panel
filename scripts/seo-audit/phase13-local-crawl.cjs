const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { chromium } = require("@playwright/test");
const cohort = require("./phase13-cohort.json");
const { summarize } = require("./phase13-report.cjs");
const out = path.resolve("artifacts/phase13");
fs.mkdirSync(out, { recursive: true });
const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const tree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim();
if (sha !== cohort.candidate || tree !== cohort.candidateTree) throw Error("Wrong candidate tree");
if (process.env.PLAYWRIGHT_BASE_URL) throw Error("External server forbidden");
const port = Number(process.env.SMOKE_TEST_PORT || 3001);
const origin = "http://localhost:" + port;
const canonicalOrigin = "https://www.getsocialrush.com";
const allowed = new Set([origin, "http://127.0.0.1:" + port, canonicalOrigin, "https://getsocialrush.com"]);
const normalize = (href, base = origin) => {
  try {
    const u = new URL(href, base);
    if (!allowed.has(u.origin)) return null;
    return u.pathname.replace(/\/$/, "") || "/";
  } catch { return null; }
};
const records = [];
let browser, stop;
(async () => {
  // Set the server preload only after npm ci / the exact candidate build.
  process.env.NODE_OPTIONS = ((process.env.NODE_OPTIONS || "") + " --require=" + path.resolve(__dirname, "phase13-local-fetch-guard.cjs")).trim();
  stop = await require("../playwright-server-setup.cjs")();
  browser = await chromium.launch({ headless: true });
  const get = async pathname => {
    const res = await fetch(origin + pathname, { redirect: "manual" });
    return { status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() };
  };
  const [sitemap, robots] = await Promise.all([get("/sitemap.xml"), get("/robots.txt")]);
  const sitemapPaths = [...new Set([...sitemap.body.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].map(m => normalize(m[1])).filter(Boolean))];
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    await ctx.addInitScript(() => Object.defineProperty(navigator, "doNotTrack", { configurable: true, get: () => "1" }));
    await ctx.route("**/*", async route => {
      const request = route.request();
      if (!request.url().startsWith(origin + "/") || !["GET", "HEAD"].includes(request.method())) return route.abort();
      if (request.resourceType() !== "document") return route.continue();
      const response = await route.fetch({ maxRedirects: 0 });
      const headers = response.headers();
      if (headers["content-security-policy"]) headers["content-security-policy"] = headers["content-security-policy"].split(";").filter(s => s.trim() !== "upgrade-insecure-requests").join(";");
      return route.fulfill({ response, headers });
    });
    const page = await ctx.newPage();
    while (next < cohort.rows.length) {
      const expected = cohort.rows[next++];
      const result = { path: expected.path, eligible: expected.eligible, priority: expected.priority, category: expected.category };
      try {
        const response = await page.goto(origin + expected.path, { waitUntil: "domcontentloaded", timeout: 25000 });
        result.status = response?.status() || 0;
        result.finalPath = normalize(page.url());
        result.xRobots = response?.headers()["x-robots-tag"] || "";
        const html = await response.text();
        result.htmlHash = crypto.createHash("sha256").update(html).digest("hex");
        result.ssrEditorial = html.includes('data-phase12-editorial=');
        if (expected.expectedEditorialLinks && result.status === 200)
          await page.locator("[data-phase12-editorial]").first().waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
        if (result.status === 200) await page.locator("h1").first().waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
        Object.assign(result, await page.evaluate(() => {
          const text = n => (n?.textContent || "").replace(/\s+/g, " ").trim();
          const links = n => [...n.querySelectorAll("a[href]")].map(a => ({ href: a.getAttribute("href"), label: text(a) }));
          const editorial = [...document.querySelectorAll("[data-phase12-editorial]")].map(n => ({
            path: n.getAttribute("data-phase12-editorial"), visible: !!n.getClientRects().length && getComputedStyle(n).visibility !== "hidden", links: links(n)
          }));
          const clone = document.body.cloneNode(true);
          clone.querySelectorAll('script,style,noscript,template,svg,[hidden],[aria-hidden="true"]').forEach(n=>n.remove());
          let mains = [...clone.querySelectorAll('main,[role="main"]')];
          mains = mains.filter(n=>!mains.some(parent=>parent!==n&&parent.contains(n)));
          if (!mains.length) mains = [clone];
          mains.forEach(n=>n.querySelectorAll('nav,header,footer,aside,[role="navigation"],[role="banner"],[role="contentinfo"]').forEach(el=>el.remove()));
          // Insert spaces across adjacent text nodes like the earlier lxml audit.
          const words = n => { const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); const parts=[]; while(walker.nextNode()) parts.push(walker.currentNode.nodeValue); return parts.join(" ").replace(/\s+/g," ").trim(); };
          return {
            title: document.title, description: document.querySelector('meta[name="description"]')?.content || "",
            canonicals: [...document.querySelectorAll('link[rel="canonical"]')].map(n=>n.getAttribute("href")),
            robots: [...document.querySelectorAll('meta[name="robots"],meta[name="googlebot"]')].map(n=>n.content).join(","),
            h1: [...document.querySelectorAll("h1")].filter(n=>!!n.getClientRects().length).map(text),
            links: links(document), contextLinks: mains.flatMap(links), mainText: mains.map(words).join(" "), editorial,
          };
        }));
        const clean = arr => [...new Set(arr.map(l => normalize(l.href)).filter(Boolean))];
        result.links = clean(result.links);
        result.contextLinks = clean(result.contextLinks);
        result.editorial = result.editorial.map(n => ({ ...n, links: n.links.map(l => ({ href: normalize(l.href), label: l.label })) }));
        result.mainWords = (result.mainText.match(/[\p{L}\p{N}_]+(?:['’\-][\p{L}\p{N}_]+)*/gu) || []).length;
      } catch (e) {
        result.error = String(e).slice(0, 500);
      }
      records.push(result);
      fs.writeFileSync(path.join(out, "crawl.json"), JSON.stringify(records));
      console.log("PHASE13_PAGE", JSON.stringify({ path: result.path, status: result.status, finalPath: result.finalPath, canonical: result.canonicals, h1: result.h1?.length, contextOut: result.contextLinks?.length, editorial: result.editorial?.length, error: result.error }));
    }
    await ctx.close();
  }));
  const report = summarize(cohort, records, { status: sitemap.status, paths: sitemapPaths }, { status: robots.status, body: robots.body });
  fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(report, null, 2) + "\n");
  console.log("PHASE13_SUMMARY", JSON.stringify(report.summary));
  for(const row of report.eligible) console.log("PHASE13_ELIGIBLE", JSON.stringify(row));
  if (report.summary.technicalFailures || report.summary.missingEditorial || report.summary.failedContextLinks || report.summary.missingSitemap) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  if (stop) await stop();
});
