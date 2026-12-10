-- REVIEW ONLY: no hosted migration.
BEGIN;
DO $guard$ BEGIN
 IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.admin_adjust_balance(uuid,numeric,text)') AND prosecdef AND md5(replace(prosrc,chr(13),''))='f902a785ccd8ef0a9d35726288911307') THEN RAISE EXCEPTION 'ADMIN_BASELINE_DRIFT'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.admin_credit_reward(uuid)') AND prosecdef AND md5(replace(prosrc,chr(13),''))='61617c7526134cde4b8ca51a057967cd') THEN RAISE EXCEPTION 'ADMIN_BASELINE_DRIFT'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.admin_review_payment(uuid,text)') AND prosecdef AND md5(replace(prosrc,chr(13),''))='78865217052145ab40017aae4622ecc3') THEN RAISE EXCEPTION 'ADMIN_BASELINE_DRIFT'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.admin_adjust_balance(p_user_id uuid, p_amount numeric, p_operation text)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_new_balance numeric(14, 2);
  v_type text;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' and not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount <= 0 or p_amount<>round(p_amount,2) then raise exception 'Amount must be greater than zero'; end if;
  if p_operation is null or p_operation not in ('add', 'deduct') then raise exception 'Invalid balance operation'; end if;

  if p_operation = 'deduct' then
    update public.profiles
    set balance = balance - p_amount
    where id = p_user_id and balance >= p_amount and balance::text not in ('NaN','Infinity','-Infinity')
    returning balance into v_new_balance;
    v_type := 'debit';
  else
    update public.profiles
    set balance = balance + p_amount
    where id = p_user_id and balance >= 0 and balance::text not in ('NaN','Infinity','-Infinity')
    returning balance into v_new_balance;
    v_type := 'credit';
  end if;

  if v_new_balance is null then raise exception 'User not found or insufficient balance'; end if;

  insert into public.transactions (user_id, amount, type, status)
  values (p_user_id, p_amount, v_type, 'completed');

  return v_new_balance;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_review_payment(p_transaction_id uuid, p_decision text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_transaction public.transactions%rowtype;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' and not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_decision is null or p_decision not in ('approve', 'reject') then raise exception 'Invalid payment decision'; end if;

  select * into v_transaction
  from public.transactions
  where id = p_transaction_id
  for update;

  if not found then raise exception 'Payment not found'; end if;
  if v_transaction.status is distinct from 'pending' then raise exception 'Payment has already been reviewed'; end if;
  if v_transaction.type is distinct from 'credit' then raise exception 'Only pending credit payments can be reviewed'; end if;
  if coalesce(v_transaction.payment_method, '') <> 'manual_upi' then
    raise exception 'Only manual payments can be reviewed by an administrator';
  end if;

  if p_decision = 'approve' then
    if v_transaction.amount is null or v_transaction.amount::text in ('NaN','Infinity','-Infinity') or v_transaction.amount<=0 or v_transaction.amount<>round(v_transaction.amount,2) then raise exception 'Invalid deposit amount'; end if;
    update public.profiles
      set balance = balance + v_transaction.amount
      where id = v_transaction.user_id and balance>=0 and balance::text not in ('NaN','Infinity','-Infinity');
    if not found then raise exception 'Wallet profile unavailable'; end if;
    update public.transactions set status = 'completed' where id = p_transaction_id;
  else
    update public.transactions set status = 'failed' where id = p_transaction_id;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_credit_reward(p_event uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE e public.customer_reward_events%rowtype; o public.orders%rowtype; r public.reward_programme_rules%rowtype; a public.referral_attributions%rowtype; t uuid;
BEGIN
 IF coalesce(auth.jwt()->>'role','')<>'service_role' AND NOT public.is_admin() THEN RAISE EXCEPTION 'Admin required'; END IF;
 SELECT * INTO e FROM public.customer_reward_events WHERE id=p_event FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'REWARD_NOT_FOUND'; END IF;
 IF e.status='credited' THEN
  SELECT id INTO t FROM public.transactions WHERE id=e.transaction_id AND user_id=e.user_id AND type='reward' AND status='completed' AND amount=e.amount AND metadata->>'reward_event_id'=e.id::text;
  IF NOT FOUND THEN RAISE EXCEPTION 'REWARD_LEDGER_MISMATCH'; END IF;
  RETURN t;
 END IF;
 IF e.status NOT IN ('pending','approved') OR e.event_type NOT IN ('referral_reward','loyalty_reward','promotional_credit') OR e.amount IS NULL OR e.amount::text IN ('NaN','Infinity','-Infinity') OR e.amount<=0 OR e.amount<>round(e.amount,2) OR e.transaction_id IS NOT NULL THEN RAISE EXCEPTION 'REWARD_EVENT_INVALID'; END IF;
 SELECT * INTO r FROM public.reward_programme_rules WHERE id=true FOR SHARE;
 IF NOT FOUND OR r.enabled IS DISTINCT FROM true OR r.minimum_order_amount IS NULL OR r.minimum_order_amount::text IN ('NaN','Infinity','-Infinity') OR r.minimum_order_amount<0 THEN RAISE EXCEPTION 'REWARD_RULE_UNAVAILABLE'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=e.qualifying_order_id FOR UPDATE;
 IF NOT FOUND OR o.status IS DISTINCT FROM 'completed' OR o.payment_status IS NULL OR o.payment_status NOT IN ('paid','completed') OR o.charge IS NULL OR o.charge::text IN ('NaN','Infinity','-Infinity') OR o.charge<r.minimum_order_amount THEN RAISE EXCEPTION 'REWARD_ORDER_INVALID'; END IF;
 IF e.event_type='referral_reward' THEN
  SELECT * INTO a FROM public.referral_attributions WHERE id=e.referral_id FOR UPDATE;
  IF NOT FOUND OR a.status IS DISTINCT FROM 'qualified' OR a.referrer_id IS DISTINCT FROM e.user_id OR a.referred_user_id IS DISTINCT FROM o.user_id OR a.referred_user_id=a.referrer_id OR a.qualifying_order_id IS DISTINCT FROM o.id OR a.qualified_at IS NULL OR a.expires_at IS NULL OR a.qualified_at>a.expires_at THEN RAISE EXCEPTION 'REWARD_REFERRAL_INVALID'; END IF;
 ELSE
  IF e.referral_id IS NOT NULL OR o.user_id IS DISTINCT FROM e.user_id THEN RAISE EXCEPTION 'REWARD_OWNER_INVALID'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.transactions WHERE metadata->>'reward_event_id'=e.id::text) THEN RAISE EXCEPTION 'REWARD_LEDGER_MISMATCH'; END IF;
 UPDATE public.profiles SET balance=balance+e.amount WHERE id=e.user_id AND is_blocked IS FALSE AND balance>=0 AND balance::text NOT IN ('NaN','Infinity','-Infinity');
 IF NOT FOUND THEN RAISE EXCEPTION 'REWARD_PROFILE_UNAVAILABLE'; END IF;
 INSERT INTO public.transactions(user_id,amount,type,status,payment_method,description,metadata) VALUES(e.user_id,e.amount,'reward','completed','reward','Reviewed reward',jsonb_build_object('reward_event_id',e.id,'qualifying_order_id',o.id)) RETURNING id INTO t;
 UPDATE public.customer_reward_events SET status='credited',transaction_id=t,updated_at=now() WHERE id=e.id;
 IF e.event_type='referral_reward' THEN UPDATE public.referral_attributions SET status='rewarded',rewarded_at=now() WHERE id=a.id; END IF;
 RETURN t;
END $fn$;

-- Service-only replay-safe review wrapper; actor must be derived from authoritative session.
CREATE TABLE billing_review.admin_balance_operations(
 operation_id uuid PRIMARY KEY,actor_id uuid NOT NULL,target_id uuid NOT NULL,amount numeric(14,2) NOT NULL CHECK(amount>0),operation text NOT NULL CHECK(operation IN ('add','deduct')),balance_after numeric(14,2) NOT NULL);
ALTER TABLE billing_review.admin_balance_operations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON billing_review.admin_balance_operations FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION billing_review.adjust_balance_once(p_id uuid,p_actor uuid,p_target uuid,p_amount numeric,p_operation text)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE prior billing_review.admin_balance_operations%rowtype; result numeric;
BEGIN
 IF p_id IS NULL OR p_actor IS NULL OR p_target IS NULL OR p_actor=p_target OR p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount<=0 OR p_amount<>round(p_amount,2) OR p_operation IS NULL OR p_operation NOT IN ('add','deduct') THEN RAISE EXCEPTION 'ADJUSTMENT_INVALID'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_id::text,0));
 PERFORM 1 FROM public.profiles WHERE id=p_actor AND role='admin' AND is_blocked IS FALSE FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ADMIN_UNAVAILABLE'; END IF;
 SELECT * INTO prior FROM billing_review.admin_balance_operations WHERE operation_id=p_id;
 IF FOUND THEN
  IF (prior.actor_id,prior.target_id,prior.amount,prior.operation) IS DISTINCT FROM (p_actor,p_target,p_amount,p_operation) THEN RAISE EXCEPTION 'ADJUSTMENT_REPLAY_CONFLICT'; END IF;
  RETURN prior.balance_after;
 END IF;
 result:=public.admin_adjust_balance(p_target,p_amount,p_operation);
 INSERT INTO billing_review.admin_balance_operations VALUES(p_id,p_actor,p_target,p_amount,p_operation,result);
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION billing_review.adjust_balance_once(uuid,uuid,uuid,numeric,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION billing_review.adjust_balance_once(uuid,uuid,uuid,numeric,text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.admin_adjust_balance(uuid,numeric,text) FROM service_role;
COMMIT;
