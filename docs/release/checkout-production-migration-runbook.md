# SocialRUSH checkout security — production migration preflight (HOLD)

Status: **NOT APPROVED FOR PRODUCTION EXECUTION**. This is a read-only release plan attached to draft PR #770, stacked on #769. No migration, payment, order or provider action is authorized by this document.

## Verified evidence (22 Nov 2026)

- QA project: `imcysruvfjsexdppxcwc`; production: `valclbfoassmfyixwnyv`.
- QA has the `submit_manual_payment_order_atomic` RPC executable by `service_role` only. Production has no such function.
- QA: `apply_wallet_to_manual_checkout`, `checkout_campaign_with_wallet`, `place_campaign`, `place_order` are **not** executable by `authenticated` or `anon`. Production currently allows `authenticated` to execute those four functions.
- Both environments allow the current wallet-only RPC `checkout_custom_intent_with_wallet` to `authenticated` (required by the existing customer flow). QA has a blocked-user guard; production does not yet have the vetted QA replacement.
- Recorded migration counts differ (QA 155, production 119). **Do not run an unreviewed `supabase db push` or bulk replay history.**
- Offline source guard and PostgreSQL wallet fixtures passed in CI, but these do not establish isolated hosted end-to-end transaction safety.

## Mandatory release gates

1. Confirm current production owner, approved rollback contacts and a restorable production backup/PITR snapshot **with tested restore**, retaining evidence and timestamp. Don't assume backups are active from a dashboard label.
2. Confirm exact target code commit, PR review, required GitHub CI checks, and compatible production schema/function signatures. Staged application must be *forward-only* and narrowly scoped to two reviewed QA migration bodies, not the entire divergent history. Confirm application ordering and naming with the operator.
3. Reconcile any downstream code or external client that still invokes legacy RPCs. Revoking those four permissions may break unrecognized consumers; check access logs and callsites before applying.
4. Verify independently that the protected QA runtime points to the isolated QA database, using a harmless authenticated read and independently checking the corresponding QA-only fixture. No production or payment tokens in evidence.
5. Hosted QA test with explicitly synthetic user/service/order and no real payment, provider, webhook, email or cron egress. Verify partial wallet split, exact idempotent retry, mismatched UTR/reference/method conflict, blocked user, duplicate transaction, and forced rollback, then restore/delete fixtures. SQL rollback-only tests are separate evidence.
6. Review security-definer function grants, RLS, backup, migration rollback/restore, customer-impact window and GO sign-off.

## Read-only SQL preflight — run separately in QA and production

```sql
select current_database() as database_name,
  (select count(*) from supabase_migrations.schema_migrations) as migration_count;

select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as signature,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
 has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
 has_function_privilege('service_role',p.oid,'EXECUTE') as service_execute
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public'
  and p.proname in (
    'submit_manual_payment_order_atomic',
    'apply_wallet_to_manual_checkout',
    'checkout_campaign_with_wallet',
    'place_order',
    'place_campaign',
    'checkout_custom_intent_with_wallet'
  )
order by signature;

select version,name from supabase_migrations.schema_migrations
where name ilike '%atomic_manual%' or name ilike '%blocked_wallet%' or name ilike '%legacy_checkout%'
order by version;
```

## Migration candidates for an operator to review (do NOT apply automatically)

- `supabase/migrations/202611210001_secure_legacy_checkout_and_atomic_manual_submission.sql`: atomic manual order and restricted legacy RPC grants.
- `supabase/migrations/202611220001_reject_blocked_wallet_checkout_rpc.sql`: blocked-user protection in the wallet-only RPC.

Before any execution: manually inspect both scripts against the **actual production schema** and current code release dependency; confirm precise privileges, defaults, ownership, dependent objects, recorded migration mapping, and whether replacement semantics preserve existing legitimate wallet-only checkout.

## Post-migration verification (only after later authorized deployment)

- Exactly the expected signature/grant diff and no unrelated schema changes.
- Authenticated customers cannot execute four obsolete RPCs; service role can execute the atomic RPC.
- Approved wallet-only checkout still works for eligible users and denies blocked accounts.
- No duplicate wallet debit; consistent idempotency and order state; reconcile balances with actual ledger.
- No unintended customer orders, payments, fulfillment calls, analytics or notifications during smoke testing.
- Monitor live errors and reconciliation; use verified restore/runbook if a regression is found.

