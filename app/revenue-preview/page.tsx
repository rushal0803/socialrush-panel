import type {Metadata} from "next";
import {notFound} from "next/navigation";
import RevenueStudio from "@/components/ai/RevenueStudio";
import {revenueFixtureEnabled,readRevenueFixture} from "@/lib/ai/revenue-fixture.mjs";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"SocialRUSH Revenue Intelligence — mock fixture",robots:{index:false,follow:false}};
export default function RevenuePreview(){
 if(!revenueFixtureEnabled())notFound();
 // Server-selected synthetic identity. No real owner session or public API.
 const report=readRevenueFixture(process.env,{id:"synthetic-owner",role:"owner",blocked:false});
 return <RevenueStudio report={report} durable={process.env.SOCIALRUSH_REVENUE_DURABLE_FIXTURE==='1'}/>;
}
