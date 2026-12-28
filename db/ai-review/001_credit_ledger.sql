-- REVIEW CANDIDATE ONLY. Apply to a disposable database, not production.
-- Independent from existing wallet, checkout and payment provider tables.
create schema socialrush_ai;
revoke all on schema socialrush_ai from public, anon, authenticated, service_role;
grant usage on schema socialrush_ai to authenticated, service_role;

create table socialrush_ai.credit_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance integer not null default 0 check (balance between 0 and 100000),
  updated_at timestamptz not null default now()
);
create table socialrush_ai.credit_ledger (
  user_id uuid not null references socialrush_ai.credit_accounts(user_id) on delete cascade,
  event_key text not null check (event_key ~ '^[A-Za-z0-9_-]{1,80}$'),
  event_kind text not null check (event_kind in ('grant','consume')),
  units integer not null check (units between 1 and 10000),
  balance_after integer not null check (balance_after between 0 and 100000),
  created_at timestamptz not null default now(),
  primary key(user_id,event_key)
);
alter table socialrush_ai.credit_accounts enable row level security;
alter table socialrush_ai.credit_ledger enable row level security;
revoke all on all tables in schema socialrush_ai from public, anon, authenticated, service_role;
grant select on socialrush_ai.credit_accounts, socialrush_ai.credit_ledger to authenticated;
grant select, insert, update on socialrush_ai.credit_accounts to service_role;
grant select, insert on socialrush_ai.credit_ledger to service_role;

create policy ai_account_owner_read on socialrush_ai.credit_accounts
  for select to authenticated using ((select auth.uid()) = user_id);
create policy ai_ledger_owner_read on socialrush_ai.credit_ledger
  for select to authenticated using ((select auth.uid()) = user_id);
-- Service role is a trusted server-only boundary. Explicit policies also support
-- fixture roles without BYPASSRLS. Ordinary customers cannot write.
create policy ai_account_service_select on socialrush_ai.credit_accounts
  for select to service_role using (true);
create policy ai_account_service_insert on socialrush_ai.credit_accounts
  for insert to service_role with check (true);
create policy ai_account_service_update on socialrush_ai.credit_accounts
  for update to service_role using (true) with check (true);
create policy ai_ledger_service_select on socialrush_ai.credit_ledger
  for select to service_role using (true);
create policy ai_ledger_service_insert on socialrush_ai.credit_ledger
  for insert to service_role with check (true);

-- A trusted server must derive p_user_id from verified auth or a trusted billing
-- event, never from an arbitrary client body. No public RPC or provider exists.
-- Replay returns the original event's balance, not the current account balance.
create function socialrush_ai.apply_credit_event(
  p_user_id uuid, p_event_key text, p_event_kind text, p_units integer
) returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  v_balance integer;
  v_prior socialrush_ai.credit_ledger%rowtype;
begin
  if p_user_id is null or p_event_key is null or p_event_key !~ '^[A-Za-z0-9_-]{1,80}$'
     or p_event_kind is null or p_event_kind not in ('grant','consume')
     or p_units is null or p_units not between 1 and 10000 then
    raise exception 'INVALID_CREDIT_EVENT' using errcode = '22023';
  end if;
  -- Lifecycle functions exclusively own these event-key namespaces.
  if left(p_event_key,8)='reserve_' or left(p_event_key,7)='refund_' then
    raise exception 'RESERVED_CREDIT_EVENT_KEY' using errcode='22023';
  end if;
  insert into socialrush_ai.credit_accounts(user_id) values(p_user_id)
    on conflict(user_id) do nothing;
  select balance into strict v_balance from socialrush_ai.credit_accounts
    where user_id = p_user_id for update;
  select * into v_prior from socialrush_ai.credit_ledger
    where user_id = p_user_id and event_key = p_event_key;
  if found then
    if v_prior.event_kind <> p_event_kind or v_prior.units <> p_units then
      raise exception 'CREDIT_EVENT_CONFLICT' using errcode = '22023';
    end if;
    return v_prior.balance_after;
  end if;
  if p_event_kind = 'grant' then
    v_balance := v_balance + p_units;
  else
    v_balance := v_balance - p_units;
  end if;
  if v_balance < 0 then
    raise exception 'INSUFFICIENT_AI_CREDITS' using errcode = '22023';
  elsif v_balance > 100000 then
    raise exception 'AI_CREDIT_LIMIT' using errcode = '22023';
  end if;
  update socialrush_ai.credit_accounts set balance=v_balance, updated_at=now()
    where user_id=p_user_id;
  insert into socialrush_ai.credit_ledger(user_id,event_key,event_kind,units,balance_after)
    values(p_user_id,p_event_key,p_event_kind,p_units,v_balance);
  return v_balance;
end;
$$;
revoke all on function socialrush_ai.apply_credit_event(uuid,text,text,integer)
  from public, anon, authenticated, service_role;
grant execute on function socialrush_ai.apply_credit_event(uuid,text,text,integer) to service_role;
