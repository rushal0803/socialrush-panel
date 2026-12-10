import type {Metadata} from "next";
import {notFound} from "next/navigation";
import AgencyStudio from "@/components/ai/AgencyStudio";
import {agencyFixtureEnabled} from "@/lib/ai/agency-fixture.mjs";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"SocialRUSH Agency Pro — mock fixture",robots:{index:false,follow:false}};
export default function AgencyPreview(){if(!agencyFixtureEnabled())notFound();return <AgencyStudio durable={process.env.AI_FIXTURE_ONLY==='1'&&process.env.SOCIALRUSH_AGENCY_DURABLE_FIXTURE==='1'}/>;}
