import type { Metadata } from "next";
import { notFound } from "next/navigation";
import GrowthCopilot from "@/components/ai/GrowthCopilot";
import { growthCopilotEnabled } from "@/lib/ai/growth-copilot-fixture.mjs";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"AI Growth Copilot — fixture",robots:{index:false,follow:false}};
export default function GrowthCopilotPreviewPage(){
 if(!growthCopilotEnabled())notFound();
 return <GrowthCopilot durable={process.env.AI_FIXTURE_ONLY==='1'&&process.env.SOCIALRUSH_GROWTH_COPILOT_DURABLE_FIXTURE==='1'}/>;
}
