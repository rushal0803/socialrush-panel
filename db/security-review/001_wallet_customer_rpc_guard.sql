-- REVIEW ONLY; NOT a production migration. Existing signatures and grants are retained.
-- This file intentionally refuses any database except the isolated regression fixture.
begin;
do $guard$
begin
 if current_database()<>'security_rpc_fixture' then raise exception 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED';end if;
 if not exists(select 1 from pg_proc where oid=to_regprocedure('public.checkout_custom_intent_with_wallet(uuid,text,text,integer,text)') and prosecdef and md5(replace(prosrc,chr(13),''))='6f289169bac137a372f0cfbb6f0e46d8') then raise exception 'BASELINE_DRIFT_CHECKOUT_CUSTOM_INTENT_WITH_WALLET';end if;
 if not exists(select 1 from pg_proc where oid=to_regprocedure('public.create_wallet_payment(numeric,text,text)') and prosecdef and md5(replace(prosrc,chr(13),''))='d511dd6daad964d4a48a0c42d4748107') then raise exception 'BASELINE_DRIFT_CREATE_WALLET_PAYMENT';end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.checkout_custom_intent_with_wallet(p_intent_id uuid, p_client_request_id text, p_service_code text, p_quantity integer, p_link text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_intent public.checkout_intents%rowtype;
  v_existing public.orders%rowtype;
  v_service public.services%rowtype;
  v_charge numeric(14,2);
  v_unit_price numeric(14,4);
  v_balance numeric(14,2);
  v_order_id uuid;
  v_client_id uuid;
  v_campaign_client_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  -- Direct RPC callers must satisfy the same account boundary as the server.
  if auth.jwt()->>'is_anonymous' is distinct from 'false' then raise exception 'PERMANENT_ACCOUNT_REQUIRED'; end if;
  if not exists (select 1 from public.profiles where id=v_user_id and is_blocked is false) then raise exception 'ACCOUNT_UNAVAILABLE'; end if;
  if p_intent_id is null or nullif(trim(p_client_request_id), '') is null then raise exception 'Checkout intent is required'; end if;

  select * into v_intent
  from public.checkout_intents
  where id = p_intent_id
  for update;

  if not found or v_intent.user_id is distinct from v_user_id then raise exception 'Checkout intent not found'; end if;
  if v_intent.client_request_id is distinct from trim(p_client_request_id)
     or v_intent.service_code is distinct from trim(p_service_code)
     or v_intent.quantity is distinct from p_quantity
     or v_intent.destination_link is distinct from trim(p_link) then
    raise exception 'Checkout intent details mismatch';
  end if;

  if v_intent.status = 'completed' then
    select * into v_existing from public.orders where id = v_intent.order_id and user_id = v_user_id;
    if not found then raise exception 'Completed checkout order not found'; end if;
    select balance into v_balance from public.profiles where id = v_user_id;
    return jsonb_build_object('id',v_existing.id,'charge',v_existing.charge,'balance',v_balance,'duplicate',true);
  end if;

  if v_intent.status = 'cancelled' then raise exception 'Checkout intent is cancelled'; end if;
  if v_intent.status = 'expired' or v_intent.expires_at <= now() then
    update public.checkout_intents set status='expired',updated_at=now() where id=v_intent.id;
    raise exception 'Checkout intent is expired';
  end if;
  if v_intent.status <> 'created' then raise exception 'Checkout intent status is invalid'; end if;

  v_client_id := v_intent.client_id;
  if v_client_id is not null and not exists (
    select 1 from public.customer_clients
    where id = v_client_id and user_id = v_user_id
  ) then
    raise exception 'Checkout client is unavailable';
  end if;

  if v_intent.campaign_id is not null then
    select client_id into v_campaign_client_id
    from public.campaigns
    where id = v_intent.campaign_id and user_id = v_user_id;

    if not found then raise exception 'Checkout campaign is unavailable'; end if;

    if v_campaign_client_id is not null then
      if v_client_id is null then
        v_client_id := v_campaign_client_id;
      elsif v_client_id <> v_campaign_client_id then
        raise exception 'Checkout client and campaign do not match';
      end if;
    end if;
  end if;

  select * into v_service
  from public.services
  where id=v_intent.service_id and status='active' and coalesce(accepts_new_orders,true)
  for share;

  if not found or v_service.health_status='paused' then raise exception 'Checkout intent service is unavailable'; end if;
  if v_intent.total_paise is null or v_intent.total_paise <= 0 or v_intent.currency <> 'INR' then
    raise exception 'Checkout intent amount is invalid';
  end if;

  select * into v_existing
  from public.orders
  where user_id=v_user_id and client_request_id::text=v_intent.client_request_id;

  if found then raise exception 'Checkout request ID already belongs to a different order'; end if;

  if exists (select 1 from public.transactions where user_id=v_user_id
    and provider_payment_id='wallet-split:'||v_intent.id::text) then
    raise exception 'Wallet already applied to manual checkout; finish the same payment';
  end if;
  v_charge := v_intent.total_paise::numeric/100;
  v_unit_price := round((v_charge*1000)/v_intent.quantity,4);

  update public.profiles
  set balance=balance-v_charge
  where id=v_user_id and is_blocked is false and balance>=v_charge
  returning balance into v_balance;

  if not found then raise exception 'Insufficient campaign budget'; end if;

  insert into public.orders(
    user_id,service_id,service_name,platform,link,quantity,unit_price,charge,status,
    package_name,client_request_id,notes,client_id,campaign_id
  )
  values(
    v_user_id,v_service.id,v_service.name,v_service.platform,v_intent.destination_link,
    v_intent.quantity,v_unit_price,v_charge,'pending','Custom',v_intent.client_request_id::uuid,
    v_intent.notes,v_client_id,v_intent.campaign_id
  )
  returning id into v_order_id;

  insert into public.transactions(user_id,amount,type,status,payment_method,description,metadata)
  values(
    v_user_id,v_charge,'debit','completed','wallet','Campaign checkout: '||v_service.name,
    jsonb_build_object(
      'order_id',v_order_id,
      'checkout_intent_id',v_intent.id,
      'service_code',v_intent.service_code,
      'quantity',v_intent.quantity,
      'total_paise',v_intent.total_paise,
      'currency',v_intent.currency,
      'client_id',v_client_id,
      'campaign_id',v_intent.campaign_id
    )
  );

  update public.checkout_intents
  set status='completed',order_id=v_order_id,completed_at=now(),updated_at=now()
  where id=v_intent.id;

  return jsonb_build_object('id',v_order_id,'charge',v_charge,'balance',v_balance,'duplicate',false);
end
$function$;

CREATE OR REPLACE FUNCTION public.create_wallet_payment(p_amount numeric, p_method text, p_provider_order_id text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id uuid; v_raw_method text; v_method text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  -- Direct RPC callers must satisfy the same account boundary as the server.
  if auth.jwt()->>'is_anonymous' is distinct from 'false' then raise exception 'PERMANENT_ACCOUNT_REQUIRED'; end if;
  if not exists (select 1 from public.profiles where id=auth.uid() and is_blocked is false for share) then raise exception 'ACCOUNT_UNAVAILABLE'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 500000 then raise exception 'Amount must be greater than 0 and at most 500000'; end if;
  v_raw_method := lower(trim(coalesce(p_method, '')));
  v_method := case
    when v_raw_method = 'upi' then 'upi'
    when v_raw_method = 'card' or v_raw_method = 'debit_card' or v_raw_method = 'credit_card' or position('debit' in v_raw_method) > 0 or position('credit' in v_raw_method) > 0 then 'card'
    when v_raw_method = 'netbanking' or v_raw_method = 'net_banking' or v_raw_method = 'net banking' or position('net' in v_raw_method) > 0 then 'netbanking'
    when v_raw_method = 'wallet' or position('wallet' in v_raw_method) > 0 then 'wallet'
    when v_raw_method = 'international_card' or position('international' in v_raw_method) > 0 then 'international_card'
    when v_raw_method = 'cashfree' then 'cashfree'
    else null end;
  if v_method is null then raise exception 'Unsupported payment method'; end if;
  insert into public.transactions (user_id,amount,type,status,payment_method,provider_order_id,description)
  values (auth.uid(),p_amount,'credit','pending',v_method,p_provider_order_id,'Wallet funding') returning id into v_id;
  return v_id;
end; $function$;

commit;
