-- REVIEW ONLY: exact source checks; never apply to a hosted database.
BEGIN;
DO $guard$ BEGIN
 IF current_database() <> 'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.apply_wallet_to_manual_checkout(uuid,uuid,numeric)') AND prosecdef AND md5(replace(prosrc,chr(13),''))='47f38ab7285bb0e54e53ed73024f9a37') THEN RAISE EXCEPTION 'BASELINE_DRIFT_APPLY_WALLET_TO_MANUAL_CHECKOUT'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.checkout_campaign_with_wallet(bigint,text,text,integer,uuid)') AND prosecdef AND md5(replace(prosrc,chr(13),''))='3db3c33f41cc77764e9ddb5143343fa1') THEN RAISE EXCEPTION 'BASELINE_DRIFT_CHECKOUT_CAMPAIGN_WITH_WALLET'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.place_campaign(bigint,text,text)') AND prosecdef AND md5(replace(prosrc,chr(13),''))='386ce84b88a4061b512ba14625f7baf7') THEN RAISE EXCEPTION 'BASELINE_DRIFT_PLACE_CAMPAIGN'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.place_order(bigint,text,integer)') AND prosecdef AND md5(replace(prosrc,chr(13),''))='cd0abe672ec7b5f988a9b65f8efd7c41') THEN RAISE EXCEPTION 'BASELINE_DRIFT_PLACE_ORDER'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.apply_wallet_to_manual_checkout(p_intent_id uuid, p_client_request_id uuid, p_expected_wallet numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user uuid:=auth.uid();
  v_intent public.checkout_intents%rowtype;
  v_balance numeric;
  v_total numeric;
  v_applied numeric;
  v_remaining numeric;
  v_existing public.transactions%rowtype;
