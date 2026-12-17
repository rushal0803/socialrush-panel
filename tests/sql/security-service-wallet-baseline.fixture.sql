CREATE OR REPLACE FUNCTION public.credit_wallet_payment_system(p_provider_order_id text, p_provider_payment_id text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_transaction public.transactions%rowtype;
begin
  select * into v_transaction from public.transactions where provider_order_id = p_provider_order_id for update;
  if not found or v_transaction.status = 'completed' then return; end if;
  if v_transaction.status <> 'pending' then return; end if;
  update public.transactions set status = 'completed', provider_payment_id = p_provider_payment_id where id = v_transaction.id;
  update public.profiles set balance = balance + v_transaction.amount where id = v_transaction.user_id;
end; $function$;
