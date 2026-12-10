import type {Metadata} from "next";
import {notFound} from "next/navigation";
import SubscriptionStudio from "@/components/ai/SubscriptionStudio";
import {subscriptionFixtureEnabled} from "@/lib/ai/subscription-fixture.mjs";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"SocialRUSH subscription — mock fixture",robots:{index:false,follow:false}};
export default function SubscriptionPreview(){
 if(!subscriptionFixtureEnabled())notFound();
 return <SubscriptionStudio/>;
}
