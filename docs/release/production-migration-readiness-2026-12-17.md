# Production migration package — review manifest, 2026-12-17

**HOLD. Not an executable production migration.** Evidence baseline: 682dca90691e165f91e0e95331ac8c8c62fe82b9. Required CI run 50002314602: 6/6 success; both Vercel previews successful. Actual Docker extraction used invented PDF only. Do not run db push, apply review SQL, strip fixture guards, alter hosted DB/QA, or enable real providers.

## Read-only production evidence

- public: 74 tables; private: 0 tables (functions may exist); socialrush_ai, billing_review, bank_receipt_fixture schemas absent.
- Expected auth.sessions (id/user_id uuid, created_at/not_after timestamptz, refreshed_at timestamp), auth.refresh_tokens (session_id uuid, user_id varchar, revoked boolean), auth.users (id uuid, is_anonymous bool not null, banned_until/deleted_at timestamptz) exist.
- All named public orders, profiles, transactions and reward columns used by the financial-session/refund candidate exist with matching basic types: UUID ids, numeric charge/amount/balance, bigint delivered counts, text states/methods, jsonb transaction metadata, boolean is_blocked.
- Production has Cashfree settled_at and settlement_reference. submit_manual_payment_order_atomic exists with seven expected parameters and service-only execution. Four legacy privileged admin functions are service-only; legacy apply_wallet_to_manual_checkout remains executable by authenticated and service_role.
- ai_verify_active_session_review, admin_cancel_wallet_order_v2, admin_review_manual_wallet_payment absent.
- These are catalog observations only, not proof of matching functions/constraints/triggers/role memberships, migration history, or operational correctness. No data rows, account values or secrets retrieved. No write executed.

## Candidate inventory (immutable Git blob identifiers at evidence baseline)

- `db/ai-review/001_credit_ledger.sql` — `0aea2ce40827adf6c917da46e5bf4544b5e286d4`
- `db/ai-review/002_generation_lifecycle.sql` — `43dceb0ef328b2575502fe73b295d4b3b7f317f5`
- `db/ai-review/003_generation_history_attempts.sql` — `54320c2fc535da958fe3dc567de83d4431cdfe02`
- `db/ai-review/004_growth_plans.sql` — `7d78d7369dcd39eb60cb7383e4b70f29ea612828`
- `db/ai-review/005_mock_subscriptions.sql` — `630d2fe04d1f7f4c40755b2bb5ab2fc435c9737b`
- `db/ai-review/006_mock_agencies.sql` — `3853eee6b2e1a05f3a75a00a73eadda7abaa7027`
- `db/ai-review/007_mock_revenue.sql` — `d88725d7bb7c19e28cc15cc3cf6b51652317a5ae`
- `db/ai-review/008_secure_fixture_identities.sql` — `89eed0a35812540cac67712c983fb4dab153d0a8`
- `db/ai-review/009_unified_entitlements.sql` — `780f90be50fa44be09f5b20475117c61923a4cb1`
- `db/security-review/001_wallet_customer_rpc_guard.sql` — `f487f47515187c70ef9f9b38f02c1111e3efa500`
- `db/security-review/002_legacy_wallet_rpc_guards.sql` — `bbe184018224cc9ac79d9b6fa2b9b95e20931669`
- `db/security-review/003_session_revocation_review.sql` — `55850d6c991f01e26cbcdf57a1834044836b0303`
- `db/security-review/004_service_settlement_billing_refund.sql` — `1bbdf84f7e6c8b5517bd272cedfdf9be25ddbc9d`
- `db/security-review/005_cross_ledger_recovery.sql` — `7aae0ad53058c36ae4996db85aec7ff00bf59f86`
- `db/security-review/006_direct_capture_review.sql` — `d2062d4c518e8d88c3d76bcba4f9d7cf2e47318e`
- `db/security-review/007_manual_checkout_guard.sql` — `d245fd6f07795b8a20fe6a9b2dd383b810ee4230`
- `db/security-review/008_admin_financial_guard.sql` — `600a68fbbc2f4b5fe3c5f98d338d55344678be49`
- `db/security-review/009_reward_trigger_guard.sql` — `b342376297820e82538b48e7828cfe7b5b5a96d6`
- `db/security-review/010_manual_wallet_review_restore.sql` — `8496c95397c1b2f5abe7c9226a591d7a63d5fe58`
- `db/security-review/011_synthetic_bank_receipt_store.sql` — `9ccf644933e9e9d16196c7287cbaa6fd80483b08`
- `db/security-review/012_synthetic_bank_settlement.sql` — `907277b7a5a4cd2f82ef1397e7f07eaeb1142828`
- `docs/release/sql/atomic-manual-checkout-expand-REVIEW-ONLY.sql` — `65b6dbf38c12d13921489ab14b284ead77d64414`
- `docs/release/sql/financial-session-local-rehearsal.sql` — `38f4d538151b077cce7f47ecda63e926696583ca`
- `docs/release/sql/financial-session-wallet-refund-expand-REVIEW-ONLY.sql` — `aa3b143a3643576d91665b2adc9b9cdc5d1ed227`

