"use client";
import {useState,useRef,useEffect,useCallback,type FormEvent} from "react";
import {AUDIT_ITEMS,PLATFORMS,GOALS,SAMPLE_PROFILE,buildGrowthPlan,toggleGrowthTask,parseGrowthWorkspace} from "@/lib/ai/growth-copilot-fixture.mjs";
import styles from "./GrowthCopilot.module.css";

type GrowthProfile=typeof SAMPLE_PROFILE;
type GenerateInput={action:"generate";requestId:string;profile:GrowthProfile};
type TaskInput={action:"task";planId:string;day:number;done:boolean;revision:number};
export default function GrowthCopilot({durable=false}:{durable?:boolean}){
 const [profile,setProfile]=useState(()=>({...SAMPLE_PROFILE,checks:[...SAMPLE_PROFILE.checks]}));
 const [plan,setPlan]=useState(()=>buildGrowthPlan(SAMPLE_PROFILE));
 const [done,setDone]=useState<number[]>([]);
 const [week,setWeek]=useState(0);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [dirty,setDirty]=useState(false);
 const [ready,setReady]=useState(!durable);
 const [busy,setBusy]=useState(durable);
 const [saved,setSaved]=useState<{planId:string;revision:number}|null>(null);
 const lock=useRef(false);
 const pending=useRef<GenerateInput|null>(null);
 const endpoint="/api/ai/growth-copilot-fixture";
 const apply=useCallback((value:unknown)=>{
  const w=parseGrowthWorkspace(value);
  setSaved(w?{planId:w.planId,revision:w.revision}:null);
  setProfile(w?.profile||{...SAMPLE_PROFILE,checks:[...SAMPLE_PROFILE.checks]});
  setPlan(w?.plan||buildGrowthPlan(SAMPLE_PROFILE));setDone(w?.done||[]);setDirty(false);setReady(true);
  if(pending.current&&w?.planId===pending.current.requestId)pending.current=null;
 },[]);
 const read=useCallback(async(signal?:AbortSignal)=>{
  const r=await fetch(endpoint,{cache:"no-store",signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)});
  const data=await r.json();if(!r.ok||data.mock!==true||!Object.hasOwn(data,"workspace"))throw Error("WORKSPACE_UNAVAILABLE");
  if(!signal?.aborted)apply(data.workspace);
 },[apply]);
 const clear=useCallback(()=>{
  setReady(false);setSaved(null);setPlan(buildGrowthPlan(SAMPLE_PROFILE));setDone([]);setProfile({...SAMPLE_PROFILE,checks:[...SAMPLE_PROFILE.checks]});setDirty(false);
 },[]);
 useEffect(()=>{if(!durable)return;const c=new AbortController();read(c.signal).catch(()=>{if(!c.signal.aborted){clear();setError("Saved workspace unavailable. Refresh to retry.");}}).finally(()=>{if(!c.signal.aborted)setBusy(false);});return()=>c.abort();},[durable,read,clear]);
 async function refresh(){if(lock.current)return;lock.current=true;setBusy(true);setError("");try{await read();setNotice("Saved workspace refreshed.");}catch{clear();setError("Saved workspace unavailable. Refresh to retry.");}finally{lock.current=false;setBusy(false);}}
 async function mutate(input:GenerateInput|TaskInput){
  if(lock.current||!ready)return;lock.current=true;setBusy(true);setError("");setNotice("");
  try{
   const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input),cache:"no-store",signal:AbortSignal.timeout(15000)});
   const data=await r.json();
   if(r.ok&&data.mock===true&&Object.hasOwn(data,"workspace")){apply(data.workspace);if(input.action==="generate"){pending.current=null;setWeek(0);}setNotice(input.action==="generate"?"Mock growth plan saved.":"Daily task saved.");}
   else{if(r.status<500&&r.status!==429)pending.current=null;setError(r.status===409?"Plan changed in another request. Review refreshed state.":"Request not confirmed. Review saved state before retrying.");await read();}
  }catch{setError("Connection interrupted. Review saved state before retrying.");try{await read();}catch{clear();setError("Saved workspace unavailable. Refresh before retrying.");}}
  finally{lock.current=false;setBusy(false);}
 }
 const next=plan.days.find(day=>!done.includes(day.day));
 const weekDays=plan.days.filter(day=>Math.min(3,Math.floor((day.day-1)/7))===week);
 function editProfile(changes:Partial<typeof profile>){setProfile(prev=>({...prev,...changes}));setDirty(true);setNotice("");}
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(durable){if(lock.current||!ready)return;try{buildGrowthPlan(profile);}catch{setError("Enter a valid niche of 1–100 characters and choose a platform and goal.");return;}const input=pending.current||{action:"generate" as const,requestId:crypto.randomUUID(),profile:{...profile,checks:[...profile.checks]}};pending.current=input;await mutate(input);return;}
  try{setPlan(buildGrowthPlan(profile));setDone([]);setWeek(0);setDirty(false);setError("");setNotice("New demo strategy ready. Task progress reset.");}
  catch{setError("Enter a valid niche of 1–100 characters and choose a platform and goal.");}
 }
 function mark(day:number){if(durable){if(saved&&!pending.current)void mutate({action:"task",planId:saved.planId,day,done:!done.includes(day),revision:saved.revision});return;}setDone(old=>toggleGrowthTask(old,day));}
 return <main className={styles.shell}>
  <aside className={styles.sidebar}>
   <div className={styles.brand}><span className={styles.logo} aria-hidden="true">S</span><div>Social<span>RUSH</span><small>AI workspace</small></div></div>
   <nav aria-label="Growth Copilot sections">
    <p>GROWTH COPILOT</p>
    <a href="#profile">Profile audit</a><a href="#strategy">Growth strategy</a><a href="#roadmap">30-day roadmap</a><a href="#daily">Daily actions</a>
   </nav>
   <div className={styles.sideNote}>Isolated mock workspace<small>No connected social accounts or live analytics.</small></div>
  </aside>
  <div className={styles.workspace}>
   <header className={styles.top}><span>Workspace / <strong>Growth Copilot</strong></span><span className={styles.demo}>MOCK DATA</span></header>
   <section className={styles.hero}>
    <div><p className={styles.eyebrow}>SOCIALRUSH AI / GROWTH COPILOT</p><h1>Grow with a plan.<br/><span>Build real connections.</span></h1><p>A practical organic growth strategy, built around your audience and goals.</p></div>
    <div className={styles.metric}><span>30-DAY TASK PROGRESS</span><strong data-testid="growth-progress">{done.length} / 30</strong><progress aria-label="Completed growth tasks" max={30} value={done.length}/><small>{durable?(saved?"Saved fixture plan":"Unsaved sample plan"):"Current demo session only"}</small>{durable&&<button type="button" disabled={busy} onClick={refresh}>Refresh saved plan</button>}</div>
   </section>
   <section id="profile" className={styles.auditGrid} aria-label="Profile audit">
    <form className={styles.panel} onSubmit={submit}>
     <p className={styles.eyebrow}>01 / PROFILE SETUP</p><h2>Tell us about your profile</h2><p>Self-assessment only. No profile is fetched or scanned.</p>
     <label htmlFor="growth-platform">Platform</label><select id="growth-platform" disabled={busy||!ready||Boolean(pending.current)} value={profile.platform} onChange={e=>editProfile({platform:e.target.value})}>{PLATFORMS.map(p=><option key={p}>{p}</option>)}</select>
     <label htmlFor="growth-niche">Business or content niche</label><input id="growth-niche" disabled={busy||!ready||Boolean(pending.current)} required maxLength={100} value={profile.niche} onChange={e=>editProfile({niche:e.target.value})}/>
     <label htmlFor="growth-goal">Primary goal</label><select id="growth-goal" disabled={busy||!ready||Boolean(pending.current)} value={profile.goal} onChange={e=>editProfile({goal:e.target.value})}>{GOALS.map(g=><option key={g}>{g}</option>)}</select>
     <fieldset className={styles.checklist} disabled={busy||!ready||Boolean(pending.current)}><legend>Which practices are already in place?</legend>{AUDIT_ITEMS.map(item=><label key={item.id}><input type="checkbox" checked={profile.checks.includes(item.id)} onChange={e=>editProfile({checks:e.target.checked?[...profile.checks,item.id]:profile.checks.filter(x=>x!==item.id)})}/><span>{item.label}</span></label>)}</fieldset>
     <button type="submit" disabled={busy||!ready} className={styles.primary}>{busy?"Working…":pending.current?"Retry saved request":"Build my mock growth plan"}</button>
     {durable&&busy&&<p role="status">Loading or saving growth plan…</p>}
     {dirty&&<p role="status">Inputs changed. Build a new plan to update the results.</p>}
     {error&&<p role="alert" data-testid="growth-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
    </form>
    <section className={styles.panel} aria-labelledby="audit-title">
     <p className={styles.eyebrow}>02 / SELF-ASSESSMENT</p><h2 id="audit-title">Profile readiness</h2><p>{plan.platform} · {plan.niche}</p>
     <div className={styles.score}><strong data-testid="growth-score">{plan.score}%</strong><span>of checklist items selected</span><progress aria-label="Self-assessment readiness" value={plan.score} max={100}/></div>
     <ul className={styles.auditList}>{plan.audit.map(item=><li key={item.id}><span aria-hidden="true" className={item.done?styles.complete:styles.pending}>{item.done?"✓":"○"}</span><div><strong>{item.label}</strong><small>{item.done?"Self-reported complete":item.action}</small></div></li>)}</ul>
     <small>Not a verified profile quality score or prediction of future results.</small>
    </section>
   </section>
   <section id="strategy" className={styles.panel}>
    <p className={styles.eyebrow}>03 / ORGANIC STRATEGY</p><h2>{plan.goal} strategy</h2><p>{plan.strategy.focus}</p>
    <div className={styles.strategyGrid}>
     <div><h3>Priority improvements</h3>{plan.strategy.priorities.length?<ol>{plan.strategy.priorities.map(p=><li key={p}>{p}</li>)}</ol>:<p>All checklist items selected. Review results weekly and test one improvement.</p>}</div>
     <div><h3>Content pillars</h3><ul>{plan.strategy.pillars.map(p=><li key={p}>{p}</li>)}</ul></div>
     <div><h3>Measure what matters</h3><strong>{plan.strategy.metric}</strong><p>{plan.strategy.cadence}</p></div>
    </div>
   </section>
   <section id="daily" className={styles.panel}>
    <p className={styles.eyebrow}>04 / NEXT ACTION</p><h2>Daily recommendation</h2>
    {next?<div className={styles.next}><div><small>DAY {next.day} · {next.phase}</small><h3>{next.title}</h3><p>{next.task}</p></div><button className={styles.primary} type="button" disabled={busy||!ready||(durable&&(!saved||Boolean(pending.current)))} onClick={()=>mark(next.day)}>Mark day {next.day} complete</button></div>:<p role="status">All 30 tasks completed. Review your own results and plan the next month.</p>}
   </section>
   <section id="roadmap" className={styles.panel}>
    <div className={styles.sectionHead}><div><p className={styles.eyebrow}>05 / CONTENT ROADMAP</p><h2>30-day organic growth plan</h2></div><small>Planning tasks and content ideas, not auto-posting</small></div>
    <div className={styles.weeks} role="group" aria-label="Roadmap week">{["Days 1–7","Days 8–14","Days 15–21","Days 22–30"].map((label,i)=><button key={label} type="button" aria-pressed={week===i} onClick={()=>setWeek(i)}>{label}</button>)}</div>
    <ol className={styles.roadmap} data-testid="growth-roadmap">{weekDays.map(day=><li key={day.day}><div className={styles.day} data-testid="growth-day">DAY<strong>{String(day.day).padStart(2,"0")}</strong></div><div className={styles.task}><small>{day.phase} · {day.format}</small><h3>{day.title}</h3><p>{day.task}</p></div><label className={styles.taskCheck}><input type="checkbox" disabled={busy||!ready||(durable&&(!saved||Boolean(pending.current)))} checked={done.includes(day.day)} onChange={()=>mark(day.day)} aria-label={"Complete day "+day.day}/><span>{done.includes(day.day)?"Done":"Mark done"}</span></label></li>)}</ol>
   </section>
   <footer>Mock recommendations · No account access, external requests, real AI, payments or guaranteed growth. {durable?"Saved synthetic fixture plans and tasks persist across reloads.":"Edits and task progress reset on reload."}</footer>
  </div>
 </main>;
}
