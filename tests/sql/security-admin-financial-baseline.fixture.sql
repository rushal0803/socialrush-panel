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
  if p_amount <= 0 then raise exception 'Amount must be greater than zero'; end if;
  if p_operation not in ('add', 'deduct') then raise exception 'Invalid balance operation'; end if;

  if p_operation = 'deduct' then
    update public.profiles
    set balance = balance - p_amount
    where id = p_user_id and balance >= p_amount
    returning balance into v_new_balance;
    v_type := 'debit';
  else
    update public.profiles
    set balance = balance + p_amount
    where id = p_user_id
    returning balance into v_new_balance;
    v_type := 'credit';
  end if;

  if v_new_balance is null then raise exception 'User not found or insufficient balance'; end if;

  insert into public.transactions (user_id, amount, type, status)
  values (p_user_id, p_amount, v_type, 'completed');

  return v_new_balance;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_credit_reward(p_event uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$declare e customer_reward_events%rowtype;o orders%rowtype;t uuid;r reward_programme_rules%rowtype;begin if coalesce(auth.jwt()->>'role', '') <> 'service_role' and not public.is_admin() then raise exception 'Admin required';end if;select * into e from customer_reward_events where id=p_event for update;if e.status='credited' then return e.transaction_id;end if;select * into r from reward_programme_rules where id=true;if not r.enabled then raise exception 'Programme disabled';end if;select * into o from orders where id=e.qualifying_order_id for update;if o.id is null or o.user_id is distinct from(case when e.event_type='referral_reward' then (select referred_user_id from referral_attributions where id=e.referral_id) else e.user_id end) or o.status<>'completed' or coalesce(o.payment_status,'paid') not in('paid','completed') or o.charge<r.minimum_order_amount then raise exception 'Order is not qualifying';end if;if exists(select 1 from transactions where metadata->>'reward_event_id'=e.id::text and status='completed')then select id into t from transactions where metadata->>'reward_event_id'=e.id::text and status='completed';return t;end if;update profiles set balance=balance+e.amount where id=e.user_id;insert into transactions(user_id,amount,type,status,payment_method,description,metadata)values(e.user_id,e.amount,'reward','completed','reward',replace(initcap(replace(e.event_type,'_',' ')),' Reward Reward',' Reward'),jsonb_build_object('reward_event_id',e.id,'qualifying_order_id',e.qualifying_order_id))returning id into t;update customer_reward_events set status='credited',transaction_id=t,updated_at=now() where id=e.id;update referral_attributions set status='rewarded',rewarded_at=now() where id=e.referral_id;return t;end$function$;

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
  if p_decision not in ('approve', 'reject') then raise exception 'Invalid payment decision'; end if;

  select * into v_transaction
  from public.transactions
  where id = p_transaction_id
  for update;

  if not found then raise exception 'Payment not found'; end if;
  if v_transaction.status <> 'pending' then raise exception 'Payment has already been reviewed'; end if;
  if v_transaction.type <> 'credit' then raise exception 'Only pending credit payments can be reviewed'; end if;
  if coalesce(v_transaction.payment_method, '') <> 'manual_upi' then
    raise exception 'Only manual payments can be reviewed by an administrator';
  end if;

  if p_decision = 'approve' then
    update public.profiles
      set balance = balance + v_transaction.amount
      where id = v_transaction.user_id;
    update public.transactions set status = 'completed' where id = p_transaction_id;
  else
    update public.transactions set status = 'failed' where id = p_transaction_id;
  end if;
end;
$function$;