**GO/HOLD**: HOLD until *all* gates are documented and owner approval covers the exact candidate. No automatic production merge, deploy or DB writes.

## Read-only verification update — 1 Dec 2026

- GitHub pre-merge smoke workflow for commit `2655d924e9ba66e4edb2f15f150d3c6634767264`: completed successfully (run 45011508270). This is **offline CI**, not independent hosted QA evidence.
- Vercel isolated QA deployment `dpl_CXkC6QgSMjweWEDL7QJWzjqjR7d1` is READY at the above commit. Production deployment `dpl_2XEbe4FUzHUiSg1v2GformgEzKrg` remains READY at older main commit `4c3a0d27951b9c6fb1fe88fa8e382c46b7ed601a`. Neither state proves a safe end-to-end payment flow.
- Supabase migration lists: production 119, QA 155. QA includes security migrations recorded as `20261121215038` and `20261121223529`; production lacks them. Repository migration filenames differ from the recorded QA versions. **Do not bulk push or assume migration IDs map one-to-one.**
- Compared production and QA on 9 RLS policy expressions (`qual`/`with_check`) for orders, transactions, checkout_intents and profiles: identical. RLS is enabled on these four tables and services in both projects. This does not prove all access paths are safe.
- Compared 15 checkout-relevant column names and types across production/QA: identical for the inspected subset. This is not full schema compatibility.
- Compared the current production and QA `checkout_custom_intent_with_wallet` definitions: QA adds a blocked-profile guard; no existing function lines were removed. This is a source diff, not a hosted test.
- Existing `apply_wallet_to_manual_checkout` and `checkout_custom_intent_with_wallet` are owned by postgres and SECURITY DEFINER in both databases. New atomic RPC is QA-only and SECURITY DEFINER, owned by postgres.
- **Deployment dependency:** production main's manual-UPI API calls the old `apply_wallet_to_manual_checkout` RPC with the authenticated client. The QA migration revokes that execution grant. Applying this migration ahead of the compatible API deployment will break manual checkout. Review a coordinated cutover or safe backward-compatible expand/contract staging; do not run permission revocations independently.
- **Still unverified:** independent hosted QA DB isolation; tested current production restore/PITR and recovery time; unknown external legacy RPC consumers; precise cutover/rollback procedure and GO sign-off. No production DB writes or deployments were made by these checks.

## Latest CI security gate — 1 Dec 2026

- Head `7f66490f5e922a846688fdf7de1e7ddad0733726` workflow run `46683549033` **FAILED**. Isolated PostgreSQL wallet/replay job passed, but the typecheck/build job stopped at its locked-dependency high/critical audit gate.
- Audit reported **critical** `cross-spawn` versions `7.0.0–7.0.6`, advisory `GHSA-ghv9-86vm-4v8m` (Windows batch-file command injection); `fixAvailable: true`. Do **not** disable or downgrade the audit gate.
- Required fix: update transitive dependency resolution and committed npm lockfile to a patched `cross-spawn` release (7.0.7 or later in 7.x), run `npm ci` and `npm audit --audit-level=high`, then rerun complete PR CI. Inspect other vulnerabilities as part of this work.
- QA-only migration `202612010001_block_blocked_accounts_in_atomic_manual_checkout.sql` applied successfully; confirmed blocked-account guard present and `authenticated` cannot execute atomic RPC while `service_role` can. This is a DB definition/permission verification, not a synthetic end-to-end payment test.
- QA Vercel environment key names include Supabase URL/anon/service-role and DATABASE_URL; no Cashfree, Razorpay or SMM provider keys are listed. Values were not decrypted. This is configuration evidence, **not proof** of hosted backend isolation or zero egress.
- **GO/HOLD: HOLD** pending dependency security fix, latest full green CI, hosted isolation evidence, current backup restore, and coordinated cutover signoff.


## Release evidence refresh — 1 Dec 2026 (draft only)

