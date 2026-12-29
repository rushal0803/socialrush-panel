const test=require("node:test");
const assert=require("node:assert/strict");
const cohort=require("./phase13-cohort.json");
const {summarize,robotsAllows,vectors,cosine}=require("./phase13-report.cjs");
test("exact GSC cohort and known editorial placements",()=>{
  assert.equal(cohort.rows.length,172);
  assert.equal(new Set(cohort.rows.map(r=>r.path)).size,172);
  assert.equal(cohort.rows.filter(r=>r.eligible).length,120);
  assert.equal(cohort.rows.filter(r=>r.priority==="P1").length,50);
  assert.equal(cohort.rows.filter(r=>r.expectedEditorialLinks).length,54);
  assert.equal(cohort.rows.reduce((n,r)=>n+(r.expectedEditorialLinks||[]).length,0),120);
});
test("robot rules prefer the longest match and Googlebot-specific group",()=>{
  const robots="User-agent: *\nDisallow: /dashboard\nAllow: /dashboard/public\n";
  assert.equal(robotsAllows(robots,"/dashboard"),false);
  assert.equal(robotsAllows(robots,"/dashboard/public/x"),true);
  assert.equal(robotsAllows(robots,"/blog"),true);
  assert.equal(robotsAllows(robots+"User-agent: Googlebot\nDisallow: /blog\n","/blog"),false);
});
test("TF-IDF similarities respect identical versus unrelated text",()=>{
  const v=vectors([{mainText:"hello helpful world"},{mainText:"hello helpful world"},{mainText:"unrelated words here"}],new Set());
  assert.ok(Math.abs(cosine(v[0],v[1])-1)<1e-9);
  assert.equal(cosine(v[0],v[2]),0);
});
const root={path:"/",category:"Other",status:200,finalPath:"/",canonicals:["https://www.getsocialrush.com"],links:["/example"],contextLinks:["/example"],mainText:"home text"};
const detail={path:"/example",category:"Other",status:200,finalPath:"/example",canonicals:["https://www.getsocialrush.com/example"],h1:["Example"],links:["/"],contextLinks:["/"],mainText:"example text",ssrEditorial:true,editorial:[{path:"/example",visible:true,links:[{href:"/",label:"Home route"}]}]};
const sample={candidate:"test",stopWords:[],rows:[{path:"/",canonical:root.canonicals[0]},{path:"/example",canonical:detail.canonicals[0],eligible:true,priority:"P1",expectedEditorialLinks:[{href:"/",label:"Home route"}]}]};
const map={status:200,paths:["/","/example"]};
const robots={status:200,body:"User-agent: *\nAllow: /"};
test("valid graph and SSR editorial from hydrated browser",()=>{
  const x=summarize(sample,[root,detail],map,robots);
  assert.equal(x.summary.technicalFailures,0);
  assert.equal(x.summary.failedContextLinks,0);
  assert.equal(x.summary.missingEditorial,0);
  assert.equal(x.eligible[0].depth,1);
  assert.equal(x.eligible[0].contextIn,1);
});
test("missing visible editorial and noindex cannot pass",()=>{
  const x=summarize(sample,[root,{...detail,robots:"noindex",editorial:[],ssrEditorial:false}],map,robots);
  assert.equal(x.summary.technicalFailures,1);
  assert.equal(x.summary.failedContextLinks,1);
  assert.equal(x.summary.missingEditorial,1);
});
test("HTTP error, redirect and orphan are explicit",()=>{
  const x=summarize(sample,[root,{...detail,status:404,finalPath:"/404"}],map,robots);
  assert.equal(x.summary.eligibleHttp200,0);
  assert.deepEqual(x.summary.unreachable,["/example"]);
});
