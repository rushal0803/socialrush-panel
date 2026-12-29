# GSC indexing recovery: Phase 1 evidence — 2026-12-29

Base: `ecb4bc175c22b3dbdd2728df5249b7a69521eb85`.
Branch: `fix/seo-indexing-recovery-20261229` (Vercel Git deployments disabled for this branch).

## Live read-only observations

- 172 distinct canonical sitemap URLs; robots.txt and sitemap.xml HTTP 200.
- 120 of the 123 priority URLs are canonical sitemap HTML pages: each returned HTTP 200, one exact self-canonical, title, description and at least one H1; no robots/googlebot meta or X-Robots-Tag noindex observed. No exact duplicate titles or descriptions among these 120.
- Remaining 3: favicon (asset), two 301 commercial aliases. Do not request indexing for them.
- All 29 redirect-report entries returned HTTP 301 or 308; observed HTTPS www final targets returned HTTP 200 and self-canonical. Preserve deliberate consolidation; some apex/HTTP paths take two hops.
- All 15 alternate-report entries returned HTTP 200 with canonical to /services or /packages. These filter states are not separate index targets.
- All 19 robots-blocked report entries are login/dashboard/checkout URLs; robots rules intentionally exclude those, and middleware marks those paths noindex. No authenticated/private pages were fetched.
- Single duplicate-without-selected-canonical report not supplied.
- 133-page link sample = 120 candidate pages and 13 hub pages; link counts are distinct sampled pages with exact direct HTML anchors, not the full internal graph. Three priority hubs had no inbound anchors in this sample: /creator-growth, /services/tiktok, /tiktok-growth-india.
- Google index status cannot be determined by HTTP alone; no claim that Google has indexed these pages.

## Candidate changes

- Replace seven global footer filter links with direct canonical platform landing/catalog destinations; preserve the filter URLs for interactive usage elsewhere. Instagram, YouTube, Facebook use their India growth hubs; LinkedIn, X, TikTok, Telegram use the public platform service catalogs.
- Add direct Creator Growth and TikTok Growth Guide links to the Resources footer.
- Add focused regression tests to existing pre-merge workflow; no PR opened, no CI run or release triggered.
- Regression: prior footer failed 2 new tests; candidate passes all 4 new tests and all 10 existing Phase 1/25 tests (14/14). Tests ran with Node 24 using exact-base fetched source files, not full dependency install/build.
- No pricing/payment/auth/database/provider changes. No merge, manual deployment, or indexing submission.

## Priority GSC URL evidence

