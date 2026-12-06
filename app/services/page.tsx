import type { Metadata } from "next";
import ServicesStaticSections from "@/components/marketing/services/ServicesStaticSections";
import ServicesPageContent from "@/components/marketing/services/ServicesPageContent";
import SocialMediaServicesIndiaAuthority from "@/components/marketing/services/SocialMediaServicesIndiaAuthority";
import GrowthPlatformIndiaAuthority from "@/components/marketing/services/GrowthPlatformIndiaAuthority";
import IndiaGrowthDiscovery from "@/components/marketing/IndiaGrowthDiscovery";
import ConversionDecisionBar from "@/components/marketing/ConversionDecisionBar";
import CrawlPriorityLinks from "@/components/seo/CrawlPriorityLinks";
import InternationalMarketAuthorityLinks from "@/components/seo/InternationalMarketAuthorityLinks";
import BreadcrumbJsonLd from "@/components/seo/BreadcrumbJsonLd";
import { createPageMetadata } from "@/lib/seo/metadata";
import { getLiveServiceFactsBatch } from "@/lib/seo/live-service";
import { activeSmmServices, getServiceById, type SmmService } from "@/lib/smm-service-catalog";
import { socialMediaServicesIndiaKeywords } from "@/lib/seo/social-media-services-intent";
import { growthPlatformIndiaKeywords } from "@/lib/seo/growth-platform-intent";

export const dynamic = "force-dynamic";

export const metadata: Metadata = createPageMetadata({
  title: "SMM Panel India | Compare Social Media Services & INR Plans",
  description:
    "Compare live SocialRUSH services in India for Instagram, YouTube, Facebook, LinkedIn, Telegram, TikTok and X with INR pricing, UPI and dashboard tracking.",
  path: "/services",
  keywords: [
    "social media growth services India",
    "buy Instagram followers India",
    "buy YouTube subscribers India",
    "buy Facebook followers India",
    "Instagram growth services India",
    "YouTube growth services India",
    ...socialMediaServicesIndiaKeywords,
    ...growthPlatformIndiaKeywords,
  ],
});

const servicesFaqs = [
  {
    question: "What is an SMM panel?",
    answer:
      "An SMM panel is a dashboard for comparing and ordering supported social media growth services from one place. On SocialRUSH, you can review the current service, quantity, INR price, public-link requirement and delivery details before checkout.",
  },
  {
    question: "Which social media growth services are available in India?",
    answer:
      "SocialRUSH lists services for Instagram, YouTube, Facebook, LinkedIn, Telegram, TikTok and Twitter/X, with public-link ordering and dashboard tracking.",
  },
  {
    question: "Can I compare Instagram, YouTube and Facebook services before ordering?",
    answer:
      "Yes. The Services page links to detailed service pages and packages so you can compare pricing, delivery estimates, refill information and link requirements before ordering.",
  },
  {
    question: "How should I compare social media growth services in India?",
    answer:
      "Compare the current INR pricing, payment methods, quantity limits, delivery estimates, refill terms, public-link requirements and order tracking for the exact service you need.",
  },
  {
    question: "Can I pay for SocialRUSH services with UPI in India?",
    answer:
      "UPI is supported in the SocialRUSH direct checkout flow. Bank Transfer and USDT (TRC20) may also be available. The payment methods and exact amount displayed at checkout are authoritative.",
  },
  {
    question: "Can agencies and marketing teams use SocialRUSH?",
    answer:
      "Yes. SocialRUSH includes agency workflows for organizing clients, campaigns, saved monthly plans and repeat orders. Final service availability and checkout pricing remain authoritative for every order.",
  },
  {
    question: "Do I need to share a password for any service?",
    answer:
      "No. SocialRUSH services are designed around public profile, post, video, channel, page or group links. Passwords are not required.",
  },
];

type ServicesPageProps = {
  searchParams?: {
    platform?: string;
    service?: string;
    type?: string;
    q?: string;
    search?: string;
  };
};

export default async function ServicesPage({ searchParams }: ServicesPageProps) {
  const liveOnlyCodes = ["instagram-followers", "instagram-saves", "instagram-shares", "youtube-comments", "youtube-watch-hours", "facebook-group-members", "linkedin-followers", "linkedin-usa-connections", "linkedin-usa-post-likes", "linkedin-usa-endorsements", "linkedin-usa-followers", "linkedin-usa-group-members", "linkedin-usa-custom-comments", "linkedin-usa-reposts", "x-followers", "twitter-likes", "twitter-views", "twitter-retweets", "twitter-crypto-followers", "twitter-crypto-likes", "twitter-crypto-retweets", "twitter-crypto-custom-comments", "telegram-post-views", "telegram-post-reactions", "telegram-poll-votes", "tiktok-followers", "tiktok-likes", "tiktok-views", "tiktok-custom-comments", "tiktok-story-views", "tiktok-saves"] as const;
  const databaseNames: Partial<Record<(typeof liveOnlyCodes)[number], string>> = { "instagram-followers": "Instagram Real Followers", "linkedin-followers": "LinkedIn Profile Followers" };
  const liveFacts = await getLiveServiceFactsBatch(liveOnlyCodes.flatMap(code => {
    const service = getServiceById(code);
    return service ? [{ platform: service.platform, name: databaseNames[code] ?? service.name, code }] : [];
  }));
  const resolvedLiveServices = liveOnlyCodes.map((code): SmmService | null => {
    const fallback = getServiceById(code);
    if (!fallback) return null;
    const live = liveFacts.get(code);
    if (!live?.available || !Number.isFinite(live.rate) || live.rate <= 0 || live.min <= 0 || live.max < live.min) return null;
    return {
      ...fallback,
      // This entry was verified against the active live catalog above.
      // The public card may show its fetched rate; checkout still revalidates.
      requiresLiveCatalogFacts: false,
      pricePer1000: live.rate,
      minQuantity: live.min,
      maxQuantity: live.max,
      deliveryTime: live.deliveryTime,
      refillPolicy: live.refillPolicy,
      qualityType: live.qualityType,
      importantInstruction: live.importantInstruction,
    } satisfies SmmService;
  });
  const liveServices = resolvedLiveServices.filter((service): service is SmmService => service !== null);
  const serviceCatalog = activeSmmServices.map((service) => liveServices.find((live) => live.code === service.code) ?? service).filter((service) => !service.requiresLiveCatalogFacts || liveServices.some((live) => live.code === service.code));
  return (
    <>
      <BreadcrumbJsonLd items={[{ name: "Home", path: "/" }, { name: "Services", path: "/services" }]} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: servicesFaqs.map((faq) => ({
              "@type": "Question",
              name: faq.question,
              acceptedAnswer: { "@type": "Answer", text: faq.answer },
            })),
          }),
        }}
      />
      <ServicesPageContent
        initialPlatformParam={searchParams?.platform}
        initialTypeParam={searchParams?.type ?? searchParams?.service}
        initialSearchParam={searchParams?.q ?? searchParams?.search}
        staticSections={<ServicesStaticSections platformServiceCounts={Object.fromEntries(["instagram", "youtube", "facebook", "linkedin", "telegram", "tiktok", "x"].map(platform => [platform, serviceCatalog.filter(service => service.platform === platform).length])) as Record<SmmService["platform"], number>} />}
        serviceCatalog={serviceCatalog}
      >
        <GrowthPlatformIndiaAuthority />
        <SocialMediaServicesIndiaAuthority />
        <ConversionDecisionBar />
        <IndiaGrowthDiscovery />
        <InternationalMarketAuthorityLinks />
        <CrawlPriorityLinks />
      </ServicesPageContent>
    </>
  );
}