- Dependency advisory `GHSA-ghv9-86vm-4v8m` resolved by pinning published `cross-spawn@7.1.0` in the package override and lockfile; the earlier attempted `7.0.7` version was unavailable and is **not** the final candidate.
- GitHub Actions run `46691034779` for commit `76eb2b2f86fcfac5f999c6e764c064530285a66c`: isolated PostgreSQL wallet/replay job **PASS** and integrated typecheck, security audit, build and smoke job **PASS**. Performance-evidence job skipped (non-release).
- Vercel isolated QA deployment `dpl_7PoEUmDabwP7VPnfnAj5FHShraBd` is **READY** at exact commit `76eb2b2f86fcfac5f999c6e764c064530285a66c`. This proves successful deployment, **not** authenticated checkout safety or runtime backend isolation.
- Read-only row-count comparison: QA `orders=0`, `transactions=0`, `services=59`; production `orders=1043`, `transactions=704`, `services=62`. These are independent DB snapshots and do not prove the deployed QA runtime points to QA.
- QA migration list includes `block_blocked_accounts_in_atomic_manual_checkout_20261201`; production does not. Do not replay QA migration history into production.
- QA Vercel key-name inventory shows Supabase URL, anon key, service role and DATABASE_URL; no payment-provider keys in the returned list. No secret values were retrieved. Key names alone cannot establish the runtime target or absence of egress.
- **Remaining HOLD gates:** protected hosted synthetic checkout and independent QA runtime DB attestation, production backup/PITR restore test, legacy-RPC consumer audit, and backward-compatible expand/contract cutover with owner-approved rollback. Never apply the revoke-first QA migration to production ahead of the compatible app; old production manual checkout uses the authenticated legacy RPC.


## Two-phase SQL candidate files — review only

1. **Expand (before compatible app deploy):** `docs/release/sql/atomic-manual-checkout-expand-REVIEW-ONLY.sql`. Creates the blocked-account-aware atomic RPC, restricted to service_role. Does **not** revoke legacy checkout access. Validate production schema compatibility and rollback evidence first.
2. **App cutover:** deploy the reviewed compatible application only after the new RPC exists and is verified; validate synthetic no-egress checkout and monitor. This step is **not** authorized by this draft.
3. **Contract (after consumer audit and approved monitoring):** `docs/release/sql/legacy-checkout-contract-REVIEW-ONLY.sql`. Revokes four legacy authenticated grants. Must be delayed until no live consumer depends on them.

Both files intentionally live outside `supabase/migrations` and are **not approved for execution**. The expand candidate uses the QA-tested atomic function body, but this does not replace full production compatibility, backup restore, hosted QA, or security review. The existing combined QA migration must **not** be replayed directly in production. No production writes were performed.


## 6 Dec 2026 — current production correction and QA preflight (read-only)

**Critical correction to earlier preflight notes:** The production *expand* migration has since been applied by another release, so the older statement "production lacks the atomic RPC" is no longer true. Do **not** reapply the expand script merely because this draft PR contains it.