| Path | GSC issue | HTTP | Sitemap | Canonical / destination | Inbound sample | Source route |
|---|---|---:|---|---|---:|---|
| `/blog/choose-the-right-social-media-service` | Crawled | 200 | Yes | `/blog/choose-the-right-social-media-service` | 4 | `app/blog/[slug]/page.tsx` |
| `/blog/consistent-engagement-builds-trust` | Crawled | 200 | Yes | `/blog/consistent-engagement-builds-trust` | 7 | `app/blog/[slug]/page.tsx` |
| `/blog/how-small-businesses-build-social-proof-online` | Crawled | 200 | Yes | `/blog/how-small-businesses-build-social-proof-online` | 9 | `app/blog/[slug]/page.tsx` |
| `/blog/how-social-media-growth-campaigns-work` | Crawled | 200 | Yes | `/blog/how-social-media-growth-campaigns-work` | 8 | `app/blog/[slug]/page.tsx` |
| `/blog/how-to-get-1000-youtube-subscribers` | Crawled | 200 | Yes | `/blog/how-to-get-1000-youtube-subscribers` | 8 | `app/blog/[slug]/page.tsx` |
| `/blog/how-to-grow-instagram-followers-in-india` | Crawled | 200 | Yes | `/blog/how-to-grow-instagram-followers-in-india` | 1 | `app/blog/[slug]/page.tsx` |
| `/blog/how-to-increase-instagram-followers-safely-in-india` | Crawled | 200 | Yes | `/blog/how-to-increase-instagram-followers-safely-in-india` | 1 | `app/blog/[slug]/page.tsx` |
| `/blog/how-to-increase-youtube-subscribers-in-india` | Crawled | 200 | Yes | `/blog/how-to-increase-youtube-subscribers-in-india` | 5 | `app/blog/[slug]/page.tsx` |
| `/blog/how-to-promote-new-youtube-channel-in-india` | Crawled | 200 | Yes | `/blog/how-to-promote-new-youtube-channel-in-india` | 4 | `app/blog/[slug]/page.tsx` |
| `/blog/instagram-followers-price-in-india` | Crawled | 200 | Yes | `/blog/instagram-followers-price-in-india` | 2 | `app/blog/[slug]/page.tsx` |
| `/blog/instagram-followers-vs-engagement` | Crawled | 200 | Yes | `/blog/instagram-followers-vs-engagement` | 10 | `app/blog/[slug]/page.tsx` |
| `/blog/linkedin-followers-for-business-growth` | Crawled | 200 | Yes | `/blog/linkedin-followers-for-business-growth` | 4 | `app/blog/[slug]/page.tsx` |
| `/blog/linkedin-profile-growth-tips-for-business-owners` | Crawled | 200 | Yes | `/blog/linkedin-profile-growth-tips-for-business-owners` | 1 | `app/blog/[slug]/page.tsx` |
| `/blog/social-media-campaign-mistakes-to-avoid` | Crawled | 200 | Yes | `/blog/social-media-campaign-mistakes-to-avoid` | 2 | `app/blog/[slug]/page.tsx` |
| `/blog/social-media-growth-strategy-indian-creators` | Crawled | 200 | Yes | `/blog/social-media-growth-strategy-indian-creators` | 4 | `app/blog/[slug]/page.tsx` |
| `/blog/youtube-channel-readiness-checklist` | Crawled | 200 | Yes | `/blog/youtube-channel-readiness-checklist` | 3 | `app/blog/[slug]/page.tsx` |
| `/blog/youtube-subscribers-vs-views-india` | Crawled | 200 | Yes | `/blog/youtube-subscribers-vs-views-india` | 12 | `app/blog/[slug]/page.tsx` |
| `/blog/youtube-views-price-in-india` | Crawled | 200 | Yes | `/blog/youtube-views-price-in-india` | 2 | `app/blog/[slug]/page.tsx` |
| `/buy-facebook-shares-india` | Crawled | 200 | Yes | `/buy-facebook-shares-india` | 5 | `app/(india-seo-services)/buy-facebook-shares-india/page.tsx` |
| `/favicon.ico` | Crawled | 200 | No | `—` | 0 | `public/favicon.ico` |
| `/services/facebook-brand-engagement` | Crawled | 301 | No | `/buy-facebook-followers-india` | 0 | `middleware.ts` |
| `/services/linkedin-professional-growth` | Crawled | 301 | No | `/linkedin-followers` | 0 | `middleware.ts` |
| `/tools/instagram-caption-counter` | Crawled | 200 | Yes | `/tools/instagram-caption-counter` | 6 | `app/tools/[slug]/page.tsx` |
| `/tools/instagram-engagement-rate-calculator` | Crawled | 200 | Yes | `/tools/instagram-engagement-rate-calculator` | 24 | `app/tools/[slug]/page.tsx` |
| `/tools/social-media-image-resizer` | Crawled | 200 | Yes | `/tools/social-media-image-resizer` | 4 | `app/tools/[slug]/page.tsx` |
| `/tools/utm-link-builder` | Crawled | 200 | Yes | `/tools/utm-link-builder` | 13 | `app/tools/[slug]/page.tsx` |
| `/tools/youtube-thumbnail-preview` | Crawled | 200 | Yes | `/tools/youtube-thumbnail-preview` | 10 | `app/tools/[slug]/page.tsx` |
| `/ae/buy-instagram-followers` | Discovered | 200 | Yes | `/ae/buy-instagram-followers` | 9 | `app/ae/[service]/page.tsx` |
| `/ae/buy-linkedin-followers` | Discovered | 200 | Yes | `/ae/buy-linkedin-followers` | 9 | `app/ae/[service]/page.tsx` |
| `/ae/buy-youtube-subscribers` | Discovered | 200 | Yes | `/ae/buy-youtube-subscribers` | 9 | `app/ae/[service]/page.tsx` |
| `/au/buy-instagram-followers` | Discovered | 200 | Yes | `/au/buy-instagram-followers` | 10 | `app/au/[service]/page.tsx` |
| `/au/buy-linkedin-followers` | Discovered | 200 | Yes | `/au/buy-linkedin-followers` | 10 | `app/au/[service]/page.tsx` |
| `/au/buy-youtube-subscribers` | Discovered | 200 | Yes | `/au/buy-youtube-subscribers` | 10 | `app/au/[service]/page.tsx` |
| `/au/buy-youtube-views` | Discovered | 200 | Yes | `/au/buy-youtube-views` | 8 | `app/au/[service]/page.tsx` |
| `/blog/best-time-to-post-on-instagram-india` | Discovered | 200 | Yes | `/blog/best-time-to-post-on-instagram-india` | 6 | `app/blog/[slug]/page.tsx` |
| `/blog/facebook-followers-price-in-india` | Discovered | 200 | Yes | `/blog/facebook-followers-price-in-india` | 6 | `app/blog/[slug]/page.tsx` |
| `/blog/facebook-followers-vs-engagement-india` | Discovered | 200 | Yes | `/blog/facebook-followers-vs-engagement-india` | 4 | `app/blog/[slug]/page.tsx` |
| `/blog/facebook-page-growth-tips-for-local-businesses` | Discovered | 200 | Yes | `/blog/facebook-page-growth-tips-for-local-businesses` | 6 | `app/blog/[slug]/page.tsx` |
| `/blog/how-to-get-more-youtube-views-on-new-videos` | Discovered | 200 | Yes | `/blog/how-to-get-more-youtube-views-on-new-videos` | 2 | `app/blog/[slug]/page.tsx` |
| `/blog/instagram-views-vs-reach` | Discovered | 200 | Yes | `/blog/instagram-views-vs-reach` | 11 | `app/blog/[slug]/page.tsx` |
| `/blog/is-it-safe-to-buy-instagram-followers` | Discovered | 200 | Yes | `/blog/is-it-safe-to-buy-instagram-followers` | 1 | `app/blog/[slug]/page.tsx` |
| `/blog/is-it-safe-to-buy-linkedin-followers` | Discovered | 200 | Yes | `/blog/is-it-safe-to-buy-linkedin-followers` | 4 | `app/blog/[slug]/page.tsx` |
| `/blog/is-it-safe-to-buy-telegram-members` | Discovered | 200 | Yes | `/blog/is-it-safe-to-buy-telegram-members` | 2 | `app/blog/[slug]/page.tsx` |
| `/blog/is-it-safe-to-buy-twitter-followers` | Discovered | 200 | Yes | `/blog/is-it-safe-to-buy-twitter-followers` | 3 | `app/blog/[slug]/page.tsx` |
| `/blog/is-it-safe-to-buy-youtube-subscribers` | Discovered | 200 | Yes | `/blog/is-it-safe-to-buy-youtube-subscribers` | 4 | `app/blog/[slug]/page.tsx` |
| `/blog/is-it-safe-to-buy-youtube-views` | Discovered | 200 | Yes | `/blog/is-it-safe-to-buy-youtube-views` | 3 | `app/blog/[slug]/page.tsx` |
| `/blog/linkedin-followers-price-in-india` | Discovered | 200 | Yes | `/blog/linkedin-followers-price-in-india` | 5 | `app/blog/[slug]/page.tsx` |
| `/blog/linkedin-followers-vs-connections` | Discovered | 200 | Yes | `/blog/linkedin-followers-vs-connections` | 10 | `app/blog/[slug]/page.tsx` |
| `/blog/telegram-members-price-in-india` | Discovered | 200 | Yes | `/blog/telegram-members-price-in-india` | 2 | `app/blog/[slug]/page.tsx` |
| `/blog/twitter-followers-price-in-india` | Discovered | 200 | Yes | `/blog/twitter-followers-price-in-india` | 3 | `app/blog/[slug]/page.tsx` |
| `/blog/why-public-link-ordering-is-safer` | Discovered | 200 | Yes | `/blog/why-public-link-ordering-is-safer` | 10 | `app/blog/[slug]/page.tsx` |
| `/blog/youtube-subscribers-price-in-india` | Discovered | 200 | Yes | `/blog/youtube-subscribers-price-in-india` | 12 | `app/blog/[slug]/page.tsx` |
| `/buy-facebook-group-members-india` | Discovered | 200 | Yes | `/buy-facebook-group-members-india` | 9 | `app/(india-seo-services)/buy-facebook-group-members-india/page.tsx` |
| `/buy-instagram-comments-india` | Discovered | 200 | Yes | `/buy-instagram-comments-india` | 16 | `app/buy-instagram-comments-india/page.tsx` |
| `/buy-instagram-saves-india` | Discovered | 200 | Yes | `/buy-instagram-saves-india` | 16 | `app/buy-instagram-saves-india/page.tsx` |
| `/buy-instagram-shares-india` | Discovered | 200 | Yes | `/buy-instagram-shares-india` | 16 | `app/buy-instagram-shares-india/page.tsx` |
| `/buy-youtube-comments-india` | Discovered | 200 | Yes | `/buy-youtube-comments-india` | 16 | `app/(india-seo-services)/buy-youtube-comments-india/page.tsx` |
| `/buy-youtube-watch-hours-india` | Discovered | 200 | Yes | `/buy-youtube-watch-hours-india` | 17 | `app/(india-seo-services)/buy-youtube-watch-hours-india/page.tsx` |
| `/ca/buy-instagram-followers` | Discovered | 200 | Yes | `/ca/buy-instagram-followers` | 10 | `app/ca/[service]/page.tsx` |
| `/ca/buy-linkedin-followers` | Discovered | 200 | Yes | `/ca/buy-linkedin-followers` | 10 | `app/ca/[service]/page.tsx` |
| `/ca/buy-youtube-subscribers` | Discovered | 200 | Yes | `/ca/buy-youtube-subscribers` | 10 | `app/ca/[service]/page.tsx` |
| `/ca/buy-youtube-views` | Discovered | 200 | Yes | `/ca/buy-youtube-views` | 8 | `app/ca/[service]/page.tsx` |
| `/compare` | Discovered | 200 | Yes | `/compare` | 132 | `app/compare/page.tsx` |
| `/compare/media-mister` | Discovered | 200 | Yes | `/compare/media-mister` | 1 | `app/compare/[competitor]/page.tsx` |
| `/compare/socialking` | Discovered | 200 | Yes | `/compare/socialking` | 1 | `app/compare/[competitor]/page.tsx` |
| `/compare/ytviews` | Discovered | 200 | Yes | `/compare/ytviews` | 1 | `app/compare/[competitor]/page.tsx` |
| `/creator-growth` | Discovered | 200 | Yes | `/creator-growth` | 0 | `app/creator-growth/page.tsx` |
| `/facebook-growth-india` | Discovered | 200 | Yes | `/facebook-growth-india` | 6 | `app/facebook-growth-india/page.tsx` |
| `/help-center` | Discovered | 200 | Yes | `/help-center` | 3 | `app/help-center/page.tsx` |
| `/partners` | Discovered | 200 | Yes | `/partners` | 132 | `app/partners/page.tsx` |
| `/press` | Discovered | 200 | Yes | `/press` | 132 | `app/press/page.tsx` |
| `/services/linkedin` | Discovered | 200 | Yes | `/services/linkedin` | 8 | `app/services/linkedin/page.tsx` |
| `/services/linkedin-usa-connections` | Discovered | 200 | Yes | `/services/linkedin-usa-connections` | 7 | `app/services/linkedin-usa-connections/page.tsx` |
| `/services/linkedin-usa-custom-comments` | Discovered | 200 | Yes | `/services/linkedin-usa-custom-comments` | 7 | `app/services/linkedin-usa-custom-comments/page.tsx` |
| `/services/linkedin-usa-endorsements` | Discovered | 200 | Yes | `/services/linkedin-usa-endorsements` | 7 | `app/services/linkedin-usa-endorsements/page.tsx` |
| `/services/linkedin-usa-followers` | Discovered | 200 | Yes | `/services/linkedin-usa-followers` | 7 | `app/services/linkedin-usa-followers/page.tsx` |
| `/services/linkedin-usa-group-members` | Discovered | 200 | Yes | `/services/linkedin-usa-group-members` | 7 | `app/services/linkedin-usa-group-members/page.tsx` |
| `/services/linkedin-usa-post-likes` | Discovered | 200 | Yes | `/services/linkedin-usa-post-likes` | 7 | `app/services/linkedin-usa-post-likes/page.tsx` |
| `/services/linkedin-usa-reposts` | Discovered | 200 | Yes | `/services/linkedin-usa-reposts` | 7 | `app/services/linkedin-usa-reposts/page.tsx` |
| `/services/telegram` | Discovered | 200 | Yes | `/services/telegram` | 2 | `app/services/telegram/page.tsx` |
| `/services/telegram-poll-votes` | Discovered | 200 | Yes | `/services/telegram-poll-votes` | 3 | `app/services/telegram-poll-votes/page.tsx` |
| `/services/telegram-post-reactions` | Discovered | 200 | Yes | `/services/telegram-post-reactions` | 3 | `app/services/telegram-post-reactions/page.tsx` |
| `/services/telegram-post-views` | Discovered | 200 | Yes | `/services/telegram-post-views` | 3 | `app/services/telegram-post-views/page.tsx` |
| `/services/tiktok` | Discovered | 200 | Yes | `/services/tiktok` | 0 | `app/services/tiktok/page.tsx` |
| `/services/twitter-crypto-custom-comments` | Discovered | 200 | Yes | `/services/twitter-crypto-custom-comments` | 2 | `app/services/twitter-crypto-custom-comments/page.tsx` |
| `/services/twitter-crypto-followers` | Discovered | 200 | Yes | `/services/twitter-crypto-followers` | 4 | `app/services/twitter-crypto-followers/page.tsx` |
| `/services/twitter-crypto-likes` | Discovered | 200 | Yes | `/services/twitter-crypto-likes` | 4 | `app/services/twitter-crypto-likes/page.tsx` |
| `/services/twitter-crypto-retweets` | Discovered | 200 | Yes | `/services/twitter-crypto-retweets` | 2 | `app/services/twitter-crypto-retweets/page.tsx` |
| `/services/twitter-likes` | Discovered | 200 | Yes | `/services/twitter-likes` | 4 | `app/services/twitter-likes/page.tsx` |
| `/services/twitter-retweets` | Discovered | 200 | Yes | `/services/twitter-retweets` | 4 | `app/services/twitter-retweets/page.tsx` |
| `/services/twitter-views` | Discovered | 200 | Yes | `/services/twitter-views` | 4 | `app/services/twitter-views/page.tsx` |
| `/services/twitter-x` | Discovered | 200 | Yes | `/services/twitter-x` | 1 | `app/services/twitter-x/page.tsx` |
| `/sg/buy-instagram-followers` | Discovered | 200 | Yes | `/sg/buy-instagram-followers` | 9 | `app/sg/[service]/page.tsx` |
| `/sg/buy-linkedin-followers` | Discovered | 200 | Yes | `/sg/buy-linkedin-followers` | 9 | `app/sg/[service]/page.tsx` |
| `/sg/buy-youtube-subscribers` | Discovered | 200 | Yes | `/sg/buy-youtube-subscribers` | 9 | `app/sg/[service]/page.tsx` |
| `/social-media-growth-india` | Discovered | 200 | Yes | `/social-media-growth-india` | 2 | `app/social-media-growth-india/page.tsx` |
| `/support` | Discovered | 200 | Yes | `/support` | 132 | `app/support/page.tsx` |
| `/tiktok-growth-india` | Discovered | 200 | Yes | `/tiktok-growth-india` | 0 | `app/tiktok-growth-india/page.tsx` |
| `/tools/creator-growth-checklist` | Discovered | 200 | Yes | `/tools/creator-growth-checklist` | 7 | `app/tools/[slug]/page.tsx` |
| `/tools/instagram-follower-growth-rate-calculator` | Discovered | 200 | Yes | `/tools/instagram-follower-growth-rate-calculator` | 4 | `app/tools/[slug]/page.tsx` |
| `/tools/instagram-reach-rate-calculator` | Discovered | 200 | Yes | `/tools/instagram-reach-rate-calculator` | 4 | `app/tools/[slug]/page.tsx` |
| `/tools/instagram-story-engagement-rate-calculator` | Discovered | 200 | Yes | `/tools/instagram-story-engagement-rate-calculator` | 4 | `app/tools/[slug]/page.tsx` |
| `/tools/linkedin-engagement-rate-calculator` | Discovered | 200 | Yes | `/tools/linkedin-engagement-rate-calculator` | 1 | `app/tools/[slug]/page.tsx` |
| `/tools/social-media-cpm-cpc-ctr-calculator` | Discovered | 200 | Yes | `/tools/social-media-cpm-cpc-ctr-calculator` | 6 | `app/tools/[slug]/page.tsx` |
| `/tools/social-media-growth-audit` | Discovered | 200 | Yes | `/tools/social-media-growth-audit` | 2 | `app/tools/social-media-growth-audit/page.tsx` |
| `/tools/social-media-growth-budget-calculator` | Discovered | 200 | Yes | `/tools/social-media-growth-budget-calculator` | 8 | `app/tools/[slug]/page.tsx` |
| `/tools/social-media-growth-planner` | Discovered | 200 | Yes | `/tools/social-media-growth-planner` | 132 | `app/tools/social-media-growth-planner/page.tsx` |
| `/tools/social-media-roi-calculator` | Discovered | 200 | Yes | `/tools/social-media-roi-calculator` | 5 | `app/tools/[slug]/page.tsx` |
| `/tools/social-media-service-cost-calculator` | Discovered | 200 | Yes | `/tools/social-media-service-cost-calculator` | 43 | `app/tools/[slug]/page.tsx` |
| `/tools/youtube-engagement-rate-calculator` | Discovered | 200 | Yes | `/tools/youtube-engagement-rate-calculator` | 9 | `app/tools/[slug]/page.tsx` |
| `/tools/youtube-revenue-calculator` | Discovered | 200 | Yes | `/tools/youtube-revenue-calculator` | 6 | `app/tools/[slug]/page.tsx` |
| `/tools/youtube-subscriber-growth-rate-calculator` | Discovered | 200 | Yes | `/tools/youtube-subscriber-growth-rate-calculator` | 11 | `app/tools/[slug]/page.tsx` |
| `/tools/youtube-view-growth-rate-calculator` | Discovered | 200 | Yes | `/tools/youtube-view-growth-rate-calculator` | 9 | `app/tools/[slug]/page.tsx` |
| `/tools/youtube-watch-time-calculator` | Discovered | 200 | Yes | `/tools/youtube-watch-time-calculator` | 5 | `app/tools/[slug]/page.tsx` |
| `/uk/buy-instagram-followers` | Discovered | 200 | Yes | `/uk/buy-instagram-followers` | 10 | `app/uk/[service]/page.tsx` |
| `/uk/buy-linkedin-followers` | Discovered | 200 | Yes | `/uk/buy-linkedin-followers` | 10 | `app/uk/[service]/page.tsx` |
| `/uk/buy-youtube-subscribers` | Discovered | 200 | Yes | `/uk/buy-youtube-subscribers` | 10 | `app/uk/[service]/page.tsx` |
| `/uk/buy-youtube-views` | Discovered | 200 | Yes | `/uk/buy-youtube-views` | 8 | `app/uk/[service]/page.tsx` |
| `/us/buy-instagram-followers` | Discovered | 200 | Yes | `/us/buy-instagram-followers` | 10 | `app/us/[service]/page.tsx` |
| `/us/buy-linkedin-followers` | Discovered | 200 | Yes | `/us/buy-linkedin-followers` | 10 | `app/us/[service]/page.tsx` |
| `/us/buy-youtube-subscribers` | Discovered | 200 | Yes | `/us/buy-youtube-subscribers` | 10 | `app/us/[service]/page.tsx` |
| `/us/buy-youtube-views` | Discovered | 200 | Yes | `/us/buy-youtube-views` | 8 | `app/us/[service]/page.tsx` |
| `/x-growth-india` | Discovered | 200 | Yes | `/x-growth-india` | 3 | `app/x-growth-india/page.tsx` |

## Next gate

Full repository dependency install/build, pre-merge CI and candidate rendered-page verification remain pending. Before release, seek explicit owner approval. Then recheck footer routes, verify Google URL Inspection and prioritize content quality and relevant contextual internal links where they add user value. Do not force-index historical aliases or private paths.
