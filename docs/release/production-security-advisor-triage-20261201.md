# Production Supabase security advisor triage — 2026-12-01

Read-only findings. **No privilege, policy or Auth setting was changed.** Supabase advisor flags exposures, not necessarily confirmed vulnerabilities.

## Findings
- WARN: 1 anonymous-executable SECURITY DEFINER RPC: `record_analytics_event`. Public analytics may be intentional; audit function body, input limits, abuse prevention and whether SECURITY INVOKER is viable before changes.
- WARN: 21 authenticated-executable SECURITY DEFINER RPCs: `apply_wallet_to_manual_checkout`, `assign_my_order_to_campaign`, `checkout_campaign_with_wallet`, `checkout_custom_intent_with_wallet`, `create_support_ticket`, `create_support_ticket_with_reference`, `create_wallet_payment`, `ensure_my_referral_code`, `is_admin`, `mark_support_ticket_read`, `place_campaign`, `place_order`, `record_analytics_event`, `reply_to_support_ticket`, `request_order_refill`, `request_review_removal`, `resolve_my_support_ticket`, `submit_verified_review`, `update_my_account`, `update_my_settings`, `update_pending_review`.
- INFO: RLS enabled with no policies on `cashfree_checkout_payment_attempts` and `order_notification_outbox`. This may intentionally deny direct client access; check service-role usage and function paths before adding policies.
- WARN: leaked password protection not enabled. Evaluate enabling via a separate Auth configuration change with owner approval and account impact review.
- Health advisor: no findings.

## Checkout release priority
1. Legacy `apply_wallet_to_manual_checkout`, `checkout_campaign_with_wallet`, `place_order`, `place_campaign` are in the staged **contract** candidate. Do **not** revoke before atomic RPC expand + compatible app deploy + downstream consumer audit.
2. `checkout_custom_intent_with_wallet` and `create_wallet_payment` also have authenticated SECURITY DEFINER exposure; separately review ownership checks, idempotency, monetary validation and active client usage. Do not blindly revoke.
3. Remaining authenticated RPCs require per-function authz/body review; advisor alone does not establish exploitability.

Reference: https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable

## Read-only RPC body inspection follow-up
- `checkout_custom_intent_with_wallet` (production): SECURITY DEFINER, uses `auth.uid()`, locks the checkout intent `FOR UPDATE`, checks ownership, intent details/status and existing order, checks wallet-split duplicate, and updates profile balance conditionally. These are positive controls, **not** proof of complete security; function remains exposed to authenticated users.
- `create_wallet_payment` (production): SECURITY DEFINER, checks `auth.uid()`, validates amount >0 and <=500000, normalizes payment method, and inserts a **pending** credit transaction. No wallet balance credit was observed in this function body. Audit downstream settlement/webhooks separately for idempotency and provider authentication; do not infer an exploit from advisor warning alone.
- No SQL changes, permission revokes or real payments performed during inspection.