- **Production build:** Vercel `socialrush-panel` deployment `dpl_fr6MHAP6puEErhxErzQgxHfZFDvm` is READY at `main` SHA `647218ea7c662a2c2317f99787c0a41bd35e6341` (SEO PR #773). `www.getsocialrush.com` is assigned to this deployment. This verifies deployment status, **not** a successful authenticated checkout.
- **Live code dependency:** At this exact `main` commit, `app/api/orders/manual-upi/route.ts` calls `createAdminClient().rpc("submit_manual_payment_order_atomic", ...)`. The old warning that production's manual-UPI route exclusively calls `apply_wallet_to_manual_checkout` is outdated.
- **Production migration evidence:** `supabase_migrations.schema_migrations` records `20261205201310 / atomic_manual_checkout_expand_dec06`. The current production and isolated QA atomic RPC have the same signature, `service_role` execution grant and definition MD5 `ca5c65df0f3eaed772a42e9f80778e16`. Both contain an `is_blocked` check. This was read-only introspection; it does not prove production checkout is safe or all clients migrated.
- **Still not contracted:** Production grants `authenticated` execute on `apply_wallet_to_manual_checkout`, `checkout_campaign_with_wallet`, `place_campaign`, and `place_order`. QA revokes these four. The currently legitimate `checkout_custom_intent_with_wallet` remains authenticated-callable in both environments, but only QA has the inspected blocked-user guard. Do not bulk revoke without checking any other deployed or external clients and an owner-approved post-cutover rollback.
- **Current QA code:** Draft #770 head `c4ca22fa4fac3d56f579363122c6ae7f9db52fe9`, Vercel QA deployment `dpl_HYiboC82WbU7sH21zXBmWWHFPLks` READY. GitHub workflow `47090829922` passed its integrated typecheck/build/smoke job and isolated PostgreSQL wallet/replay checks. Optional performance evidence was skipped. This proves offline tests, **not** hosted checkout.
- **Main divergence:** `main...test/qa-checkout-no-egress-gate-20261122` compare status was diverged, 67 commits ahead / 2 behind on the QA branch. Directly merging the old stacked release branches without integration and retesting may conflict with the live #772 checkout guard and #773 SEO changes.
- **Backend isolation unverified:** QA Vercel env *names* include Supabase URL/anon/service_role/DATABASE_URL and did not list Cashfree/Razorpay/SMM-provider keys. Values were **not decrypted**; this does not establish whether deployed QA points to `imcysruvfjsexdppxcwc` or that runtime egress is blocked. Production/QA row-count differences alone do not establish deployed backend isolation.
- **Read-only DB snapshots (6 Dec):** production orders=1077, transactions=718, services=62, profiles=1491; QA orders=0, transactions=0, services=59, profiles=4.
- **Release HOLD** remains: independent QA runtime DB attestation and zero-egress authenticated synthetic checkout, current *complete* production backup/restore test, legacy RPC consumer audit, main integration exact-head tests, and owner-approved contract/rollback plan. No migrations, customer orders, payment/provider calls, or production deployments were performed during this inspection.


## 10 Dec 2026 — protected hosted read-only QA checks

**Evidence only — not a release authorization or authenticated hosted checkout pass.** No customer order/payment/provider action or production change occurred.

- **Exact QA preview:** `dpl_8BaaLk4whw9obKVnnTMrxmK2VnKY`, deployed branch `test/qa-checkout-no-egress-gate-20261122`, commit `c3b9edcb1a01c004e8bf0484ecf2f40515da26f8`, status READY, target preview. GitHub Actions workflow `48064222064` completed successfully on that exact commit. Draft PR #770 still not merged.
- **Build-time environment identity:** Preview build logs report `QA preview configuration PASS` from `scripts/qa-preview-isolation-preflight.mjs`. The guard requires the expected isolated QA Supabase API host and QA database identity and rejects mismatches without logging credentials. This is **configuration validation, not independent live backend attestation**.
- **Protected hosted health, read-only:** `GET /api/health` on that preview initially returned HTTP 503 with `database: unavailable`, then a repeat returned HTTP 200 with `database: ok`. Later repeat also returned HTTP 200. Runtime logs recorded `health_database_unavailable` with category `Error`; the health handler has a 2-second timeout. Exact transient cause remains unproven, do not call it a resolved production-quality connection guarantee.
- **Unauthenticated hosted access tests:** `GET /api/orders?limit=1` returned HTTP 401; `GET /api/admin/orders?limit=1` returned HTTP 401; `GET /api/cron/order-notifications` returned HTTP 401; `GET /api/provider/place-order` returned HTTP 405 because it exposes POST only. These verify **negative access/method paths only**, not successful authorized checkout or that every provider endpoint is safe.
- **Source read:** `app/api/provider/place-order/route.ts` prepares an SMM provider request but has no outbound submission; with a valid authorized admin request including a provider order ID it can update an existing order, so **do not POST** until permitted test identity and isolation are established. `lib/payments/methods.ts` has new Cashfree methods off and `app/api/payments/cashfree/order/route.ts` rejects before authentication/provider calls. Provider/email/cron keys were not listed in QA Vercel env key inventory. These facts **do not prove network-wide zero egress**.
- **QA isolated DB:** read-only counts: 0 orders, 0 transactions, 0 checkout intents, 59 services, 0 admin profiles. Service table read succeeded. QA project `imcysruvfjsexdppxcwc` reports ACTIVE_HEALTHY. None of this alone independently proves that the protected deployment is talking to that exact backend.
- **Open gates — HOLD:** Independently verify the **running function** uses isolated QA with a safe QA-only identifying read; establish a separately authorized QA admin/test-user session, outbound provider/payment/email isolation, and a hosted synthetic no-egress checkout with controlled fixtures and cleanup; test a current production backup restore/PITR; audit external legacy-RPC clients; perform forward-compatible main integration and approved migration/rollback plan. Do not merge #769/#770, revoke production grants, promote QA or send payments until all gates are satisfied.

