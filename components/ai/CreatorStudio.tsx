"use client";
import { useState, useEffect, useRef, useCallback, type FormEvent } from "react";
import { STUDIO_TOOLS, STUDIO_LANGUAGES, initialStudio, generateStudio } from "@/lib/ai/creator-studio-fixture.mjs";
import styles from "./CreatorStudio.module.css";

type HistoryRow={id:string|number;name:string;cost:number;content:string;status?:string};
type SnapshotRow={requestId:string;tool:string;units:number;content:string|null;state:"reserved"|"completed"|"refunded"};
function isSnapshotRow(value:unknown):value is SnapshotRow{
 if(!value||typeof value!=="object")return false;
 const row=value as Record<string,unknown>;
 return typeof row.requestId==="string"&&typeof row.tool==="string"&&typeof row.units==="number"&&Number.isInteger(row.units)&&row.units>0&&
  (row.content===null||typeof row.content==="string")&&
  (row.state==="reserved"||row.state==="completed"||row.state==="refunded");
}

export default function CreatorStudio({durable=false}:{durable?:boolean}){
 const [toolId,setTool]=useState("caption");
 const [topic,setTopic]=useState("");
 const [language,setLanguage]=useState("English");
 const [state,setState]=useState(initialStudio);
 const [allocation,setAllocation]=useState(10);
 const [unified,setUnified]=useState(false);
 const [planId,setPlanId]=useState("free");
 const [busy,setBusy]=useState(durable);
 const [ready,setReady]=useState(!durable);
 const [notice,setNotice]=useState("");
 const locked=useRef(false);
 const pending=useRef<{requestId:string;tool:string;language:string;topic:string}|null>(null);
 const endpoint="/api/ai/creator-studio-fixture";
 const refresh=useCallback(async(signal?:AbortSignal)=>{
  const response=await fetch(endpoint,{cache:"no-store",signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)});
  const data=await response.json();
  if(!response.ok||data.mock!==true||!Number.isInteger(data.balance)||data.balance<0||!Array.isArray(data.history)||!data.history.every(isSnapshotRow))throw Error("History unavailable");
  const history:HistoryRow[]=(data.history as SnapshotRow[]).map(row=>({id:row.requestId,name:STUDIO_TOOLS.find(t=>t.id===row.tool)?.name||row.tool,cost:row.units,content:row.content||"",status:row.state}));
  if(signal?.aborted)return;
  const credits=data.unifiedCredits;
  if(credits!==undefined&&(!["free","creator","business","agency"].includes(credits.planId)||![10,150,300,600].includes(credits.allocation)||credits.remaining!==data.balance||!Number.isInteger(credits.used)||credits.used<0||credits.used+credits.remaining!==credits.allocation))throw Error("Invalid credit summary");
  setAllocation(credits?.allocation??10);setUnified(Boolean(credits));setPlanId(credits?.planId??"free");
  setState(s=>({...s,balance:data.balance,history}));setReady(true);
 },[]);
 const hasReserved=(state.history as HistoryRow[]).some(row=>row.status==="reserved");
 const clearUnavailable=()=>{setReady(false);setState(s=>({...s,history:[],output:""}));};
 useEffect(()=>{if(!durable)return;const controller=new AbortController();refresh(controller.signal).catch(()=>{if(!controller.signal.aborted){setReady(false);setState(s=>({...s,history:[],output:""}));setNotice("Unable to load demo credits. Refresh history to try again.");}}).finally(()=>{if(!controller.signal.aborted)setBusy(false);});return()=>controller.abort();},[durable,refresh]);
 async function refreshClick(){if(locked.current)return;locked.current=true;setBusy(true);try{await refresh();setNotice("History refreshed.");}catch{clearUnavailable();setNotice("History unavailable. Please try again.");}finally{setBusy(false);locked.current=false;}}
 const [copyStatus,setCopyStatus]=useState("");
 const tool=STUDIO_TOOLS.find(t=>t.id===toolId)!;
 const entitled=!unified||planId!=="free"||["caption","bio"].includes(toolId);
 async function generate(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setCopyStatus("");
  if(!durable){setState(s=>generateStudio(s,toolId,topic,language));return;}
  if(locked.current||!ready||(!entitled&&!pending.current)||(hasReserved&&!pending.current))return;
  locked.current=true;setBusy(true);setNotice("");setState(s=>({...s,error:"",output:""}));
  const input=pending.current||{requestId:crypto.randomUUID(),tool:toolId,language:({English:"en",Hindi:"hi",Hinglish:"hinglish"} as Record<string,string>)[language],topic:topic.trim()};
  pending.current=input;
  try{
   const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input),cache:"no-store",signal:AbortSignal.timeout(15000)});
   const result=await response.json();
   if(response.ok&&result.mock===true&&typeof result.content==="string"){
    setState(s=>({...s,output:result.content}));setNotice("Draft saved.");pending.current=null;
   }else if(result.error==="MOCK_GENERATION_FAILED"){
    setNotice("Mock generation failed. "+result.refundedCredits+" credit(s) refunded.");pending.current=null;
   }else if(result.error==="IN_PROGRESS"||response.status>=500){
    setNotice("Result not confirmed. Retry the same request to avoid a duplicate charge.");
   }else{
    setNotice(result.error==="INSUFFICIENT_AI_CREDITS"?"Not enough demo credits.":"Request rejected. Please try again.");pending.current=null;
   }
  }catch{setNotice("Connection interrupted. Retry the same request to avoid a duplicate charge.");}
  try{await refresh();}catch{clearUnavailable();setNotice("Balance could not be confirmed. Refresh history before retrying.");}
  finally{setBusy(false);locked.current=false;}
 }
 async function copy(){
  try{await navigator.clipboard.writeText(state.output);setCopyStatus("Copied to clipboard.");}
  catch{setCopyStatus("Copy unavailable. Select the result to copy manually.");}
 }
 return <main className={styles.shell} data-creator-studio>
  <aside className={styles.sidebar}>
   <div className={styles.brand}><span className={styles.logo} aria-hidden="true">S</span><div>Social<span>RUSH</span><small>AI workspace</small></div></div>
   <nav aria-label="Creator tools" className={styles.nav}>
    <p>CREATOR STUDIO</p>
    {STUDIO_TOOLS.map(t=><button key={t.id} type="button" aria-pressed={toolId===t.id} onClick={()=>{setTool(t.id);setCopyStatus("");}}><span aria-hidden="true">{t.icon}</span>{t.name}</button>)}
    <a href="#generation-history">Generation history</a>
   </nav>
   <div className={styles.sideNote}>Mock workspace<br/><small>Not connected to your live account.</small></div>
  </aside>
  <div className={styles.workspace}>
   <header className={styles.top}><span>Workspace / <strong>Creator Studio</strong></span><span className={styles.demo}>● DEMO MODE</span></header>
   <section className={styles.hero}>
    <div><p className={styles.eyebrow}>SOCIALRUSH AI / CREATOR STUDIO</p><h1>Create content.<br/><span>Find your next idea.</span></h1><p>Plan, draft and organize your social content in one workspace.</p></div>
    <div className={styles.credit}><span>DEMO CREDIT BALANCE</span><strong data-testid="studio-balance">{ready?state.balance:"—"}<small> / {allocation}</small></strong><progress aria-label="Demo credits remaining" value={ready?state.balance:0} max={allocation}/><p>{unified?"Shared monthly fixture credits":"Fixture credits only"} · no charges</p>{durable?<button type="button" disabled={busy} onClick={refreshClick}>Refresh history</button>:<button type="button" onClick={()=>{setState(initialStudio());setCopyStatus("");}}>Reset demo</button>}</div>
   </section>
   <section aria-labelledby="studio-tools-title"><div className={styles.sectionHead}><h2 id="studio-tools-title">Your creative toolkit</h2><span>4 tools · English fixtures</span></div>
    <div className={styles.tools}>{STUDIO_TOOLS.map(t=><button type="button" key={t.id} className={styles.tool} aria-pressed={toolId===t.id} onClick={()=>{setTool(t.id);setCopyStatus("");}}><span className={styles.toolIcon} aria-hidden="true">{t.icon}</span><strong>{t.name}</strong><small>{t.description}</small><span className={styles.cost}>{t.cost} credit{t.cost===1?"":"s"}</span></button>)}</div>
   </section>
   <section className={styles.editor} aria-label="Generation workspace">
    <form className={styles.panel} onSubmit={generate}>
     <p className={styles.eyebrow}>01 / INPUT</p><h2>{tool.name}</h2><p>Choose a topic and explore a mock result.</p>
     <label htmlFor="studio-topic">Topic or business</label>
     <textarea id="studio-topic" required maxLength={500} value={topic} onChange={e=>setTopic(e.target.value)} placeholder="Example: a local bakery launching a new menu" rows={4}/>
     <small className={styles.counter}>{topic.length}/500</small>
     <label htmlFor="studio-language">Preferred language</label>
     <select id="studio-language" value={language} onChange={e=>setLanguage(e.target.value)}>{STUDIO_LANGUAGES.map(l=><option key={l}>{l}</option>)}</select>
     <small>Language preference is shown; all demo outputs are English.</small>
     <button className={styles.primary} type="submit" disabled={busy||!ready||(!pending.current&&(hasReserved||!entitled||state.balance<tool.cost||!topic.trim()))}>{busy?"Working…":pending.current?"Retry pending request":<>Generate mock content · {tool.cost} credit{tool.cost===1?"":"s"}</>}</button>
     {state.error&&<p role="alert">{state.error}</p>}
     {notice&&<p role="status" data-testid="studio-notice">{notice}</p>}
     {busy&&<p role="status" data-testid="studio-loading">Loading mock workspace…</p>}
     {durable&&ready&&hasReserved&&!pending.current&&<p role="status" data-testid="studio-recovery">A saved request is still reserved. Refresh history after recovery; new generations are paused to avoid another charge.</p>}
     {ready&&!entitled&&<p role="status">Upgrade the demo plan to access this tool.</p>}{ready&&state.balance<tool.cost&&<p role="status">Not enough demo credits for this tool.</p>}
    </form>
    <section className={styles.panel} aria-labelledby="studio-output-title">
     <p className={styles.eyebrow}>02 / OUTPUT</p><h2 id="studio-output-title">Your draft</h2><p>Review and edit your ideas before publishing anywhere.</p>
     <div className={styles.output} aria-live="polite" data-testid="studio-output">{state.output||"Your generated draft will appear here. Select a tool and enter a topic to begin."}</div>
     <button type="button" className={styles.secondary} disabled={!state.output} onClick={copy}>Copy draft</button><small role="status">{copyStatus}</small>
    </section>
   </section>
   <section id="generation-history" className={styles.panel} aria-labelledby="studio-history-title"><div className={styles.sectionHead}><h2 id="studio-history-title">Generation history</h2><span>{durable?"Saved fixture history":"Current session only"}</span></div>
    {state.history.length===0?<p>No generations yet. Your mock drafts will appear here.</p>:<ul className={styles.history}>{(state.history as HistoryRow[]).map(item=><li key={item.id}><div><strong>{item.name}</strong><small>{item.status==="refunded"?"Refunded · Mock failure":item.status==="reserved"?"Reserved · Awaiting result":"Completed · Mock draft"}</small></div><span>{item.status==="refunded"?"+":"−"}{item.cost} credit{item.cost===1?"":"s"}</span><button type="button" disabled={!item.content} onClick={()=>{setState(s=>({...s,output:item.content}));setCopyStatus("");}}>View draft</button></li>)}</ul>}
   </section>
   <footer>SocialRUSH Creator Studio · Preview fixture · No real AI, payments or customer records.</footer>
  </div>
 </main>;
}
