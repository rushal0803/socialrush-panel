const tokens = (s, stop) => (s.toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) || []).filter(w=>!stop.has(w));
function vectors(records, stop) {
  const df = new Map();
  const counts = records.map(row => {
    const words = tokens(row.mainText || "", stop);
    const terms = [...words, ...words.slice(1).map((w,i)=>words[i]+" "+w)];
    const count = new Map();
    for(const t of terms) count.set(t,(count.get(t)||0)+1);
    for(const t of count.keys()) df.set(t,(df.get(t)||0)+1);
    return count;
  });
  return counts.map(count => {
    let norm=0;
    for(const [t,n] of count) {
      const weight=(1+Math.log(n))*(1+Math.log((1+records.length)/(1+df.get(t))));
      count.set(t,weight); norm+=weight*weight;
    }
    norm=Math.sqrt(norm);
    if(norm) for(const [t,w] of count) count.set(t,w/norm);
    return count;
  });
}
function cosine(a,b) {
  if (a.size>b.size) [a,b]=[b,a];
  let value=0;
  for (const [k,v] of a) value+=v*(b.get(k)||0);
  return value;
}
function robotsAllows(body, pathname) {
  const groups=[]; let current={agents:[],rules:[]};
  for (const line of body.split(/\r?\n/)) {
    const [key,...parts]=line.replace(/#.*$/,"").split(":"); if(!parts.length) continue;
    const term=parts.join(":").trim(); const k=key.trim().toLowerCase();
    if (k==="user-agent") {
      if(current.rules.length) { groups.push(current); current={agents:[],rules:[]}; }
      current.agents.push(term.toLowerCase());
    } else if(["allow","disallow"].includes(k)&&term) current.rules.push({allow:k==="allow",term});
  }
  if(current.agents.length) groups.push(current);
  const specific=groups.filter(g=>g.agents.includes("googlebot"));
  const rules=(specific.length?specific:groups.filter(g=>g.agents.includes("*"))).flatMap(g=>g.rules);
  const escaped=term=>term.replace(/[.+?^(){}|[\]\\]/g,"\\$&").replace(/\*/g,".*");
  const matches=rules.filter(r=>new RegExp("^"+escaped(r.term)).test(pathname)).sort((a,b)=>b.term.length-a.term.length || Number(b.allow)-Number(a.allow));
  return !matches.length||matches[0].allow;
}
function summarize(cohort,records,sitemap,robots) {
  const byPath=new Map(records.map(x=>[x.path,x]));
  const valid=records.filter(r=>r.status===200&&!r.error&&r.finalPath===r.path);
  const paths=new Set(valid.map(x=>x.path));
  const incoming=new Map(valid.map(x=>[x.path,new Set()]));
  for (const r of valid) for(const dest of r.contextLinks||[]) if(dest!==r.path&&incoming.has(dest)) incoming.get(dest).add(r.path);
  const depths=new Map([["/",0]]); const queue=["/"];
  for (const from of queue) for(const to of byPath.get(from)?.links||[]) if(paths.has(to)&&!depths.has(to)){ depths.set(to, depths.get(from)+1); queue.push(to); }
  const vec=vectors(valid,new Set(cohort.stopWords));
  const similarities=new Map();
  valid.forEach((r,i)=>{
    let max=0, neighbor=null;
    valid.forEach((s,j)=>{if(i!==j&&r.category===s.category){const v=cosine(vec[i],vec[j]);if(v>max){max=v;neighbor=s.path;}}});
    similarities.set(r.path,{score:Math.round(max*1000)/1000,neighbor});
  });
  const sitemapSet=new Set(sitemap.paths);
  const issues=[];
  const eligible=[];
  for(const expected of cohort.rows) {
    const r=byPath.get(expected.path)||{};
    const failures=[];
    if (r.error || r.status !== 200 || r.finalPath!==expected.path) failures.push("HTTP/render");
    if (r.canonicals?.length !== 1 || r.canonicals?.[0]!==expected.canonical) failures.push("canonical");
    if (/\bnoindex\b/i.test((r.robots||"")+" "+(r.xRobots||""))) failures.push("noindex");
    if (robots.status!==200 || !robotsAllows(robots.body,expected.path)) failures.push("robots");
    if (expected.eligible && r.h1?.length!==1) failures.push("H1");
    if (!sitemapSet.has(expected.path)) failures.push("sitemap");
    const editorial=expected.expectedEditorialLinks;
    const section=r.editorial?.filter(e=>e.path===expected.path&&e.visible)||[];
    const missingEditorial=!!editorial && (section.length!==1||!r.ssrEditorial);
    const failedLinks=editorial?(editorial.filter(l=>!section[0]?.links?.some(a=>a.href===l.href&&a.label===l.label)||!(r.contextLinks||[]).includes(l.href)||!paths.has(l.href))).map(l=>l.href):[];
    const row={path:expected.path,status:r.status??0,failures,missingEditorial,failedLinks,contextIn:incoming.get(expected.path)?.size??0,depth:depths.get(expected.path)??null,words:r.mainWords??0,similarity:similarities.get(expected.path)??null,baseline:expected.baseline,priority:expected.priority,category:expected.category};
    if(failures.length||missingEditorial||failedLinks.length)issues.push(row);
    if(expected.eligible)eligible.push(row);
  }
  const hist = list=>Object.fromEntries([...new Set(list.map(r=>String(r.depth)))].sort().map(d=>[d,list.filter(r=>String(r.depth)===d).length]));
  const priority=eligible.filter(r=>r.priority==="P1");
  return {summary:{candidate:cohort.candidate,expected:cohort.rows.length,rendered:records.length,http200:valid.length,eligible:eligible.length,eligibleHttp200:eligible.filter(r=>r.status===200).length,priority1:priority.length,technicalFailures:issues.filter(r=>r.failures.length).length,missingEditorial:issues.filter(r=>r.missingEditorial).length,failedContextLinks:issues.reduce((n,r)=>n+r.failedLinks.length,0),expectedEditorialPages:cohort.rows.filter(r=>r.expectedEditorialLinks).length,expectedLinks:cohort.rows.reduce((n,r)=>n+(r.expectedEditorialLinks||[]).length,0),missingSitemap:cohort.rows.filter(r=>!sitemapSet.has(r.path)).length,newSitemap:sitemap.paths.filter(p=>!cohort.rows.some(r=>r.path===p)),noContext:eligible.filter(r=>r.contextIn===0).map(r=>r.path),unreachable:eligible.filter(r=>r.depth===null).map(r=>r.path),depth:hist(eligible),priority1HighSimilarity:priority.filter(r=>r.similarity?.score>=.75).map(r=>({path:r.path,...r.similarity})),residualReview:priority.filter(r=>r.similarity?.score>=.75||r.failures.length).length},issues,eligible};
}
module.exports={summarize,vectors,cosine,robotsAllows};