All listed files are review or fixture SQL, not approved migrations. In particular AI 005 explicitly enforces zero charged paise and models mock subscriptions, so it cannot become real billing by changing a schema name. The bank fixture functions cannot be used as authenticated bank evidence. The atomic manual-checkout candidate must not overwrite the existing production RPC merely because the file exists.

## Required release sequence

1. **Representative restore:** obtain owner-authorized current schema/data backup and checksum, retain locally only; restore in a fresh isolated Supabase-compatible disposable environment, no network or real providers, no real auth tokens/sessions. Preserve original backup and existing evidence clone. Compare actual catalog roles/grants, schemas, defaults, constraints, indexes, triggers, extensions and migration versions; explain QA drift and each missing/ambiguous migration. Reconcile baseline order, wallet and reward ledger counts and totals without exporting personal rows.
2. **Session capability first:** extract the session-only portion of the reviewed forward candidate into a new reviewed migration only after restore parity. Review auth schema, transaction time/revocation semantics, role ownership, service-only permissions and session policy values approved by owner. Verify invalid/expired/revoked/admin-role-change cases using synthetic sessions. Do not turn on app financial gates until compatible capability exists in the tested environment.
3. **Financial continuity:** do not replace live checkout or refund flows without tested equivalent behavior. Refund candidate requires authoritative debit/fulfillment/reward and cross-provider claim evidence, concurrent writer tests and transaction-bound authorization. Verify reject/approval behavior for pending manual payments and exact split-wallet remaining amount; no real settlement from uploaded PDF or redacted report. Do not silently turn off manual payment handling in production.
4. **Real AI and billing:** design actual credit/account retention, tenant isolation, provider cost controls, idempotent subscription entitlement and reconciliation, authenticated provider verification; mock subscription and synthetic secure transport must stay disabled in production. Separate release scope and owner approval required.
5. **Release rehearsal:** run reviewed migration forward on representative isolated clone, verify all permissions/trigger behavior and no unexpected financial changes, rollback with reconciliation (never discard newly committed financial evidence), test existing checkout/payment/order workflows using no-charge fixtures and verify exact build/preview. Record exact migration hashes and application head.
6. **Go/no-go:** owner authorization required after evidence; do not merge/deploy automatically. Bank automation remains out of initial release. Existing live site stays unchanged.

## Immediate next action

Run the catalog-only `docs/release/sql/production-compatibility-preflight-READ-ONLY.sql` against a fresh authorized isolated restore, compare its aggregate/metadata output with production observations above. It runs in a read-only transaction and does not access payment rows. It is a targeted dependency check, not a complete parity proof. Actual restore access and output are not available in this chat; local operator needs to supply redacted results. Only after comparison prepare production-specific migration; no executable hosted migration is generated by this checkpoint.

## Local RPC parity rehearsal

