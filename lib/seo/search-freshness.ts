export const PHASE5_SIGNIFICANT_UPDATE = "2026-09-27";
export const PHASE5_AGENCY_RESELLER_UPDATE = "2026-09-28";
export const PHASE5_SOCIAL_GROWTH_UPDATE = "2026-09-28";
export const PHASE5_SOCIAL_SERVICES_UPDATE = "2026-09-28";
export const PHASE5_PLATFORM_SMM_UPDATE = "2026-09-28";
export const PHASE5_PRICING_INTENT_UPDATE = "2026-09-28";
export const PHASE5_SAFE_ORDERING_UPDATE = "2026-09-28";
export const PHASE6_TOOLS_UPDATE = "2026-09-28";
const DEC_2026_INDIA_GROWTH_HUB_UPDATE = "2026-12-06"; // Verified production content release in PR #773.
export const PHASE6L_REELS_ENGAGEMENT_UPDATE = "2026-09-29";

const phase5UpdatedPaths = [
  "/",
  "/services",
  "/pricing",
  "/blog",
  "/tools",
  "/tools/social-media-service-cost-calculator",
  "/trust",
  "/instagram-growth-india",
  "/youtube-growth-india",
  "/facebook-growth-india",
  "/linkedin-growth-india",
  "/x-growth-india",
  "/tiktok-growth-india",
  "/services/telegram",
  "/buy-instagram-followers-india",
  "/instagram-likes",
  "/instagram-views",
  "/buy-instagram-comments-india",
  "/buy-instagram-saves-india",
  "/buy-instagram-shares-india",
  "/youtube-subscribers",
  "/youtube-likes",
  "/youtube-views",
  "/buy-youtube-comments-india",
  "/buy-youtube-watch-hours-india",
  "/linkedin-followers",
  "/linkedin-likes",
  "/twitter-followers",
  "/buy-facebook-followers-india",
  "/buy-facebook-group-members-india",
  "/facebook-likes",
  "/facebook-views",
  "/telegram-members",
  "/tiktok-followers",
  "/blog/youtube-subscribers-price-in-india",
  "/blog/linkedin-followers-price-in-india",
  "/blog/facebook-followers-price-in-india",
  "/blog/twitter-followers-price-in-india",
  "/blog/telegram-members-price-in-india",
  "/blog/is-it-safe-to-buy-youtube-subscribers",
  "/blog/is-it-safe-to-buy-youtube-views",
  "/blog/is-it-safe-to-buy-linkedin-followers",
  "/blog/is-it-safe-to-buy-twitter-followers",
  "/blog/is-it-safe-to-buy-telegram-members",
] as const;

export const phase5SearchFreshnessPaths = [
  ...phase5UpdatedPaths,
  "/for-agencies",
  "/social-media-growth-india",
] as const;

export const searchFreshnessLastmod: Readonly<Record<string, string>> =
  Object.fromEntries([
    ...phase5UpdatedPaths.map((path) => [path, PHASE5_SIGNIFICANT_UPDATE] as const),
    ["/for-agencies", PHASE5_AGENCY_RESELLER_UPDATE] as const,
    ["/social-media-growth-india", PHASE5_SOCIAL_GROWTH_UPDATE] as const,
    ["/services", PHASE5_SOCIAL_SERVICES_UPDATE] as const,
    ["/pricing", PHASE5_PRICING_INTENT_UPDATE] as const,
    ["/trust", PHASE5_SAFE_ORDERING_UPDATE] as const,
    ...["/instagram-growth-india","/youtube-growth-india","/facebook-growth-india","/linkedin-growth-india","/x-growth-india","/tiktok-growth-india","/services/telegram"].map((path) => [path, PHASE5_PLATFORM_SMM_UPDATE] as const),
    ["/instagram-growth-india", DEC_2026_INDIA_GROWTH_HUB_UPDATE] as const,
    ["/youtube-growth-india", DEC_2026_INDIA_GROWTH_HUB_UPDATE] as const,
    ["/facebook-growth-india", DEC_2026_INDIA_GROWTH_HUB_UPDATE] as const,
    ["/linkedin-growth-india", DEC_2026_INDIA_GROWTH_HUB_UPDATE] as const,
    ["/tools/youtube-watch-time-calculator", PHASE6_TOOLS_UPDATE] as const,
    ["/tools/youtube-subscriber-growth-rate-calculator", PHASE6_TOOLS_UPDATE] as const,
    ["/tools/youtube-view-growth-rate-calculator", PHASE6_TOOLS_UPDATE] as const,
    ["/tools/youtube-engagement-rate-calculator", PHASE6_TOOLS_UPDATE] as const,
    ["/tools/instagram-follower-growth-rate-calculator", PHASE6_TOOLS_UPDATE] as const,
    ["/tools/instagram-reach-rate-calculator", PHASE6_TOOLS_UPDATE] as const,
    ["/tools/instagram-story-engagement-rate-calculator", PHASE6_TOOLS_UPDATE] as const,
    ["/tools/linkedin-engagement-rate-calculator", "2026-09-29"] as const,
    ["/tools/instagram-engagement-rate-calculator", PHASE6L_REELS_ENGAGEMENT_UPDATE] as const,
  ]);
