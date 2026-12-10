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
 return <CreatorStudio />;
}
