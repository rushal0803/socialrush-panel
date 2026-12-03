-- REVIEW ONLY: CONTRACT PHASE, NEVER RUN BEFORE APP CUTOVER.
-- Operator must confirm all legacy consumers are retired, production backup
-- restore is tested, new app and atomic RPC are live, and rollback is approved.
-- This file is intentionally outside supabase/migrations to prevent bulk replay.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.checkout_campaign_with_wallet(bigint,text,text,integer,uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.place_order(bigint,text,integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.place_campaign(bigint,text,text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.apply_wallet_to_manual_checkout(uuid,uuid,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_campaign_with_wallet(bigint,text,text,integer,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.place_order(bigint,text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.place_campaign(bigint,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_wallet_to_manual_checkout(uuid,uuid,numeric) TO service_role;
COMMIT;
