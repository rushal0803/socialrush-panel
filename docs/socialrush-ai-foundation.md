# SocialRUSH AI foundation (Phase 1A)

This is a non-routed, dependency-free, mock-only fixture module. It is not an AI service or a payment integration. No database schema, environment configuration, checkout, or production feature is changed.

Run locally or in synthetic CI: `node --test tests/unit/ai-mock-foundation.test.mjs`.

The actor identifier is a trusted test fixture supplied by the caller, not authentication. Do not expose this module through a public endpoint. Before real integration: verify server-authenticated identity and workspace membership, durable atomic quota reservation and billing idempotency, provider response validation, consent and retention, rate limits, explicit budget limits and secure feature flags. Real payment entitlement must derive only from validated provider events, never client input. Keep existing wallet and billing flows independent.

Production release remains on HOLD. Reconcile QA schema drift and review security findings privately, complete isolated regression tests, and obtain explicit owner approval before real integrations or deployment. No credentials, production data, or security-sensitive audit details belong in this public repository.

## Phase 1B — persistent credit candidate

The review-only migration at `db/ai-review/001_credit_ledger.sql` is deliberately outside the automatically applied Supabase migration directory. It uses an independent, non-exposed schema, authenticated owner-only reads, service-only credit mutation, an invoker function, account row locking and per-account idempotency. It contains no provider, payment or wallet integration. The PostgreSQL CI suite creates a disposable `ai_credit_fixture` database and validates committed credit balances, replay, input rejection, overspend prevention, anonymous access and cross-account isolation. No customer data is used.

The database role is trusted; the eventual server must verify session identity and blocked-account status before invoking the function. Service-role callers can mutate balances directly and must be restricted to audited code paths. No grant is derived from browser input. Billing-event uniqueness across accounts, concurrency stress tests, period resets, durable generation reservation/finalization/refund, deletion and retention rules and global spend limits remain future gates. Do not expose the schema via the Data API without a separate review. Before adopting into Supabase migrations, generate a proper migration in an isolated local environment and verify schema exposure, grants and advisors. Existing QA-specific safeguards must not be overwritten by copying production definitions.

## Phase 1C — QA-only authenticated generation API

POST /api/ai/generate is disabled by default and rejects production, non-QA backend configuration and non-mock mode before auth. Hosted preview requires explicit server-side SOCIALRUSH_AI_API_ENABLED=true and SOCIALRUSH_AI_MODE=mock, plus the exact isolated QA project URL. No environment flags were enabled by this PR. The route verifies the session with Supabase getUser and verifies its own profile and explicit unblocked status. Missing or unavailable authorization fails closed. No caller-supplied actor or billing values are accepted. It checks same origin and JSON content type, bounds streamed input and validates request fields and mock output.

The mock API uses a bounded process-local fixture balance (10 credits per identity), a 10-request-per-minute identity limit, a 1000-attempt process cap and synchronous reservation before the asynchronous mock provider. Terminal success and failure are replayed; conflicting IDs and concurrent duplicate requests are rejected. Failure restores the reserved credits exactly once within the process. There is no real AI or payment SDK, and no database mutation. These balances and limits reset on process restart and are not shared across instances; do not rely on them for live entitlements or spending controls. The existing Phase 1B SQL is not wired to the route. Durable credit reservations, distributed rate limits, real provider timeout/recovery, server-side spend enforcement, hosted preview auth validation, and privacy/retention review remain release gates.

Run the added tests with `node --test tests/unit/ai-mock-api.test.mjs`. Tests inject synthetic identity and provider adapters; no real auth requests or provider calls are required.
