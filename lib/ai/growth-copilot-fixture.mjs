// Pure deterministic planning fixture. No social profile fetching, AI, payments or storage.
export const PLATFORMS=["Instagram","Facebook","LinkedIn","YouTube","X"];
export const GOALS=["Audience growth","Qualified leads","Community engagement"];
export const AUDIT_ITEMS=[
 {id:"bio",label:"Clear bio / value proposition",action:"Rewrite the bio to describe who you help, how, and the next step."},
 {id:"profile",label:"Recognizable profile image and branding",action:"Use a consistent profile image, name and visual identity."},
 {id:"cta",label:"Relevant call to action and working link",action:"Check the profile link and add one specific call to action."},
 {id:"cadence",label:"Consistent publishing schedule",action:"Choose a manageable posting schedule and batch content."},
 {id:"engagement",label:"Regular replies to audience comments",action:"Set aside 15 minutes daily for genuine replies and conversations."},
 {id:"measurement",label:"Weekly analytics review",action:"Record baseline reach, engagement and goal-related actions in a weekly log."}
];
export const SAMPLE_PROFILE={platform:"Instagram",niche:"Local bakery",goal:"Qualified leads",checks:["profile","engagement"]};
export function growthCopilotEnabled(env=process.env){
 return !env.VERCEL_ENV&&env.SOCIALRUSH_GROWTH_COPILOT_FIXTURE==="1"&&env.NEXT_PUBLIC_SUPABASE_URL==="http://localhost:3001";
}
const formats={
 Instagram:["Reel","Carousel","Story"],
 Facebook:["Short video","Photo post","Discussion post"],
 LinkedIn:["Text post","Document post","Short video"],
 YouTube:["Short","Community post","Video"],
 X:["Short post","Thread","Image post"]
};
const roadmap=[
 ["Foundation","Define your audience and their top question","Write a one-sentence audience promise"],
 ["Foundation","Update profile bio and call to action","Check the destination link manually"],
 ["Foundation","Introduce your offer or expertise","Share a helpful introduction"],
 ["Foundation","Answer a common audience question","Reply thoughtfully to comments"],
 ["Foundation","Show your process behind the scenes","Collect three genuine questions"],
 ["Foundation","Share a practical tip","Invite one relevant question"],
 ["Foundation","Review week-one results","Record reach and meaningful responses"],
 ["Discovery","Explain a common mistake","Offer a specific solution"],
 ["Discovery","Publish a quick demonstration","Write a clear opening hook"],
 ["Discovery","Share a beginner checklist","Invite saves or bookmarks"],
 ["Discovery","Tell a relevant customer story with permission","Remove any identifying details without consent"],
 ["Discovery","Compare two approaches","Ask which problem is most relevant"],
 ["Discovery","Answer a question from comments","Thank the person without exposing private information"],
 ["Discovery","Review week-two results","Compare formats and note one learning"],
 ["Trust","Explain your values or process","Show a specific example"],
 ["Trust","Share a myth and correction","Check factual claims before publishing"],
 ["Trust","Publish a step-by-step tutorial","Invite a practical question"],
 ["Trust","Introduce a team member or your routine","Obtain consent before posting"],
 ["Trust","Share a realistic case study","Avoid unsupported result claims"],
 ["Trust","Host a question-and-answer post","Respond to useful questions"],
 ["Trust","Review week-three results","Identify the strongest content pillar"],
 ["Conversion","Explain who your offer is suitable for","Use one clear next step"],
 ["Conversion","Answer a buying or participation question","Clarify expectations"],
 ["Conversion","Share a free practical resource","Invite relevant feedback"],
 ["Conversion","Explain a service or product benefit","Use accurate, specific claims"],
 ["Conversion","Create a community conversation starter","Reply without spam or automation"],
 ["Conversion","Recap the most useful tips","Link to a relevant resource if available"],
 ["Conversion","Test a different opening hook","Compare with your own baseline"],
 ["Conversion","Review goal-related actions","Record inquiries, replies or profile visits"],
 ["Conversion","Plan next month's content","Keep two winning ideas and test one new format"]
];
const goals={
 "Audience growth":{metric:"Reach and profile visits",focus:"Create discoverable, useful content that gives people a reason to follow."},
 "Qualified leads":{metric:"Relevant inquiries and link clicks",focus:"Explain customer problems, show credible solutions and invite qualified inquiries."},
 "Community engagement":{metric:"Meaningful replies and saves",focus:"Build two-way conversations with helpful questions and consistent replies."}
};
export function buildGrowthPlan(input){
 if(!input||!PLATFORMS.includes(input.platform)||!GOALS.includes(input.goal)||typeof input.niche!=="string"||!input.niche.trim()||input.niche.length>100||!Array.isArray(input.checks)||input.checks.some(x=>!AUDIT_ITEMS.some(item=>item.id===x)))throw Error("INVALID_PROFILE");
 const niche=input.niche.trim(),platform=input.platform,goal=input.goal;
 const checks=new Set(input.checks);
 const audit=AUDIT_ITEMS.map(item=>({...item,done:checks.has(item.id)}));
 const missing=audit.filter(item=>!item.done);
 return {platform,niche,goal,score:Math.round(checks.size/AUDIT_ITEMS.length*100),audit,
   strategy:{focus:goals[goal].focus,metric:goals[goal].metric,priorities:missing.slice(0,3).map(x=>x.action),pillars:["Helpful education for "+niche,"Trust and authentic stories about "+niche,"Questions and relevant next steps"],cadence:"Start with 3 planned posts per week. Use the other days for research, replies or review; adapt to your capacity."},
   days:roadmap.map(([phase,title,task],i)=>({day:i+1,phase,title:title+" — "+niche,task,format:[0,1,6,13,20,28,29].includes(i)?"Planning / review":formats[platform][i%3]}))};
}
export function toggleGrowthTask(done,day){
 if(!Array.isArray(done)||!Number.isInteger(day)||day<1||day>30)throw Error("INVALID_DAY");
 const valid=[...new Set(done.filter(x=>Number.isInteger(x)&&x>=1&&x<=30))];
 return valid.includes(day)?valid.filter(x=>x!==day):[...valid,day].sort((a,b)=>a-b);
}

// v1 deterministic snapshot contract. Reject changed/malformed persisted templates
// rather than trusting arbitrary content. Future versions need explicit migration.
function canonical(value){
 if(Array.isArray(value))return value.map(canonical);
 if(value&&typeof value==="object")return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
 return value;
}
export function parseGrowthWorkspace(value){
 if(value===null)return null;
 if(!value||typeof value.planId!=="string"||!/^[A-Za-z0-9_-]{1,64}$/.test(value.planId)||!Number.isInteger(value.revision)||value.revision<0||
   !Array.isArray(value.done)||value.done.some(day=>!Number.isInteger(day)||day<1||day>30)||new Set(value.done).size!==value.done.length)throw Error("INVALID_WORKSPACE");
 const plan=buildGrowthPlan(value.profile);
 if(JSON.stringify(canonical(plan))!==JSON.stringify(canonical(value.plan)))throw Error("INVALID_SAVED_PLAN");
 return {planId:value.planId,revision:value.revision,profile:{platform:plan.platform,niche:plan.niche,goal:plan.goal,checks:plan.audit.filter(a=>a.done).map(a=>a.id)},plan,done:[...value.done].sort((a,b)=>a-b)};
}
