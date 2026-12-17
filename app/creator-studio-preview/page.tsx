import type { Metadata } from "next";
import { notFound } from "next/navigation";
import CreatorStudio from "@/components/ai/CreatorStudio";
import { studioEnabled } from "@/lib/ai/creator-studio-fixture.mjs";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
 title: "AI Creator Studio — fixture",
 robots: { index: false, follow: false },
};
export default function CreatorStudioPreviewPage(){
 if(!studioEnabled())notFound();
 const durable = !process.env.VERCEL_ENV && process.env.AI_FIXTURE_ONLY === "1" &&
   process.env.SOCIALRUSH_CREATOR_STUDIO_DURABLE_FIXTURE === "1" && process.env.NEXT_PUBLIC_SUPABASE_URL === "http://localhost:3001";
 return <CreatorStudio durable={durable} />;
}
