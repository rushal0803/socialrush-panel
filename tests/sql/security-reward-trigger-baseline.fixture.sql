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
  if new.status <> 'completed'
     or coalesce(new.payment_status, 'paid') not in ('paid', 'completed') then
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

  if v_ref.expires_at < now() then
    update public.referral_attributions
    set status = 'expired'
    where id = v_ref.id;
    return new;
  end if;

  select *
  into v_rules
  from public.reward_programme_rules
  where id = true;

  if not found
     or not v_rules.enabled
     or coalesce(new.charge, 0) < v_rules.minimum_order_amount then
    return new;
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
  set balance = coalesce(balance, 0) + v_rules.referrer_reward
  where id = v_ref.referrer_id;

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
  if new.status <> 'completed'
     or coalesce(new.payment_status,'paid') not in ('paid','completed') then
    return new;
  end if;

  select * into r
  from public.reward_programme_rules
  where id=true;

  if not found
     or not r.enabled
     or r.manual_approval
     or coalesce(r.new_customer_reward,0) <= 0
     or coalesce(new.charge,0) < r.minimum_order_amount
     or new.created_at < r.updated_at then
    return new;
  end if;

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
  set balance=coalesce(balance,0)+r.new_customer_reward
  where id=new.user_id;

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
