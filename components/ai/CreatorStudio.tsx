"use client";
import { useState, type FormEvent } from "react";
import { STUDIO_TOOLS, STUDIO_LANGUAGES, initialStudio, generateStudio } from "@/lib/ai/creator-studio-fixture.mjs";
import styles from "./CreatorStudio.module.css";

export default function CreatorStudio(){
 const [toolId,setTool]=useState("caption");
 const [topic,setTopic]=useState("");
 const [language,setLanguage]=useState("English");
 const [state,setState]=useState(initialStudio);
 const [copyStatus,setCopyStatus]=useState("");
 const tool=STUDIO_TOOLS.find(t=>t.id===toolId)!;
 function generate(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setCopyStatus("");setState(s=>generateStudio(s,toolId,topic,language));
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
    <div className={styles.credit}><span>DEMO CREDIT BALANCE</span><strong data-testid="studio-balance">{state.balance}<small> / 10</small></strong><progress aria-label="Demo credits remaining" value={state.balance} max={10}/><p>Fixture credits only · no charges</p><button type="button" onClick={()=>{setState(initialStudio());setCopyStatus("");}}>Reset demo</button></div>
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
     <button className={styles.primary} type="submit" disabled={state.balance<tool.cost||!topic.trim()}>Generate mock content · {tool.cost} credit{tool.cost===1?"":"s"}</button>
     {state.error&&<p role="alert">{state.error}</p>}
     {state.balance<tool.cost&&<p role="status">Not enough demo credits for this tool.</p>}
    </form>
    <section className={styles.panel} aria-labelledby="studio-output-title">
     <p className={styles.eyebrow}>02 / OUTPUT</p><h2 id="studio-output-title">Your draft</h2><p>Review and edit your ideas before publishing anywhere.</p>
     <div className={styles.output} aria-live="polite" data-testid="studio-output">{state.output||"Your generated draft will appear here. Select a tool and enter a topic to begin."}</div>
     <button type="button" className={styles.secondary} disabled={!state.output} onClick={copy}>Copy draft</button><small role="status">{copyStatus}</small>
    </section>
   </section>
   <section id="generation-history" className={styles.panel} aria-labelledby="studio-history-title"><div className={styles.sectionHead}><h2 id="studio-history-title">Generation history</h2><span>Current session only</span></div>
    {state.history.length===0?<p>No generations yet. Your mock drafts will appear here.</p>:<ul className={styles.history}>{state.history.map(item=><li key={item.id}><div><strong>{item.name}</strong><small>Completed · Mock draft</small></div><span>−{item.cost} credit{item.cost===1?"":"s"}</span><button type="button" onClick={()=>{setState(s=>({...s,output:item.content}));setCopyStatus("");}}>View draft</button></li>)}</ul>}
   </section>
   <footer>SocialRUSH Creator Studio · Preview fixture · No real AI, payments or saved customer records.</footer>
  </div>
 </main>;
}
