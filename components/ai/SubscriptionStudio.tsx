"use client";
import {useState} from "react";
import {SUBSCRIPTION_PLANS,initialSubscription,subscriptionView,applySubscriptionEvent} from "@/lib/ai/subscription-fixture.mjs";
import base from "./GrowthCopilot.module.css";
import styles from "./SubscriptionStudio.module.css";
const labels:Record<string,string>={"basic-tools":"Basic AI tools","creator-studio":"Creator Studio","growth-copilot":"Growth Copilot","agency-preview":"Future Agency workspace (preview)"};
const tools=[{id:"caption",name:"Caption · 1 credit",feature:"basic-tools"},{id:"reel-script",name:"Reel script · 2 credits",feature:"creator-studio"},{id:"content-calendar",name:"Content calendar · 5 credits",feature:"creator-studio"},{id:"growth-plan",name:"Growth plan · 10 credits",feature:"growth-copilot"}];
const money=(paise:number)=>"₹"+(paise/100).toLocaleString("en-IN");
type Input={action:string;planId?:string;outcome?:string;tool?:string};
export default function SubscriptionStudio(){
 const [state,setState]=useState(initialSubscription);
 const [selected,setSelected]=useState<string|null>(null);
 const [notice,setNotice]=useState("");
 const [error,setError]=useState("");
 const view=subscriptionView(state);
 const target=SUBSCRIPTION_PLANS.find(p=>p.id===selected);
 function run(input:Input){
  setError("");setNotice("");
  try{
   const next=applySubscriptionEvent(state,{...input,eventId:crypto.randomUUID()});
   setState(next);setSelected(null);
   const event=next.events.at(-1);
   setNotice(event?.outcome==="failed"?"Simulated payment failed. No money charged.":event?.outcome==="canceled"?"Mock period ended. Free plan restored.":"Mock event applied. No money charged.");
  }catch(e){setError(e instanceof Error?e.message:"FIXTURE_UNAVAILABLE");}
 }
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
    <div className={base.metric}><span>ACTIVE DEMO PLAN</span><strong data-testid="subscription-plan">{view.planName}</strong><small>{view.cancelAtEnd?"Cancellation scheduled":view.status==="payment_failed"?"Renewal failed · Free fallback":view.status==="canceled"?"Canceled · Free fallback":"Active fixture"}</small><small>Mock period: {view.periodStart} – {view.periodEnd}</small></div>
   </section>
   <section id="plans" className={base.panel}><p className={base.eyebrow}>01 / PRICING</p><h2>Choose a monthly plan</h2><p>Proposed INR prices. Taxes, proration and production payment terms are not modeled.</p>
    <div className={styles.plans}>{SUBSCRIPTION_PLANS.map(plan=><article key={plan.id} className={styles.plan} data-current={plan.id===view.planId}>
     <span className={styles.planLabel}>{plan.id===view.planId?"CURRENT DEMO PLAN":plan.id==="business"?"GROWTH WORKSPACE":"PROPOSED PLAN"}</span>
     <h3>{plan.name}</h3><div className={styles.price}>{money(plan.pricePaise)}<small>/mo</small></div><strong>{plan.credits} monthly AI credits</strong>
     <ul>{plan.features.map(feature=><li key={feature}>✓ {labels[feature]}</li>)}</ul>
     <button className={base.primary} type="button" disabled={plan.pricePaise<=view.pricePaise} onClick={()=>{setSelected(plan.id);setError("");setNotice("");}}>{plan.id===view.planId?"Current plan":plan.pricePaise<view.pricePaise?"Lower plan unavailable":"Preview "+plan.name+" checkout"}</button>
    </article>)}</div>
   </section>
   {target&&<section className={base.panel} aria-labelledby="checkout-title"><p className={base.eyebrow}>02 / SIMULATED CHECKOUT</p><h2 id="checkout-title">{target.name} mock checkout</h2><div className={styles.summary}><span>Illustrative monthly quote</span><strong>{money(target.pricePaise)}</strong><span>Actual charge</span><strong>₹0</strong></div><p>Success changes only this local fixture. Upgrades keep credits already used in the current mock month. No card or UPI data is collected.</p><div className={styles.actions}><button type="button" className={base.primary} onClick={()=>run({action:"checkout",planId:target.id,outcome:"success"})}>Simulate successful checkout</button><button type="button" onClick={()=>run({action:"checkout",planId:target.id,outcome:"failed"})}>Simulate failed checkout</button><button type="button" onClick={()=>setSelected(null)}>Close preview</button></div></section>}
   <section id="credits" className={base.panel}><p className={base.eyebrow}>03 / ENTITLEMENTS</p><h2>Credits and feature access</h2><div className={styles.creditGrid}><div className={base.metric}><span>AVAILABLE CREDITS</span><strong data-testid="subscription-credits">{view.remaining} / {view.allocation}</strong><progress aria-label="Remaining demo credits" max={view.allocation} value={view.remaining}/><small>{view.used} used this mock month</small></div><div className={styles.access}>{Object.entries(labels).map(([id,label])=><div key={id}><span>{label}</span><strong data-testid={"entitlement-"+id}>{view.features.includes(id)?"Included":"Locked"}</strong></div>)}</div></div>
    <p>Try synthetic usage (no real content generation).</p><div className={styles.actions}>{tools.map(tool=><button type="button" key={tool.id} disabled={!view.features.includes(tool.feature)} onClick={()=>run({action:"consume",tool:tool.id})}>{tool.name}</button>)}</div>
   </section>
   <section id="lifecycle" className={base.panel}><p className={base.eyebrow}>04 / LIFECYCLE SIMULATOR</p><h2>Manage your mock subscription</h2><p>Advance one fictional calendar month to test renewal, expiry and credit reset. Cancellation takes effect at the end of the current month. Failed paid renewal returns to Free with 10 credits.</p><div className={styles.actions}><button type="button" className={base.primary} onClick={()=>run({action:"renew",outcome:"success"})}>Simulate next month</button><button type="button" disabled={view.planId==="free"||view.cancelAtEnd} onClick={()=>run({action:"renew",outcome:"failed"})}>Simulate failed renewal</button><button type="button" disabled={view.planId==="free"||view.cancelAtEnd} onClick={()=>run({action:"cancel"})}>Schedule cancellation</button><button type="button" disabled={!view.cancelAtEnd} onClick={()=>run({action:"resume"})}>Keep subscription</button><button type="button" onClick={()=>{setState(initialSubscription());setSelected(null);setNotice("Local fixture reset.");setError("");}}>Reset demo</button></div>
    {notice&&<p role="status" data-testid="subscription-notice">{notice}</p>}{error&&<p role="alert" data-testid="subscription-error">{error}</p>}
   </section>
   <section id="history" className={base.panel}><p className={base.eyebrow}>05 / EVENT HISTORY</p><h2>Mock subscription activity</h2>{view.history.length===0?<p>No events yet.</p>:<ol className={styles.history}>{[...view.history].reverse().map(event=><li key={event.eventId}><div><strong>{event.action} · {event.outcome}</strong><small>{event.planId} · mock month {event.cycle+1}</small></div><div><small>Quote {money(event.quotedPaise)}</small><strong>Charged ₹0</strong></div></li>)}</ol>}</section>
   <footer>Mock-only subscription simulator. Refresh resets local state. No payment, wallet, actual AI usage, invoices or live feature access.</footer>
  </div>
 </main>;
}
