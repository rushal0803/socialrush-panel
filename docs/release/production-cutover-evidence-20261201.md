# Production cutover evidence snapshot — 2026-12-01

Status: **HOLD — no production writes authorized**.

## Verified automatically
- GitHub Actions run 46699189356: isolated PostgreSQL wallet/replay job SUCCESS; integrated typecheck, CRM pipeline, SEO, build and smoke job SUCCESS. Non-release performance job SKIPPED.
- QA isolated Vercel deployment dpl_AExy3xZL3A8D9fAzyAXGSUZuk4LB was observed READY at commit 5a56c501e731c901f7294a6b821ac8c39f358549.
- Production Supabase valclbfoassmfyixwnyv has 1,043 orders (read-only query); QA Supabase imcysruvfjsexdppxcwc has zero orders. This does **not** prove the hosted QA runtime points at QA.
- QA public.submit_manual_payment_order_atomic(p_user_id uuid, p_intent_id uuid, p_client_request_id uuid, p_payment_reference text, p_payment_method text, p_utr text, p_expected_wallet numeric) returns jsonb. Production lacks this RPC. Both databases still have apply_wallet_to_manual_checkout and checkout_custom_intent_with_wallet.
- Read-only schema comparison of 7 relevant tables: common columns match; QA-only services.updated_at. Production transactions.type CHECK also permits 'reward', unlike QA. Preserve this production behavior.
- Staged SQL candidates live under docs/release/sql, not supabase/migrations. Expand first, compatible app cutover second, legacy grants contract last.

## Owner report vs independent proof
- Owner reports login, checkout and payment-flow QA PASS. Preserve as owner attestation; independent hosted synthetic no-egress evidence not yet collected.

## Release gates still requiring evidence
1. Prove QA Vercel runtime points only to QA Supabase without revealing credentials or invoking payment/provider egress.
2. Independently validate protected hosted synthetic checkout, idempotency and blocked-account behavior with no real charges/provider calls.
3. Verify a **current** production backup restore, including wallet/orders integrity and recovery procedure. Nov 30 local restore is historical, not proof of a current restore.
4. Confirm expand SQL compatibility with production function dependencies, defaults, constraints, RLS, and permissions. No bulk migration replay.
5. Obtain explicit production cutover approval after the above; deploy with monitoring and a tested rollback. Do not revoke legacy RPC grants until downstream consumers are audited.

No production DDL, deployment, payment or provider call was performed to create this evidence note.

## 2026-12-01 follow-up verification
- GitHub Actions run 46709191912 completed successfully for both required jobs. Latest run 46710179797: isolated PostgreSQL wallet/replay SUCCESS, integrated Playwright still in progress when checked; do not mark the latest full CI green until it finishes.
- Read-only production privilege check: legacy `apply_wallet_to_manual_checkout` is executable by authenticated and service_role. QA restricts it to service_role. New `submit_manual_payment_order_atomic` exists only in QA, is SECURITY DEFINER, and is executable by service_role but **not** authenticated.
- The review-only expand candidate was wrapped in an explicit transaction at commit b39cf0a773bfc5c1a8c9fbe5cafeb99bec38f76d. No production SQL executed.
- **Critical deployment order remains:** install and verify atomic RPC in production, deploy compatible app, observe checkout and dependent consumers, then separately contract legacy grants. Never run the combined QA migration on production.