begin
  if v_user is null then raise exception 'authentication required'; end if;
  if auth.jwt()->'is_anonymous' is distinct from 'false'::jsonb then raise exception 'PERMANENT_ACCOUNT_REQUIRED'; end if;
  perform 1 from public.profiles where id=v_user and is_blocked is false;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;
  if p_expected_wallet is null or p_expected_wallet < 0 then raise exception 'invalid wallet amount'; end if;

  select * into v_intent from public.checkout_intents
  where id=p_intent_id and user_id=v_user and client_request_id=p_client_request_id::text
  for update;
  if not found then raise exception 'checkout intent not found'; end if;
  perform 1 from public.profiles where id=v_user and is_blocked is false for update;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;
  if v_intent.status<>'created' then raise exception 'checkout intent conflict'; end if;
  if v_intent.expires_at<=now() then raise exception 'checkout intent expired'; end if;

  if v_intent.currency is distinct from 'INR' or v_intent.total_paise is null or v_intent.total_paise<=0 then raise exception 'checkout amount invalid'; end if;
  if exists(select 1 from public.orders where user_id=v_user and client_request_id=p_client_request_id) then
    raise exception 'checkout request already has an order';
  end if;
  v_total:=v_intent.total_paise::numeric/100;
  select * into v_existing from public.transactions
  where user_id=v_user and provider_payment_id='wallet-split:'||p_intent_id::text limit 1;
  if found then
    v_applied:=abs(coalesce(v_existing.amount,0));
    return jsonb_build_object('wallet_applied',v_applied,'remaining',greatest(v_total-v_applied,0),'duplicate',true);
  end if;

  select greatest(coalesce(balance,0),0) into v_balance
  from public.profiles where id=v_user for update;
  if not found then raise exception 'wallet profile not found'; end if;
  v_applied:=least(v_balance,v_total);

  if round(v_applied,2) <> round(p_expected_wallet,2) then
    raise exception 'wallet balance changed; refresh checkout';
  end if;

  v_remaining:=greatest(v_total-v_applied,0);
  -- Do not debit here when the caller must use the wallet-only order flow.
  if v_remaining<=0 then
    return jsonb_build_object('wallet_applied',v_applied,'remaining',0,'duplicate',false);
  end if;
  if v_applied>0 then
    update public.profiles set balance=balance-v_applied,updated_at=now() where id=v_user;
    insert into public.transactions(user_id,type,amount,status,description,provider_payment_id)
    values(v_user,'debit',v_applied,'completed','Wallet applied to split order payment','wallet-split:'||p_intent_id::text);
  end if;
  return jsonb_build_object('wallet_applied',v_applied,'remaining',v_remaining,'duplicate',false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.checkout_campaign_with_wallet(p_service_id bigint, p_service_code text, p_link text, p_quantity integer, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_service public.services%rowtype;
  v_name text;
  v_platform text;
  v_rate numeric(14,4);
  v_min integer;
  v_max integer;
  v_charge numeric(14,2);
  v_balance numeric(14,2);
  v_order_id uuid;
  v_existing public.orders%rowtype;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if auth.jwt()->'is_anonymous' is distinct from 'false'::jsonb then raise exception 'PERMANENT_ACCOUNT_REQUIRED'; end if;
  perform 1 from public.profiles where id=v_user_id and is_blocked is false for update;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;
  if p_request_id is null then raise exception 'Checkout request ID is required'; end if;
  if nullif(trim(p_link), '') is null then raise exception 'A valid campaign link is required'; end if;
  select * into v_service from public.services where id=p_service_id and status='active' and accepts_new_orders is true and health_status is distinct from 'paused' for share;
  if not found then raise exception 'Selected service is unavailable'; end if;
  -- No guessed aliases: legacy codes must match the authoritative row exactly.
  if p_service_code is null or v_service.code is distinct from p_service_code then raise exception 'LEGACY_SERVICE_CODE_MISMATCH'; end if;

  select * into v_existing
  from public.orders
  where user_id = v_user_id and client_request_id = p_request_id;

  if found then
    if v_existing.service_id is distinct from p_service_id or v_existing.link is distinct from trim(p_link) or v_existing.quantity is distinct from p_quantity or not exists(select 1 from public.transactions t where t.user_id=v_user_id and t.type='debit' and t.status='completed' and t.metadata->>'order_id'=v_existing.id::text and t.metadata->>'service_code'=p_service_code) then raise exception 'LEGACY_REQUEST_CONFLICT'; end if;
    select balance into v_balance from public.profiles where id = v_user_id;
    return jsonb_build_object(
      'id', v_existing.id,
      'charge', v_existing.charge,
      'balance', v_balance,
      'duplicate', true
    );
  end if;

  select x.name, x.platform, x.rate, x.min_qty, x.max_qty
  into v_name, v_platform, v_rate, v_min, v_max
  from (
    values
      ('ig-followers', 'Instagram Real Followers', 'instagram', 599.0000, 100, 1000000),
      ('ig-likes', 'Instagram Likes', 'instagram', 249.0000, 100, 1000000),
      ('ig-views', 'Instagram Views', 'instagram', 30.0000, 100, 1000000),
      ('yt-subscribers', 'YouTube Subscribers', 'youtube', 3999.0000, 100, 1000000),
      ('yt-likes', 'YouTube Likes', 'youtube', 499.0000, 100, 1000000),
      ('yt-views', 'YouTube Views', 'youtube', 249.0000, 100, 1000000),
      ('fb-followers', 'Facebook Followers', 'facebook', 499.0000, 100, 1000000),
      ('fb-likes', 'Facebook Likes', 'facebook', 149.0000, 100, 1000000),
      ('fb-views', 'Facebook Views', 'facebook', 99.0000, 100, 1000000),
      ('fb-shares', 'Facebook Shares', 'facebook', 499.0000, 100, 1000000),
      ('li-followers', 'LinkedIn Followers', 'linkedin', 2999.0000, 100, 1000000),
      ('li-likes', 'LinkedIn Likes', 'linkedin', 2499.0000, 100, 1000000),
      ('tg-members', 'Telegram Premium Members', 'telegram', 799.0000, 100, 1000000),
      ('tt-followers', 'TikTok Followers', 'tiktok', 499.0000, 100, 1000000),
      ('tt-likes', 'TikTok Likes', 'tiktok', 150.0000, 100, 1000000),
      ('tt-views', 'TikTok Views', 'tiktok', 15.0000, 100, 1000000),
      ('x-followers', 'Twitter/X Followers', 'twitter', 799.0000, 100, 1000000)
  ) as x(code, name, platform, rate, min_qty, max_qty)
  where x.code = p_service_code;

  if not found then raise exception 'Unknown campaign service'; end if;
  -- The modern intent route is the price authority. Refuse legacy pricing drift,
  -- rather than silently changing the customer's quote or guessing a mapping.
  if v_service.rate is distinct from v_rate or v_service.name is distinct from v_name or v_service.platform is distinct from v_platform or v_service.min is null or v_service.max is null or v_service.min<=0 or v_service.max<v_service.min then raise exception 'LEGACY_CATALOG_DRIFT'; end if;
  if p_quantity is null or p_quantity < greatest(v_min,v_service.min) or p_quantity > least(v_max,v_service.max) then
    raise exception 'Quantity must be between % and %', v_min, v_max;
  end if;

  v_charge := round((p_quantity::numeric / 1000) * v_rate, 2);
  if v_charge <= 0 then raise exception 'Campaign total must be greater than zero'; end if;

  update public.profiles
  set balance = balance - v_charge
  where id = v_user_id and balance >= v_charge
  returning balance into v_balance;

  if not found then raise exception 'Insufficient campaign budget'; end if;

  insert into public.orders (
    user_id, service_id, service_name, platform, link, quantity,
    unit_price, charge, status, client_request_id
  )
  values (
    v_user_id, p_service_id, v_name, v_platform, trim(p_link), p_quantity,
    v_rate, v_charge, 'pending', p_request_id
  )
  returning id into v_order_id;

  insert into public.transactions (
    user_id, amount, type, status, payment_method, description, metadata
  )
  values (
    v_user_id,
    v_charge,
    'debit',
    'completed',
    'wallet',
    'Campaign checkout: ' || v_name,
    jsonb_build_object(
      'order_id', v_order_id,
      'service_code', p_service_code,
      'quantity', p_quantity
    )
  );

  return jsonb_build_object(
    'id', v_order_id,
    'charge', v_charge,
    'balance', v_balance,
    'duplicate', false
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.place_campaign(p_service_id bigint, p_link text, p_package text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_service public.services%rowtype;
  v_balance numeric(14, 2);
  v_charge numeric(14, 2);
  v_order_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if auth.jwt()->'is_anonymous' is distinct from 'false'::jsonb then raise exception 'PERMANENT_ACCOUNT_REQUIRED'; end if;
  perform 1 from public.profiles where id=v_user_id and is_blocked is false for update;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;
  if nullif(trim(p_link), '') is null then raise exception 'A campaign destination is required'; end if;
  if p_package is null or p_package not in ('starter', 'growth', 'professional', 'premium') then raise exception 'Select an available campaign package'; end if;

  select * into v_service from public.services where id = p_service_id and status = 'active';
  if not found then raise exception 'Campaign objective is unavailable'; end if;

  v_charge := case p_package
    when 'starter' then 999
    when 'growth' then 2999
    when 'professional' then 7999
    when 'premium' then 14999
  end;

  select balance into v_balance from public.profiles where id = v_user_id for update;
  if v_balance is null then raise exception 'Profile not found'; end if;
  if v_balance < v_charge then raise exception 'Insufficient campaign budget'; end if;

  update public.profiles set balance = balance - v_charge where id = v_user_id;
  insert into public.orders (user_id, service_id, link, quantity, charge, package_name)
  values (v_user_id, p_service_id, trim(p_link), v_service.min, v_charge, p_package)
  returning id into v_order_id;
  insert into public.transactions (user_id, amount, type, status)
  values (v_user_id, v_charge, 'debit', 'completed');
  return v_order_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.place_order(p_service_id bigint, p_link text, p_quantity integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_service public.services%rowtype;
  v_balance numeric(14, 2);
  v_charge numeric(14, 2);
  v_order_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if auth.jwt()->'is_anonymous' is distinct from 'false'::jsonb then raise exception 'PERMANENT_ACCOUNT_REQUIRED'; end if;
  perform 1 from public.profiles where id=v_user_id and is_blocked is false for update;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;
  if nullif(trim(p_link), '') is null then raise exception 'A valid target link is required'; end if;

  select * into v_service from public.services where id = p_service_id and status = 'active';
  if not found then raise exception 'Service is unavailable'; end if;
  if p_quantity is null or p_quantity < v_service.min or p_quantity > v_service.max then
    raise exception 'Quantity must be between % and %', v_service.min, v_service.max;
  end if;

  v_charge := round((p_quantity::numeric / 1000) * v_service.rate, 2);
  if v_charge is null or v_charge <= 0 or v_charge = 'NaN'::numeric then raise exception 'ORDER_TOTAL_INVALID'; end if;
  select balance into v_balance from public.profiles where id = v_user_id for update;
  if v_balance is null then raise exception 'Profile not found'; end if;
  if v_balance < v_charge then raise exception 'Insufficient balance'; end if;

  update public.profiles set balance = balance - v_charge where id = v_user_id;
  insert into public.orders (user_id, service_id, link, quantity, charge)
  values (v_user_id, p_service_id, trim(p_link), p_quantity, v_charge)
  returning id into v_order_id;
  insert into public.transactions (user_id, amount, type, status)
  values (v_user_id, v_charge, 'debit', 'completed');
  return v_order_id;
end;
$function$;
COMMIT;
