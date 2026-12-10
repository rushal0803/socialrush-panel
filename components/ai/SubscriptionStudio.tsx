"use client";
import {useState,useCallback,useEffect,useRef} from "react";
import {SUBSCRIPTION_PLANS,initialSubscription,subscriptionView,applySubscriptionEvent} from "@/lib/ai/subscription-fixture.mjs";
import base from "./GrowthCopilot.module.css";
import styles from "./SubscriptionStudio.module.css";
const labels:Record<string,string>={"basic-tools":"Basic AI tools","creator-studio":"Creator Studio","growth-copilot":"Growth Copilot","agency-preview":"Future Agency workspace (preview)"};
const tools=[{id:"caption",name:"Caption · 1 credit",feature:"basic-tools"},{id:"reel-script",name:"Reel script · 2 credits",feature:"creator-studio"},{id:"content-calendar",name:"Content calendar · 5 credits",feature:"creator-studio"},{id:"growth-plan",name:"Growth plan · 10 credits",feature:"growth-copilot"}];
const money=(paise:number)=>"₹"+(paise/100).toLocaleString("en-IN");
type Input={action:string;planId?:string;outcome?:string;tool?:string};
type View=ReturnType<typeof subscriptionView>&{revision:number;unifiedCredits?:{allocation:number;used:number;remaining:number;planId:string;cycle:number}};
type Pending={event:Input&{eventId:string};revision:number};
const endpoint="/api/ai/subscription-fixture";
export default function SubscriptionStudio({durable=false}:{durable?:boolean}){
 const [state,setState]=useState(initialSubscription);
 const [selected,setSelected]=useState<string|null>(null);
 const [notice,setNotice]=useState("");
 const [error,setError]=useState("");
 const [saved,setSaved]=useState<View|null>(null);
 const [busy,setBusy]=useState(durable);
 const [ready,setReady]=useState(!durable);
 const pending=useRef<Pending|null>(null);
 const locked=useRef(false);
 const view:View=saved||{...subscriptionView(state),revision:0};
 const apply=useCallback((value:View)=>{
  const p=SUBSCRIPTION_PLANS.find(x=>x.id===value?.planId);
  if(!p||value.mock!==true||value.chargedPaise!==0||value.allocation!==p.credits||value.pricePaise!==p.pricePaise||!Number.isInteger(value.used)||value.used<0||value.used>p.credits||value.remaining!==p.credits-value.used||!Array.isArray(value.history)||!Number.isInteger(value.revision)||value.revision!==value.history.length||value.revision>200)throw Error("INVALID_SNAPSHOT");
  setSaved(value);setReady(true);
  if(pending.current&&value.history.some(e=>e.eventId===pending.current?.event.eventId))pending.current=null;
 },[]);
 const read=useCallback(async(signal?:AbortSignal)=>{
  const r=await fetch(endpoint,{cache:"no-store",signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)});
  const data=await r.json();if(!r.ok||data.mock!==true)throw Error("SUBSCRIPTION_UNAVAILABLE");if(!signal?.aborted)apply(data.subscription);
 },[apply]);
 const clear=useCallback(()=>{setReady(false);setSaved(null);setSelected(null);},[]);
 useEffect(()=>{if(!durable)return;const c=new AbortController();read(c.signal).catch(()=>{if(!c.signal.aborted){clear();setError("Saved subscription unavailable. Refresh to retry.");}}).finally(()=>{if(!c.signal.aborted)setBusy(false);});return()=>c.abort();},[durable,read,clear]);
 async function refresh(){if(locked.current)return;locked.current=true;setBusy(true);setError("");try{await read();setNotice("Saved subscription refreshed.");}catch{clear();setError("Saved subscription unavailable. Refresh to retry.");}finally{locked.current=false;setBusy(false);}}
 async function send(input:Pending){
  if(locked.current||!ready)return;
  locked.current=true;setBusy(true);setError("");setNotice("");pending.current=input;
  try{
   const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input),cache:"no-store",signal:AbortSignal.timeout(15000)});
   const data=await r.json();
   if(r.ok&&data.mock===true){apply(data.subscription);pending.current=null;setSelected(null);setNotice("Mock event saved. No money charged.");}
   else{if(r.status<500&&r.status!==429)pending.current=null;setSelected(null);setError(r.status===409?"Subscription changed. Review refreshed state.":"Mock event not confirmed. Review saved state.");await read();}
  }catch{setSelected(null);setError("Connection interrupted. Review saved state.");try{await read();}catch{clear();setError("Saved subscription unavailable. Refresh to retry.");}}
  finally{locked.current=false;setBusy(false);}
 }
 const blocked=busy||!ready||Boolean(pending.current);
 const target=SUBSCRIPTION_PLANS.find(p=>p.id===selected);
 function run(input:Input){
  if(durable){if(!blocked)void send({event:{...input,eventId:crypto.randomUUID()},revision:view.revision});return;}
  setError("");setNotice("");
  try{
   const next=applySubscriptionEvent(state,{...input,eventId:crypto.randomUUID()});
   setState(next);setSelected(null);
   const event=next.events.at(-1);
   setNotice(event?.outcome==="failed"?"Simulated payment failed. No money charged.":event?.outcome==="canceled"?"Mock period ended. Free plan restored.":"Mock event applied. No money charged.");
  }catch(e){setError(e instanceof Error?e.message:"FIXTURE_UNAVAILABLE");}
 }
 if(durable&&!ready)return <main className={base.shell}><div className={base.workspace}><h1>Subscription Studio</h1><p role="status">{busy?"Loading saved subscription…":"Saved subscription unavailable."}</p>{error&&<p role="alert" data-testid="subscription-error">{error}</p>}<button type="button" className={base.primary} disabled={busy} onClick={refresh}>Refresh saved subscription</button></div></main>;
 return <main className={base.shell}>
  <aside className={base.sidebar}>
   <div className={base.brand}><span className={base.logo} aria-hidden="true">S</span><div>Social<span>RUSH</span><small>AI workspace</small></div></div>
   <nav aria-label="Subscription sections"><p>SUBSCRIPTION STUDIO</p><a href="#plans">Compare plans</a><a href="#credits">Credits and access</a><a href="#lifecycle">Billing simulator</a><a href="#history">Mock event history</a></nav>
   <div className={base.sideNote}>Local fixture only<small>No connected billing provider.</small></div>
  </aside>
  <div className={base.workspace}>
   <header className={base.top}><span>Workspace / <strong>Subscription</strong></span><span className={base.demo}>MOCK BILLING</span></header>
   <section className={base.hero}>
    <div><p className={base.eyebrow}>SOCIALRUSH AI / PLANS</p><h1>Tools to grow.<br/><span>Room to scale.</span></h1><p>Explore proposed monthly AI plans in a safe subscription simulator. No actual charges or live entitlements.</p></div>
    <div className={base.metric}><span>ACTIVE DEMO PLAN</span><strong data-testid="subscription-plan">{view.planName}</strong><small>{view.cancelAtEnd?"Cancellation scheduled":view.status==="payment_failed"?"Renewal failed · Free fallback":view.status==="canceled"?"Canceled · Free fallback":"Active fixture"}</small><small>{durable?"Saved fixture subscription":"Session-only subscription"}</small><small>Mock period: {view.periodStart} – {view.periodEnd}</small></div>
   </section>
   <section id="plans" className={base.panel}><p className={base.eyebrow}>01 / PRICING</p><h2>Choose a monthly plan</h2><p>Proposed INR prices. Taxes, proration and production payment terms are not modeled.</p>
    <div className={styles.plans}>{SUBSCRIPTION_PLANS.map(plan=><article key={plan.id} className={styles.plan} data-current={plan.id===view.planId}>
     <span className={styles.planLabel}>{plan.id===view.planId?"CURRENT DEMO PLAN":plan.id==="business"?"GROWTH WORKSPACE":"PROPOSED PLAN"}</span>
     <h3>{plan.name}</h3><div className={styles.price}>{money(plan.pricePaise)}<small>/mo</small></div><strong>{plan.credits} monthly AI credits</strong>
     <ul>{plan.features.map(feature=><li key={feature}>✓ {labels[feature]}</li>)}</ul>
     <button className={base.primary} type="button" disabled={blocked||plan.pricePaise<=view.pricePaise} onClick={()=>{setSelected(plan.id);setError("");setNotice("");}}>{plan.id===view.planId?"Current plan":plan.pricePaise<view.pricePaise?"Lower plan unavailable":"Preview "+plan.name+" checkout"}</button>
    </article>)}</div>
   </section>
   {target&&<section className={base.panel} aria-labelledby="checkout-title"><p className={base.eyebrow}>02 / SIMULATED CHECKOUT</p><h2 id="checkout-title">{target.name} mock checkout</h2><div className={styles.summary}><span>Illustrative monthly quote</span><strong>{money(target.pricePaise)}</strong><span>Actual charge</span><strong>₹0</strong></div><p>Success changes only this local fixture. Upgrades keep credits already used in the current mock month. No card or UPI data is collected.</p><div className={styles.actions}><button type="button" className={base.primary} disabled={blocked} onClick={()=>run({action:"checkout",planId:target.id,outcome:"success"})}>Simulate successful checkout</button><button type="button" disabled={blocked} onClick={()=>run({action:"checkout",planId:target.id,outcome:"failed"})}>Simulate failed checkout</button><button type="button" onClick={()=>setSelected(null)}>Close preview</button></div></section>}
   <section id="credits" className={base.panel}><p className={base.eyebrow}>03 / ENTITLEMENTS</p><h2>Credits and feature access</h2><div className={styles.creditGrid}><div className={base.metric}><span>AVAILABLE CREDITS</span><strong data-testid="subscription-credits">{view.remaining} / {view.allocation}</strong><progress aria-label="Remaining demo credits" max={view.allocation} value={view.remaining}/><small>{view.used} used this mock month</small></div><div className={styles.access}>{Object.entries(labels).map(([id,label])=><div key={id}><span>{label}</span><strong data-testid={"entitlement-"+id}>{view.features.includes(id)?"Included":"Locked"}</strong></div>)}</div></div>
    {view.unifiedCredits?<p>Monthly credits are shared across actual mock tool requests. Use Creator Studio, Growth Copilot or Agency Pro to spend credits; standalone simulated usage is disabled.</p>:<><p>Try synthetic usage (no real content generation).</p><div className={styles.actions}>{tools.map(tool=><button type="button" key={tool.id} disabled={blocked||!view.features.includes(tool.feature)} onClick={()=>run({action:"consume",tool:tool.id})}>{tool.name}</button>)}</div></>}
   </section>
   <section id="lifecycle" className={base.panel}><p className={base.eyebrow}>04 / LIFECYCLE SIMULATOR</p><h2>Manage your mock subscription</h2><p>Advance one fictional calendar month to test renewal, expiry and credit reset. Cancellation takes effect at the end of the current month. Failed paid renewal returns to Free with 10 credits.</p><div className={styles.actions}><button type="button" className={base.primary} onClick={()=>run({action:"renew",outcome:"success"})}>Simulate next month</button><button type="button" disabled={blocked||view.planId==="free"||view.cancelAtEnd} onClick={()=>run({action:"renew",outcome:"failed"})}>Simulate failed renewal</button><button type="button" disabled={view.planId==="free"||view.cancelAtEnd} onClick={()=>run({action:"cancel"})}>Schedule cancellation</button><button type="button" disabled={blocked||!view.cancelAtEnd} onClick={()=>run({action:"resume"})}>Keep subscription</button>{durable?<button type="button" disabled={busy} onClick={refresh}>Refresh saved subscription</button>:<button type="button" onClick={()=>{setState(initialSubscription());setSelected(null);setNotice("Local fixture reset.");setError("");}}>Reset demo</button>}{durable&&pending.current&&<button type="button" disabled={busy} onClick={()=>{if(pending.current)void send(pending.current);}}>Retry same mock event</button>}</div>
    {notice&&<p role="status" data-testid="subscription-notice">{notice}</p>}{error&&<p role="alert" data-testid="subscription-error">{error}</p>}
   </section>
   <section id="history" className={base.panel}><p className={base.eyebrow}>05 / EVENT HISTORY</p><h2>Mock subscription activity</h2>{view.history.length===0?<p>No events yet.</p>:<ol className={styles.history}>{[...view.history].reverse().map(event=><li key={event.eventId}><div><strong>{event.action} · {event.outcome}</strong><small>{event.planId} · mock month {event.cycle+1}</small></div><div><small>Quote {money(event.quotedPaise)}</small><strong>Charged ₹0</strong></div></li>)}</ol>}</section>
   <footer>Mock-only subscription simulator. {durable?"Synthetic subscription and history persist in disposable PostgreSQL.":"Refresh resets local state."} No payment, wallet, actual AI usage, invoices or live feature access.</footer>
  </div>
 </main>;
}
