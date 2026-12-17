-- FORWARD CANDIDATE ONLY. NOT an automatic migration; never db push.
-- Deliberately local-clone-only. Do not run on the existing evidence clone.
-- A separate approved production migration must be generated after parity and
-- trusted fulfillment/debit/claim audit. No new capabilities enabled in hosted DB.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$ BEGIN
 IF current_database()<>'socialrush_financial_expand_candidate' OR inet_server_addr() IS NOT NULL
 THEN RAISE EXCEPTION 'DISPOSABLE_LOCAL_EXPAND_CLONE_REQUIRED'; END IF;
 IF to_regprocedure('public.ai_verify_active_session_review(uuid,uuid,integer,integer)') IS NOT NULL
 OR to_regprocedure('public.admin_cancel_wallet_order_v2(uuid,uuid,uuid,integer,integer)') IS NOT NULL
 THEN RAISE EXCEPTION 'CAPABILITY_ALREADY_EXISTS'; END IF;
END $guard$;
CREATE FUNCTION public.ai_verify_active_session_review(p_user_id uuid,p_session_id uuid,p_max_age_seconds integer,p_idle_seconds integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT COALESCE(p_user_id IS NOT NULL AND p_session_id IS NOT NULL
   AND p_max_age_seconds BETWEEN 1 AND 31536000
   AND p_idle_seconds BETWEEN 1 AND p_max_age_seconds
   AND EXISTS (
     SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
     WHERE s.id=p_session_id AND s.user_id=p_user_id
       AND u.is_anonymous IS FALSE AND u.deleted_at IS NULL
       AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp())
       AND s.created_at IS NOT NULL AND s.created_at<=statement_timestamp()
       AND s.created_at>statement_timestamp()-make_interval(secs=>p_max_age_seconds)
       AND (s.not_after IS NULL OR s.not_after>statement_timestamp())
       AND COALESCE(s.refreshed_at AT TIME ZONE 'UTC',s.created_at)<=statement_timestamp()
       AND COALESCE(s.refreshed_at AT TIME ZONE 'UTC',s.created_at)>statement_timestamp()-make_interval(secs=>p_idle_seconds)
       AND EXISTS(SELECT 1 FROM auth.refresh_tokens rt WHERE rt.session_id=s.id AND rt.user_id=s.user_id::text AND rt.revoked IS FALSE)
   ),false)
