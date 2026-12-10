# SocialRUSH AI foundation (Phase 1A)

This is a non-routed, dependency-free, mock-only fixture module. It is not an AI service or a payment integration. No database schema, environment configuration, checkout, or production feature is changed.

Run locally or in synthetic CI: `node --test tests/unit/ai-mock-foundation.test.mjs`.

The actor identifier is a trusted test fixture supplied by the caller, not authentication. Do not expose this module through a public endpoint. Before real integration: verify server-authenticated identity and workspace membership, durable atomic quota reservation and billing idempotency, provider response validation, consent and retention, rate limits, explicit budget limits and secure feature flags. Real payment entitlement must derive only from validated provider events, never client input. Keep existing wallet and billing flows independent.

Production release remains on HOLD. Reconcile QA schema drift and review security findings privately, complete isolated regression tests, and obtain explicit owner approval before real integrations or deployment. No credentials, production data, or security-sensitive audit details belong in this public repository.
