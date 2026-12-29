import type { Metadata } from "next";
import { Suspense } from "react";
import PublicShell from "@/components/marketing/PublicShell";
import { GrowthPlannerTool } from "@/components/marketing/GrowthTools";
import { createPageMetadata } from "@/lib/seo/metadata";
export const metadata: Metadata = createPageMetadata({ title: "Social Media Growth Planner | SocialRUSH", description: "Build a practical social media growth plan using active SocialRUSH services, current catalog pricing and your budget.", path: "/tools/social-media-growth-planner", keywords: ["social media growth planner", "Instagram growth planner", "social media marketing budget calculator"] });
export default function Page() { return <PublicShell><Suspense fallback={<main className="min-h-screen bg-[#080a10] px-5 py-12 text-white"><p role="status" className="mx-auto max-w-5xl">Loading the growth planner. Choose a platform, goal and budget to explore catalog estimates; results are not guaranteed.</p></main>}><GrowthPlannerTool /></Suspense></PublicShell>; }
