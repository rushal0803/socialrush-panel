# Release integration checkpoint — 2026-12-16

Feature freeze; PR #778 remains draft; no hosted database writes, no real providers, no production deployment.

Owner-reported local evidence: network-none Supabase PostgreSQL rehearsal, 27 auth tables, 74 public tables, 11 private functions. Dec 5 public archive restored with 1,486 synthetic non-login auth placeholders, zero sessions and refresh tokens; 1,076 orders, 718 transactions, 1,486 profiles match local reference fingerprints. One unvalidated realtime system constraint remains. Admin permission rehearsal restricted three RPCs and rolled back. Manual review candidate tested synthetic 100 + 50 balance, wrong reference/unauthorized/replay rejection and rollback; function absent afterward and profile/transaction counts unchanged. This is representative recovery, not complete auth recovery or migration certification. Role memberships, private-source parity, external payment evidence and real session integration remain unverified.

Changes in this checkpoint:
- Legacy /admin/payments action delegates to the existing manual receipt review action; explicit receipt attestation required, no legacy RPC fallback.
- Admin server actions reject anonymous/blocked/missing profiles and lookup errors before constructing privileged client; manual checkout rejects anonymous/auth errors before privileged work.
- Reward review validates decision/ID, rejects only pending/approved uncredited events, propagates rejected/no-row update errors. UI disables terminal review controls.
- Regression source contracts added to existing unit suite. Full CI and previews required for this new head.

These are targeted application guards, not a completed production migration. Manual review RPC is absent in the restored baseline and previously observed production. Until a separately approved compatible migration installs it, manual review fails closed. Receipt checkbox is an attestation, not trusted provider evidence. Existing admin/reward/refund RPC bodies and direct client ACLs still require review; no grant changes or review-only SQL guard bypass in this commit. Verified active-session/actor binding, ledger reconciliation, migration forward/rollback and hosted QA parity remain blockers. Do not merge/deploy yet.

## Active-session cutover checkpoint

Eight admin server actions and order-status/refund API routes now require the same independently verified active administrator session before financial mutations. The gate requires explicit server-only SOCIALRUSH_FINANCIAL_SESSION_MAX_AGE_SECONDS and SOCIALRUSH_FINANCIAL_SESSION_IDLE_SECONDS (no fallback/default). Missing RPC/config, revoked session, user mismatch or unavailable auth denies access. Review SQL 003 remains fixture-only; its guard is unchanged. These actions will intentionally be unavailable until an approved session capability and policy are installed. No environment variables or database changes made. This is application-layer validation, not transaction-bound actor enforcement: legacy direct RPC ACLs, cross-ledger payment evidence, order refund atomicity and provider-refund reservation/recovery are outstanding release blockers. Full CI and both previews must pass the new head. No deployment.

## Representative session SQL candidate

Production read-only metadata confirms the session RPC is missing; expected auth column types are present. Added a separate clone-only transactional candidate at docs/release/sql/financial-session-local-rehearsal.sql. It adds auth.users permanent/not-banned/not-deleted checks to the reviewed session logic, enforces service-only execution, tests synthetic active and denied cases, and rolls back all changes. Original review fixture guard is unchanged. Owner local test has not yet run; do not execute this script on hosted DB. No session policy durations selected for production. Actual provider evidence, atomic order refund and provider refund reservation/reconciliation, full migration history and ACL parity remain unresolved; full release stays HOLD.