Owner local preflight showed 74 public tables, 35 selected columns, 76 validated constraints and five shared RPC fingerprints matching live production exactly. Local effective anon/authenticated grants are broader than production, and atomic manual checkout RPC absent. Added docs/release/sql/local-rpc-parity-ROLLBACK-ONLY.sql: local database name/socket, PG17, no auth session/token rows, baseline exact fingerprints, temporary grant alignment, existing repository checkout candidate with production full-definition hash verification, six effective permission checks, rollback and post-rollback inventory. It does not execute any financial function or prove business behavior. Production checkout body hash f116b8e842427ef4af4b764e5719fc91, length 7624, full-definition hash ca5c65df0f3eaed772a42e9f80778e16. Owner execution required on network-none rehearsal container. No live DB changes. HOLD.

## Final integration checkpoint — local V2 PASS, release still HOLD

Owner supplied successful rollback-only RPC parity execution as supabase_admin: six production definition fingerprints and effective EXECUTE grants matched; checkout body hash f116b8e842427ef4af4b764e5719fc91; temporary capability removed and original five broader local grants restored. This is not persistent permission alignment.

Owner then created socialrush_financial_expand_candidate as a separate clone of socialrush_release_rehearsal and reported EXACT V2 ATOMIC REFUND REHEARSAL AND ROLLBACK PASS. Local script inspected in assistant workspace: SHA-256 c590f9f2f2577ad1fe4f2792c690a26be58d4c59b4d55f81b73c80a61dffdf75; both function blocks have matching lengths and FNV checksums against repository candidate (1274/17d94267 and 3825/568d02fc respectively). Owner output confirms service-only capability, wrong actor/invalid policy/revoked/expired/idle/blocked rejection, unpaid/partial/provider/fulfilled rejection, atomic balance/ledger/status and replay, and unchanged original row fingerprints (1076 orders, 1486 profiles, 718 transactions). These are owner-reported local execution results; not a hosted execution or live-data eligibility proof.

Exact application head 2963dd2e39990493e56d1c3f56e82c6d4521291a: CI 50035395645 six required jobs successful; both Vercel previews successful; optional performance job skipped. Current source inspection: financial-session.ts calls verifyFinancialSession; review-active-session-verifier.mjs invokes four-argument session RPC; atomic-wallet-refund.mjs passes order, verified actor/session and policy to five-argument RPC; status route uses it only for explicit eligible paid refund commands. These signatures align with the reviewed candidate. Session policy environment variables must be explicitly selected and approved (no fallback). Refund flag SOCIALRUSH_ATOMIC_WALLET_REFUND_V2 remains disabled, production-only when enabled. Do not install or set these on hosted projects from this review.

### Remaining operational release blockers (not further mock-feature work)

- Actual production session capability absent on last catalog read. Representative clone test does not certify live refresh-token/revocation races, actor locks, or every financial writer. Establish production-specific migration, current backup/restore parity, policy and rollback plan before caller cutover.
- Manual wallet approvals and verification_pending order processing are intentionally denied in draft, even with new session capability installed. Trusted bank evidence/atomic claim settlement or independently reviewed payment-preserving rollout is mandatory; do not silently suspend existing manual operations.
- External Razorpay refund POST returns reconciliation-required 503 with no provider dispatch. Provider reservation/recovery and actual capture/refund contracts are not installed. Atomic wallet cancellation does not replace this external refund flow. Existing legacy admin RPCs require transaction-bound actor review before full financial cutover.
- AI, agency and subscription fixture routes remain mock-only; no public release of mock billing or generation as real service. No new features authorized here.

### Go/no-go decision

NO-GO for full PR #778. The latest local results close targeted rehearsal gates only. No hosted SQL, environment updates, payments, merge or deploy. Owner decision needed on first production scope (existing payment continuity required; bank automation separate) and approval of real provider/authentication integration. Do not repeat passed synthetic phases or create further speculative review-only features. Prepare reviewed deployable migration and end-to-end no-charge application checks only when scope and prerequisites are established.
