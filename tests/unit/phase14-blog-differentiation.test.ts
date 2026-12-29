import assert from "node:assert/strict";
import test from "node:test";
import { searchDemandPriceGuideArticles } from "../../components/marketing/blog/searchDemandPriceGuides.ts";
import { searchSafetyGuideArticles } from "../../components/marketing/blog/searchSafetyGuides.ts";
import { getServiceById } from "../../lib/smm-service-catalog.ts";
import { applyPhase14PriceEditorial, applyPhase14SafetyEditorial } from "../../components/marketing/blog/phase14-guide-content.ts";

const date = "2026-12-29";
const expectedPrice = [
  {slug:"linkedin-followers-price-in-india", code:"linkedin-followers", url:"/linkedin-followers", topic:/company page|professional profile/i, heading:/business page is earning genuine interest/i},
  {slug:"twitter-followers-price-in-india", code:"x-followers", url:"/twitter-followers", topic:/public conversation|pinned post/i, heading:/real audience signals/i},
];
const expectedSafety = [
  {slug:"is-it-safe-to-buy-youtube-subscribers", code:"youtube-subscribers", url:"/youtube-subscribers", heading:/returning viewers and channel eligibility/i},
  {slug:"is-it-safe-to-buy-youtube-views", code:"youtube-views", url:"/youtube-views", heading:/traffic quality/i},
  {slug:"is-it-safe-to-buy-linkedin-followers", code:"linkedin-followers", url:"/linkedin-followers", heading:/professional reputation/i},
  {slug:"is-it-safe-to-buy-twitter-followers", code:"x-followers", url:"/twitter-followers", heading:/account integrity/i},
];

const money = (value:number) => new Intl.NumberFormat("en-IN", {style:"currency",currency:"INR",maximumFractionDigits:0}).format(value);

test("phase 1.4 updates exactly six existing guide slugs without generating a redirect", () => {
  const all = [...searchDemandPriceGuideArticles,...searchSafetyGuideArticles];
  const expected = [...expectedPrice,...expectedSafety].map(x=>x.slug).sort();
  assert.deepEqual(all.filter(x=>x.updatedAt===date).map(x=>x.slug).sort(),expected);
  assert.equal(new Set(all.map(x=>x.slug)).size,10);
  for (const row of all) {
    assert.equal(row.redirectTo,undefined);
    assert.ok(row.sections.length>=6);
    assert.ok(row.faqs && row.faqs.length>=6);
  }
});
for (const row of expectedPrice) {
  test(row.slug+" preserves catalog price calculations, FAQ and canonical service links", () => {
    const article = searchDemandPriceGuideArticles.find(x=>x.slug===row.slug)!;
    const service = getServiceById(row.code)!;
    assert.ok(article && service);
    const originalPrice = article.sections[0];
    for(const qty of [1000,5000,10000]){
      const total = Math.round((service.pricePer1000*qty/1000)*100)/100;
      assert.ok(originalPrice.tips.some(t=>t.includes(money(total))));
      assert.ok(article.intro.includes(money(total)), `intro must retain the catalog total for ${qty}`);
    }
    assert.ok(article.relatedLinks?.some(l=>l.href===row.url));
    assert.equal(originalPrice.contextualLink?.href,row.url);
    assert.match(article.sections[2].heading + " " + article.sections[2].body,row.topic);
    assert.ok(article.sections.some(s=>row.heading.test(s.heading)));
    assert.match(article.sections[0].body,/live order flow/i);
    assert.match(article.sections[2].body,/password|otp/i);
  });
}
for (const row of expectedSafety){
  test(row.slug+" preserves platform-policy warning, current catalog terms and public link protections",()=>{
    const article = searchSafetyGuideArticles.find(x=>x.slug===row.slug)!;
    const service = getServiceById(row.code)!;
    assert.ok(article && service);
    assert.match(article.sections[0].heading,row.heading);
    assert.equal(article.sections[1].contextualLink?.href,row.url);
    assert.ok(article.relatedLinks?.some(l=>l.href===row.url));
    assert.match(article.sections[1].body,/password, OTP, recovery code, session cookie/i);
    assert.match(article.sections[2].body,/policy|platform rules/i);
    assert.ok(article.sections[3].body.includes(service.deliveryTime));
    assert.ok(article.sections[3].body.includes(service.refillPolicy));
    assert.match(article.keyTakeaway!,/genuine|authentic/i);
    assert.doesNotMatch(article.intro,/100% safe|guaranteed safe|zero risk/i);
  });
}
test("all four unaffected guides are returned untouched by the targeted transforms",()=>{
  for(const a of searchDemandPriceGuideArticles.filter(a=>!expectedPrice.some(x=>x.slug===a.slug))) assert.equal(applyPhase14PriceEditorial(a),a);
  for(const a of searchSafetyGuideArticles.filter(a=>!expectedSafety.some(x=>x.slug===a.slug))) assert.equal(applyPhase14SafetyEditorial(a,{deliveryTime:"test",refillPolicy:"test"}),a);
});