$fn$;
ALTER FUNCTION public.ai_verify_active_session_review(uuid,uuid,integer,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.ai_verify_active_session_review(uuid,uuid,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ai_verify_active_session_review(uuid,uuid,integer,integer) TO service_role;

CREATE FUNCTION public.admin_cancel_wallet_order_v2(p_order uuid,p_actor uuid,p_session uuid,p_max_age_seconds integer,p_idle_seconds integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE o public.orders%rowtype; d public.transactions%rowtype; r public.transactions%rowtype; n bigint;
BEGIN
 IF coalesce(auth.jwt()->>'role','')<>'service_role' THEN RAISE EXCEPTION 'SERVICE_ROLE_REQUIRED'; END IF;
 IF p_actor IS NULL OR p_session IS NULL OR p_order IS NULL THEN RAISE EXCEPTION 'ACTOR_REQUIRED'; END IF;
 PERFORM 1 FROM public.profiles WHERE id=p_actor AND role='admin' AND is_blocked IS FALSE FOR SHARE;
 IF NOT FOUND OR public.ai_verify_active_session_review(p_actor,p_session,p_max_age_seconds,p_idle_seconds) IS DISTINCT FROM true THEN RAISE EXCEPTION 'ACTIVE_ADMIN_REQUIRED'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=p_order FOR UPDATE;
 IF NOT FOUND OR o.user_id IS NULL OR o.user_id=p_actor OR o.payment_status IS DISTINCT FROM 'paid'
 OR o.provider_order_id IS NOT NULL OR o.charge IS NULL OR o.charge::text IN ('NaN','Infinity','-Infinity')
 OR o.charge<=0 OR o.charge<>round(o.charge,2)
 OR coalesce(o.partial_quantity_delivered,0)<>0 OR coalesce(o.delivered_count,0)<>0
 OR EXISTS(SELECT 1 FROM public.customer_reward_events e WHERE e.qualifying_order_id=o.id)
 THEN RAISE EXCEPTION 'REFUND_ORDER_UNVERIFIED'; END IF;
 SELECT count(*) INTO n FROM public.transactions WHERE metadata->>'order_id'=o.id::text AND type='debit';
 IF n<>1 THEN RAISE EXCEPTION 'REFUND_DEBIT_UNVERIFIED'; END IF;
 SELECT * INTO d FROM public.transactions WHERE metadata->>'order_id'=o.id::text AND type='debit' FOR UPDATE;
 IF d.user_id IS DISTINCT FROM o.user_id OR d.status IS DISTINCT FROM 'completed' OR d.payment_method IS DISTINCT FROM 'wallet' OR d.amount IS DISTINCT FROM o.charge THEN RAISE EXCEPTION 'REFUND_DEBIT_UNVERIFIED'; END IF;
 SELECT count(*) INTO n FROM public.transactions WHERE type='refund' AND (metadata->>'order_id'=o.id::text OR description ILIKE '%'||o.id::text||'%');
 IF n>0 THEN
  IF n<>1 OR o.status IS DISTINCT FROM 'refunded' THEN RAISE EXCEPTION 'REFUND_LEDGER_CONFLICT'; END IF;
  SELECT * INTO r FROM public.transactions WHERE type='refund' AND (metadata->>'order_id'=o.id::text OR description ILIKE '%'||o.id::text||'%') FOR UPDATE;
  IF r.user_id IS DISTINCT FROM o.user_id OR r.amount IS DISTINCT FROM o.charge OR r.status IS DISTINCT FROM 'completed' OR r.payment_method IS DISTINCT FROM 'wallet' OR r.metadata->>'refund_kind' IS DISTINCT FROM 'atomic_wallet_cancellation' OR r.metadata->>'debit_id' IS DISTINCT FROM d.id::text THEN RAISE EXCEPTION 'REFUND_LEDGER_CONFLICT'; END IF;
  RETURN jsonb_build_object('duplicate',true,'refund_id',r.id,'amount',r.amount);
 END IF;
 IF o.status IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'REFUND_ORDER_NOT_PENDING'; END IF;
 -- Recheck active session immediately before any money write, after order lock.
 IF public.ai_verify_active_session_review(p_actor,p_session,p_max_age_seconds,p_idle_seconds) IS DISTINCT FROM true THEN RAISE EXCEPTION 'ACTIVE_ADMIN_REQUIRED'; END IF;
 UPDATE public.profiles SET balance=balance+o.charge WHERE id=o.user_id AND is_blocked IS FALSE AND balance>=0 AND balance::text NOT IN ('NaN','Infinity','-Infinity');
 IF NOT FOUND THEN RAISE EXCEPTION 'REFUND_PROFILE_UNAVAILABLE'; END IF;
 INSERT INTO public.transactions(user_id,amount,type,status,payment_method,description,metadata)
 VALUES(o.user_id,o.charge,'refund','completed','wallet','Atomic wallet cancellation '||o.id,jsonb_build_object('order_id',o.id,'refund_kind','atomic_wallet_cancellation','debit_id',d.id,'actor_id',p_actor)) RETURNING * INTO r;
 UPDATE public.orders SET status='refunded' WHERE id=o.id;
 RETURN jsonb_build_object('duplicate',false,'refund_id',r.id,'amount',r.amount);
END $fn$;
ALTER FUNCTION public.admin_cancel_wallet_order_v2(uuid,uuid,uuid,integer,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_cancel_wallet_order_v2(uuid,uuid,uuid,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_cancel_wallet_order_v2(uuid,uuid,uuid,integer,integer) TO service_role;
DO $acl$ BEGIN
 IF has_function_privilege('anon','public.ai_verify_active_session_review(uuid,uuid,integer,integer)','EXECUTE')
 OR has_function_privilege('authenticated','public.ai_verify_active_session_review(uuid,uuid,integer,integer)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.ai_verify_active_session_review(uuid,uuid,integer,integer)','EXECUTE')
 OR has_function_privilege('anon','public.admin_cancel_wallet_order_v2(uuid,uuid,uuid,integer,integer)','EXECUTE')
 OR has_function_privilege('authenticated','public.admin_cancel_wallet_order_v2(uuid,uuid,uuid,integer,integer)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.admin_cancel_wallet_order_v2(uuid,uuid,uuid,integer,integer)','EXECUTE')
 THEN RAISE EXCEPTION 'CAPABILITY_ACL_INVALID'; END IF;
END $acl$;
COMMIT;
