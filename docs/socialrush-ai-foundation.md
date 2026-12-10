# SocialRUSH AI foundation (Phase 1A)

This is a non-routed, dependency-free, mock-only fixture module. It is not an AI service or a payment integration. No database schema, environment configuration, checkout, or production feature is changed.

Run locally or in synthetic CI: `node --test tests/unit/ai-mock-foundation.test.mjs`.

The actor identifier is a trusted test fixture supplied by the caller, not authentication. Do not expose this module through a public endpoint. Before real integration: verify server-authenticated identity and workspace membership, durable atomic quota reservation and billing idempotency, provider response validation, consent and retention, rate limits, explicit budget limits and secure feature flags. Real payment entitlement must derive only from validated provider events, never client input. Keep existing wallet and billing flows independent.

Production release remains on HOLD. Reconcile QA schema drift and review security findings privately, complete isolated regression tests, and obtain explicit owner approval before real integrations or deployment. No credentials, production data, or security-sensitive audit details belong in this public repository.

## Phase 1B — persistent credit candidate

The review-only migration at `db/ai-review/001_credit_ledger.sql` is deliberately outside the automatically applied Supabase migration directory. It uses an independent, non-exposed schema, authenticated owner-only reads, service-only credit mutation, an invoker function, account row locking and per-account idempotency. It contains no provider, payment or wallet integration. The PostgreSQL CI suite creates a disposable `ai_credit_fixture` database and validates committed credit balances, replay, input rejection, overspend prevention, anonymous access and cross-account isolation. No customer data is used.

The database role is trusted; the eventual server must verify session identity and blocked-account status before invoking the function. Service-role callers can mutate balances directly and must be restricted to audited code paths. No grant is derived from browser input. Billing-event uniqueness across accounts, concurrency stress tests, period resets, durable generation reservation/finalization/refund, deletion and retention rules and global spend limits remain future gates. Do not expose the schema via the Data API without a separate review. Before adopting into Supabase migrations, generate a proper migration in an isolated local environment and verify schema exposure, grants and advisors. Existing QA-specific safeguards must not be overwritten by copying production definitions.
