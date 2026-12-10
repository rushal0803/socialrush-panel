-- REVIEW ONLY; exact production baseline guard, disposable database only.
BEGIN;
DO $guard$ BEGIN
 IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('private.qualify_referral_on_order_completion()') AND prosecdef AND md5(replace(prosrc,chr(13),''))='41b9ff60b8900697d5eb88a905a990db') OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.apply_first_order_wallet_bonus()') AND prosecdef AND md5(replace(prosrc,chr(13),''))='9abd4d223baf656a5366375ba69baebf') THEN RAISE EXCEPTION 'REWARD_TRIGGER_BASELINE_DRIFT'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION private.qualify_referral_on_order_completion()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
declare
  v_ref public.referral_attributions%rowtype;
  v_rules public.reward_programme_rules%rowtype;
  v_event_id uuid;
  v_transaction_id uuid;
begin
  if new.status is distinct from 'completed'
     or new.payment_status is null or new.payment_status not in ('paid', 'completed') then
    return new;
  end if;

  select *
  into v_ref
  from public.referral_attributions
  where referred_user_id = new.user_id
    and status = 'pending'
  for update;

  if not found then
    return new;
  end if;

  if v_ref.referrer_id is null or v_ref.referrer_id=new.user_id or v_ref.referred_user_id is distinct from new.user_id then
    return new;
  end if;
  if v_ref.expires_at is null or v_ref.expires_at <= now() then
    update public.referral_attributions
    set status = 'expired'
    where id = v_ref.id;
    return new;
  end if;

  select *
  into v_rules
  from public.reward_programme_rules
  where id = true for share;

  if not found
     or v_rules.enabled is distinct from true
     or v_rules.manual_approval is null
     or v_rules.minimum_order_amount is null or v_rules.minimum_order_amount::text in ('NaN','Infinity','-Infinity') or v_rules.minimum_order_amount<0
     or new.charge is null or new.charge::text in ('NaN','Infinity','-Infinity') or new.charge<=0 or new.charge < v_rules.minimum_order_amount
     or v_rules.referrer_reward is null or v_rules.referrer_reward::text in ('NaN','Infinity','-Infinity') or v_rules.referrer_reward<0 or v_rules.referrer_reward<>round(v_rules.referrer_reward,2) then
    return new;
  end if;

  if v_rules.referrer_reward>0 then
    perform 1 from public.profiles where id=v_ref.referrer_id and is_blocked is false and balance>=0 and balance::text not in ('NaN','Infinity','-Infinity') for update;
    if not found then return new; end if;
  end if;
  update public.referral_attributions
  set status = 'qualified',
      qualifying_order_id = new.id,
      qualified_at = now()
  where id = v_ref.id;

  if coalesce(v_rules.referrer_reward, 0) <= 0 then
    return new;
  end if;

  insert into public.customer_reward_events(
    user_id,
    event_type,
    referral_id,
    qualifying_order_id,
    amount,
    status,
    source,
    internal_note
  )
  values(
    v_ref.referrer_id,
    'referral_reward',
    v_ref.id,
    new.id,
    v_rules.referrer_reward,
    case when v_rules.manual_approval then 'pending' else 'approved' end,
    'referral_growth_loop',
    'Referral reward created after qualifying referred-customer order'
  )
  on conflict do nothing
  returning id into v_event_id;

  if v_event_id is null or v_rules.manual_approval then
    return new;
  end if;

  update public.profiles
  set balance = balance + v_rules.referrer_reward
  where id = v_ref.referrer_id and is_blocked is false;
  if not found then raise exception 'REFERRAL_PROFILE_CHANGED'; end if;

  insert into public.transactions(
    user_id,
    amount,
    type,
    status,
    payment_method,
    description,
    metadata
  )
  values(
    v_ref.referrer_id,
    v_rules.referrer_reward,
    'reward',
    'completed',
    'reward',
    'Referral reward',
    jsonb_build_object(
      'reward_event_id', v_event_id,
      'referral_id', v_ref.id,
      'qualifying_order_id', new.id,
      'reward_type', 'referral_reward'
    )
  )
  returning id into v_transaction_id;

  update public.customer_reward_events
  set status = 'credited',
      transaction_id = v_transaction_id,
      updated_at = now()
  where id = v_event_id;

  update public.referral_attributions
  set status = 'rewarded',
      rewarded_at = now()
  where id = v_ref.id;

  return new;
end
$function$;

CREATE OR REPLACE FUNCTION public.apply_first_order_wallet_bonus()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.reward_programme_rules%rowtype;
  first_order_id uuid;
  reward_event_id uuid;
  v_transaction_id uuid;
begin
  if new.status is distinct from 'completed'
     or new.payment_status is null or new.payment_status not in ('paid','completed') then
    return new;
  end if;

  select * into r
  from public.reward_programme_rules
  where id=true for share;

  if not found
     or r.enabled is distinct from true
     or r.manual_approval is distinct from false
     or r.new_customer_reward is null or r.new_customer_reward::text in ('NaN','Infinity','-Infinity') or r.new_customer_reward<=0 or r.new_customer_reward<>round(r.new_customer_reward,2)
     or r.minimum_order_amount is null or r.minimum_order_amount::text in ('NaN','Infinity','-Infinity') or r.minimum_order_amount<0
     or new.charge is null or new.charge::text in ('NaN','Infinity','-Infinity') or new.charge<=0 or new.charge < r.minimum_order_amount
     or new.created_at is null or r.updated_at is null or new.created_at < r.updated_at then
    return new;
  end if;

  perform 1 from public.profiles where id=new.user_id and is_blocked is false and balance>=0 and balance::text not in ('NaN','Infinity','-Infinity') for update;
  if not found then return new; end if;
  select o.id into first_order_id
  from public.orders o
  where o.user_id=new.user_id
    and o.status not in ('cancelled','refunded','failed')
    and coalesce(o.payment_status,'paid') not in ('cancelled','refunded','failed')
  order by o.created_at asc,o.id asc
  limit 1;

  if first_order_id is distinct from new.id then
    return new;
  end if;

  insert into public.customer_reward_events(
    user_id,event_type,qualifying_order_id,amount,status,source,internal_note
  )
  values(
    new.user_id,'promotional_credit',new.id,r.new_customer_reward,'pending',
    'first_order_bonus',
    'Automatic first-order wallet bonus after qualifying completed order'
  )
  on conflict do nothing
  returning id into reward_event_id;

  if reward_event_id is null then
    return new;
  end if;

  update public.profiles
  set balance=balance+r.new_customer_reward
  where id=new.user_id and is_blocked is false;
  if not found then raise exception 'BONUS_PROFILE_CHANGED'; end if;

  insert into public.transactions(
    user_id,amount,type,status,payment_method,description,metadata
  )
  values(
    new.user_id,
    r.new_customer_reward,
    'reward',
    'completed',
    'reward',
    'First order bonus',
    jsonb_build_object(
      'reward_event_id',reward_event_id,
      'qualifying_order_id',new.id,
      'reward_type','first_order_bonus'
    )
  )
  returning id into v_transaction_id;

  update public.customer_reward_events
  set status='credited',
      transaction_id=v_transaction_id,
      updated_at=now()
  where id=reward_event_id;

  return new;
end
$function$;

COMMIT;
