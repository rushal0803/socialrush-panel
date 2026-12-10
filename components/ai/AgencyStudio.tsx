"use client";
import {useState,type FormEvent} from "react";
import {initialAgency,agencyView,applyAgencyEvent,AGENCY_PLATFORMS} from "@/lib/ai/agency-fixture.mjs";
import base from "./GrowthCopilot.module.css";
import styles from "./AgencyStudio.module.css";
type Input={action:string;clientId?:string;name?:string;platform?:string;goal?:string;memberId?:string;role?:string};
const fmt=(v:number)=>v.toLocaleString("en-IN");
export default function AgencyStudio(){
 const [state,setState]=useState(()=>initialAgency());
 const [memberId,setMemberId]=useState("owner");
 const [clientId,setClientId]=useState("bakery");
 const [name,setName]=useState("");
 const [platform,setPlatform]=useState("Instagram");
 const [goal,setGoal]=useState("");
 const [notice,setNotice]=useState("");
 const [error,setError]=useState("");
 const actor={agencyId:"agency-a",memberId,blocked:false};
 const view=agencyView(state,actor);
 const client=view.clients.find(c=>c.id===clientId);
 function run(input:Input){
  setError("");setNotice("");
  try{const next=applyAgencyEvent(state,actor,{...input,eventId:crypto.randomUUID()});setState(next);setNotice("Mock "+input.action+" saved for this session.");return true;}
  catch(e){setError(e instanceof Error?e.message:"FIXTURE_UNAVAILABLE");return false;}
 }
 function add(e:FormEvent<HTMLFormElement>){e.preventDefault();const id=crypto.randomUUID();if(run({action:"addClient",clientId:id,name,platform,goal})){setClientId(id);setName("");setGoal("");}}
 return <main className={base.shell}>
  <aside className={base.sidebar}>
   <div className={base.brand}><span className={base.logo} aria-hidden="true">S</span><div>Social<span>RUSH</span><small>Agency workspace</small></div></div>
   <nav aria-label="Agency sections"><p>AGENCY PRO</p><a href="#overview">Overview</a><a href="#clients">Client portfolio</a><a href="#reports">Growth reports</a><a href="#team">Team access</a><a href="#activity">Activity</a></nav>
   <div className={base.sideNote}>Isolated demo<small>All clients, team members and metrics are fictional.</small></div>
  </aside>
  <div className={base.workspace}>
   <header className={base.top}><span>Workspace / <strong>Agency Pro</strong></span><span className={base.demo}>MOCK AGENCY</span></header>
   <section className={base.hero} id="overview">
    <div><p className={base.eyebrow}>SOCIALRUSH AI / AGENCY PRO</p><h1>One workspace.<br/><span>Every client.</span></h1><p>Manage a synthetic portfolio, review growth reports and simulate team permissions. Agency plan access is a local fixture, not a paid subscription.</p></div>
    <div className={base.metric}><span>DEMO AGENCY CREDITS</span><strong data-testid="agency-credits">{view.remaining} / {view.allocation}</strong><progress aria-label="Agency credits remaining" max={view.allocation} value={view.remaining}/><small>Separate from real AI and wallet balances</small></div>
   </section>
   <section className={styles.stats} aria-label="Portfolio metrics">
    <div className={base.panel}><small>Active clients</small><strong data-testid="agency-client-count">{view.totals.clients}</strong></div>
    <div className={base.panel}><small>Sample reach</small><strong>{fmt(view.totals.reach)}</strong></div>
    <div className={base.panel}><small>Sample inquiries</small><strong>{fmt(view.totals.leads)}</strong></div>
   </section>
   <section className={base.panel}><p className={base.eyebrow}>DEMO IDENTITY</p><h2>Preview role permissions</h2><label htmlFor="agency-member">Synthetic team identity</label><select id="agency-member" value={memberId} onChange={e=>{setMemberId(e.target.value);setError("");setNotice("");}}>{view.members.map(m=><option key={m.id} value={m.id}>{m.name} ({m.role})</option>)}</select><p>Current role: <strong data-testid="agency-role">{view.role}</strong>. Switching identities here is a test-only capability, not live authentication.</p></section>
   <section className={base.panel} id="clients"><p className={base.eyebrow}>01 / PORTFOLIO</p><h2>Client management</h2>
    <form onSubmit={add} className={styles.form}><div><label htmlFor="agency-name">Synthetic client name</label><input id="agency-name" maxLength={80} required disabled={!view.permissions.manageClients} value={name} onChange={e=>setName(e.target.value)}/></div><div><label htmlFor="agency-platform">Platform</label><select id="agency-platform" disabled={!view.permissions.manageClients} value={platform} onChange={e=>setPlatform(e.target.value)}>{AGENCY_PLATFORMS.map(p=><option key={p}>{p}</option>)}</select></div><div><label htmlFor="agency-goal">Growth objective</label><input id="agency-goal" maxLength={100} required disabled={!view.permissions.manageClients} value={goal} onChange={e=>setGoal(e.target.value)}/></div><button type="submit" className={base.primary} disabled={!view.permissions.manageClients||view.clients.length>=25}>Add demo client</button></form>
    <div className={styles.clients}>{view.clients.map(c=><article key={c.id} className={styles.client} data-current={c.id===clientId}><div><small>{c.platform} · {c.archived?"Archived":"Active"}</small><h3>{c.name}</h3><p>{c.goal}</p></div><div className={styles.actions}><button type="button" aria-label={"View "+c.name+" report"} onClick={()=>setClientId(c.id)}>View report</button><button type="button" disabled={!view.permissions.manageClients} aria-label={(c.archived?"Restore ":"Archive ")+c.name} onClick={()=>run({action:c.archived?"restoreClient":"archiveClient",clientId:c.id})}>{c.archived?"Restore":"Archive"}</button></div></article>)}</div>
   </section>
   <section id="reports" className={base.panel}><p className={base.eyebrow}>02 / CLIENT REPORT</p><h2>{client?client.name+" — growth report":"Select a client"}</h2>{client&&<><p>Fictional 30-day snapshot. These are example values, not live analytics or predicted results.</p><div className={styles.reportGrid}>{[{label:"Reach",value:fmt(client.report.reach)},{label:"Interactions",value:fmt(client.report.interactions)},{label:"Inquiries",value:fmt(client.report.leads)},{label:"Reach change",value:client.report.reachChange===null?"N/A":client.report.reachChange+"%"},{label:"Interactions / reach",value:client.report.interactionRate===null?"N/A":client.report.interactionRate+"%"}].map(m=><div key={m.label} className={styles.reportMetric}><small>{m.label}</small><strong>{m.value}</strong></div>)}</div><div className={styles.actions}><button type="button" className={base.primary} disabled={client.archived||!view.permissions.useCredits||view.remaining<5} onClick={()=>run({action:"generateReport",clientId:client.id})}>Save mock report · 5 credits</button></div><p>Report event records a synthetic usage charge of 5 demo credits. Metrics are unchanged; no real AI is invoked.</p></>}</section>
   <section id="team" className={base.panel}><p className={base.eyebrow}>03 / TEAM ROLES</p><h2>Team access</h2><p>Owner manages clients and roles. Manager manages clients and reports. Analyst is read-only.</p><div className={styles.team}>{view.members.map(m=><div key={m.id}><strong>{m.name}</strong>{m.role==="owner"?<span>Owner (protected)</span>:<select aria-label={m.name+" role"} disabled={!view.permissions.manageTeam} value={m.role} onChange={e=>run({action:"setRole",memberId:m.id,role:e.target.value})}><option value="manager">Manager</option><option value="analyst">Analyst</option></select>}</div>)}</div>{notice&&<p role="status" data-testid="agency-notice">{notice}</p>}{error&&<p role="alert" data-testid="agency-error">{error}</p>}</section>
   <section id="activity" className={base.panel}><p className={base.eyebrow}>04 / ACTIVITY</p><h2>Mock workspace history</h2>{view.events.length?<ul className={styles.history}>{[...view.events].reverse().map(e=><li key={e.id}>{e.action}{e.clientId?" · "+(view.clients.find(c=>c.id===e.clientId)?.name||"Client"):""}</li>)}</ul>:<p>No events yet.</p>}</section>
   <footer>Fictional data only. No real client accounts, team invitations, social analytics, AI, payments or database writes. Reload resets this workspace.</footer>
  </div>
 </main>;
}
