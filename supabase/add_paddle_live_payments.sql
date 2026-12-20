-- Live Paddle receipts and atomic fulfillment. Existing weddings are untouched
-- until a verified transaction is reconciled by the dedicated payment role.
begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'shaadi_paddle_live') then
    create role shaadi_paddle_live nologin noinherit;
  end if;
end;
$$;

create schema if not exists shaadi_paddle_live;
revoke all on schema shaadi_paddle_live from public, anon, authenticated;
grant usage on schema shaadi_paddle_live to shaadi_paddle_live;

create table if not exists shaadi_paddle_live.payments (
  request_id uuid primary key,
  wedding_id uuid not null,
  owner_id uuid not null,
  purpose text not null check (purpose in ('purchase','upgrade')),
  original_plan text not null check (original_plan in ('basic','rsvp')),
  price_id text not null check (price_id ~ '^pri_[a-z0-9]{26}$'),
  catalog_amount integer not null check (catalog_amount in (100000,500000,400000)),
  zero_cost_test boolean not null,
  transaction_id text unique check (transaction_id ~ '^txn_[a-z0-9]{26}$'),
  state text not null default 'reserved'
    check (state in ('reserved','open','processing','completed','canceled','failed','review')),
  paid_amount integer check (paid_amount >= 0),
  invoice_number text,
  review_reason text,
  last_provider_at timestamptz,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check (state <> 'completed' or (transaction_id is not null and paid_amount is not null and completed_at is not null))
);

-- A cancellation or a definitively rejected creation permits another attempt.
-- Ambiguous requests and completed or review-required payments block duplicates.
create unique index if not exists paddle_one_active_payment
  on shaadi_paddle_live.payments(wedding_id,purpose)
  where state in ('reserved','open','processing','completed');
create index if not exists paddle_payments_wedding_history
  on shaadi_paddle_live.payments(wedding_id,created_at desc);

create table if not exists shaadi_paddle_live.events (
  event_id text primary key check (event_id ~ '^evt_[a-z0-9]{26}$'),
  transaction_id text not null check (transaction_id ~ '^txn_[a-z0-9]{26}$'),
  event_type text not null,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now()
);

create table if not exists shaadi_paddle_live.adjustments (
  adjustment_id text primary key check (adjustment_id ~ '^adj_[a-z0-9]{26}$'),
  transaction_id text not null references shaadi_paddle_live.payments(transaction_id),
  action text not null,
  status text not null,
  adjustment_type text,
  total_minor integer,
  currency_code text,
  occurred_at timestamptz not null,
  recorded_at timestamptz not null default now()
);

revoke all on all tables in schema shaadi_paddle_live from public, anon, authenticated;
grant select on shaadi_paddle_live.payments,shaadi_paddle_live.adjustments to shaadi_paddle_live;

create or replace function shaadi_paddle_live.reserve_checkout(
  target_wedding uuid, target_owner uuid, intended_plan text, payment_purpose text,
  expected_price text, expected_amount integer, is_zero_cost_test boolean, new_request uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, shaadi_paddle_live, pg_temp
as $$
declare
  wedding public.weddings%rowtype;
  receipt shaadi_paddle_live.payments%rowtype;
begin
  select * into wedding from public.weddings where id = target_wedding for update;
  if not found or wedding.owner_id is distinct from target_owner then
    raise exception 'Wedding not available.' using errcode = '42501';
  end if;
  select * into receipt from shaadi_paddle_live.payments
  where wedding_id = target_wedding and purpose = payment_purpose
    and state in ('reserved','open','processing','completed','review')
  order by (state = 'review') desc, created_at desc
  limit 1
  for update;
  if found then return to_jsonb(receipt); end if;

  if payment_purpose = 'purchase' then
    if wedding.status <> 'draft' or wedding.payment_status <> 'unpaid'
      or wedding.package_type is distinct from intended_plan
      or intended_plan not in ('basic','rsvp')
      or expected_amount <> (case when intended_plan = 'basic' then 100000 else 500000 end)
    then raise exception 'Wedding is no longer eligible for checkout.' using errcode = '42501'; end if;
  elsif payment_purpose = 'upgrade' then
    if wedding.status <> 'published' or wedding.payment_status <> 'paid'
      or wedding.package_type <> 'basic' or intended_plan <> 'basic' or expected_amount <> 400000
    then raise exception 'Wedding is no longer eligible for an upgrade.' using errcode = '42501'; end if;
  else
    raise exception 'Invalid payment purpose.' using errcode = '22023';
  end if;

  insert into shaadi_paddle_live.payments(
    request_id,wedding_id,owner_id,purpose,original_plan,price_id,catalog_amount,zero_cost_test
  ) values (new_request,target_wedding,target_owner,payment_purpose,intended_plan,expected_price,expected_amount,is_zero_cost_test)
  returning * into receipt;
  return to_jsonb(receipt);
end;
$$;

-- Only use this after a definite rejection from Paddle. A timeout or an
-- ambiguous response must stay reserved until its transaction can be reconciled.
create or replace function shaadi_paddle_live.reject_creation(target_request uuid)
returns void
language sql
security definer
set search_path = pg_catalog, shaadi_paddle_live, pg_temp
as $$
  update shaadi_paddle_live.payments
  set state = 'failed'
  where request_id = target_request and state = 'reserved' and transaction_id is null;
$$;

-- Called only by the backend after validating a signed Paddle event or
-- retrieving the corresponding transaction directly through Paddle's API.
-- The payment and the wedding's entitlement commit together.
create or replace function shaadi_paddle_live.record_transaction(
  target_request uuid, provider_transaction text, provider_state text,
  received_total integer, received_invoice text, provider_at timestamptz,
  notification_event text, notification_type text, issue text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, shaadi_paddle_live, pg_temp
as $$
declare
  receipt shaadi_paddle_live.payments%rowtype;
  wedding public.weddings%rowtype;
  wedding_exists boolean;
  next_state text;
  expected_total integer;
  review text;
begin
  select * into receipt from shaadi_paddle_live.payments where request_id = target_request;
  if not found then raise exception 'Unknown payment request.' using errcode = 'P0002'; end if;
  -- Match reserve_checkout's lock order, including manual payment updates.
  select * into wedding from public.weddings where id = receipt.wedding_id for update;
  wedding_exists := found;
  select * into receipt from shaadi_paddle_live.payments where request_id = target_request for update;
  if receipt.transaction_id is not null and receipt.transaction_id <> provider_transaction then
    raise exception 'Transaction does not match the reserved payment.' using errcode = '22023';
  end if;
  if notification_event is not null then
    insert into shaadi_paddle_live.events(event_id,transaction_id,event_type,occurred_at)
    values(notification_event,provider_transaction,notification_type,provider_at) on conflict do nothing;
    if not found then return to_jsonb(receipt); end if;
  end if;
  if receipt.state = 'review' and provider_state = 'completed' then
    update shaadi_paddle_live.payments set paid_amount=coalesce(received_total,paid_amount),
      invoice_number=coalesce(received_invoice,invoice_number), completed_at=coalesce(completed_at,now())
    where request_id=target_request returning * into receipt;
    return to_jsonb(receipt);
  end if;
  if receipt.state in ('completed','review') then
    -- Do not roll back a confirmed receipt when an older event arrives.
    return to_jsonb(receipt);
  end if;
  if receipt.state in ('canceled','failed') then
    if provider_state = 'completed' or provider_state = 'review' then
      update shaadi_paddle_live.payments set transaction_id=provider_transaction, state='review',
        paid_amount=received_total, invoice_number=received_invoice, review_reason='closed_payment_completed'
      where request_id=target_request returning * into receipt;
    end if;
    return to_jsonb(receipt);
  end if;
  if provider_state not in ('open','processing','canceled','completed','review') then
    raise exception 'Unsupported Paddle transaction state.' using errcode = '22023';
  end if;
  if provider_state not in ('completed','review') and receipt.last_provider_at is not null
    and provider_at < receipt.last_provider_at then
    return to_jsonb(receipt);
  end if;

  next_state := provider_state;
  review := issue;
  expected_total := case when receipt.zero_cost_test then 0 else receipt.catalog_amount end;
  if provider_state = 'completed' then
    if review is not null then
      next_state := 'review';
    elsif received_total is distinct from expected_total then
      review := 'amount_mismatch';
    elsif not wedding_exists or wedding.owner_id is distinct from receipt.owner_id then
      review := 'wedding_changed';
    elsif receipt.purpose = 'purchase' then
      if wedding.status <> 'draft' or wedding.payment_status <> 'unpaid'
        or wedding.package_type is distinct from receipt.original_plan
      then
        review := 'wedding_changed';
      else
        update public.weddings
        set payment_status = 'paid', status = 'published', published_at = coalesce(published_at,now())
        where id = wedding.id;
      end if;
    elsif receipt.purpose = 'upgrade' then
      if wedding.status <> 'published' or wedding.payment_status <> 'paid' or wedding.package_type <> 'basic' then
        review := 'wedding_changed';
      else
        update public.weddings set package_type = 'rsvp' where id = wedding.id;
      end if;
    end if;
    if review is not null then next_state := 'review'; end if;
  elsif provider_state = 'review' and review is null then
    review := 'transaction_mismatch';
  end if;

  update shaadi_paddle_live.payments set
    transaction_id = provider_transaction,
    state = next_state,
    paid_amount = case when provider_state in ('completed','review') then received_total else paid_amount end,
    invoice_number = coalesce(received_invoice,invoice_number),
    completed_at = case when provider_state = 'completed' then now() else completed_at end,
    review_reason = review,
    last_provider_at = greatest(coalesce(last_provider_at,provider_at),provider_at)
  where request_id = target_request returning * into receipt;
  return to_jsonb(receipt);
end;
$$;

-- Refunds and chargebacks are tracked for admin review. They do not erase
-- historical receipts or change a wedding that was independently paid manually.
create or replace function shaadi_paddle_live.record_adjustment(
  provider_adjustment text, provider_transaction text, adjustment_action text,
  adjustment_status text, kind text, amount integer, currency text,
  event_id_value text, event_type_value text, provider_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, shaadi_paddle_live, pg_temp
as $$
begin
  if not exists (select 1 from shaadi_paddle_live.payments where transaction_id = provider_transaction) then
    return false;
  end if;
  insert into shaadi_paddle_live.events(event_id,transaction_id,event_type,occurred_at)
  values(event_id_value,provider_transaction,event_type_value,provider_at) on conflict do nothing;
  if not found then return true; end if;
  insert into shaadi_paddle_live.adjustments(adjustment_id,transaction_id,action,status,adjustment_type,total_minor,currency_code,occurred_at)
  values(provider_adjustment,provider_transaction,adjustment_action,adjustment_status,kind,amount,currency,provider_at)
  on conflict (adjustment_id) do update set
    action=excluded.action, status=excluded.status, adjustment_type=excluded.adjustment_type,
    total_minor=excluded.total_minor, currency_code=excluded.currency_code, occurred_at=excluded.occurred_at
  where shaadi_paddle_live.adjustments.transaction_id=excluded.transaction_id
    and shaadi_paddle_live.adjustments.occurred_at <= excluded.occurred_at;
  return true;
end;
$$;

revoke all on all functions in schema shaadi_paddle_live from public, anon, authenticated;
grant execute on function shaadi_paddle_live.reserve_checkout(uuid,uuid,text,text,text,integer,boolean,uuid) to shaadi_paddle_live;
grant execute on function shaadi_paddle_live.reject_creation(uuid) to shaadi_paddle_live;
grant execute on function shaadi_paddle_live.record_transaction(uuid,text,text,integer,text,timestamptz,text,text,text) to shaadi_paddle_live;
grant execute on function shaadi_paddle_live.record_adjustment(text,text,text,text,text,integer,text,text,text,timestamptz) to shaadi_paddle_live;

-- Preserve the existing manual workflow, while preventing a stale dashboard
-- from requesting manual verification during an outstanding online purchase.
create or replace function public.request_payment_verification(wedding_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_wedding public.weddings%rowtype;
begin
  select * into target_wedding from public.weddings
  where id = $1 and owner_id = auth.uid() for update;
  if not found then
    raise exception 'Wedding not found or access denied.' using errcode = '42501';
  end if;
  if target_wedding.payment_status = 'paid' then
    return jsonb_build_object('success', false, 'payment_status', 'paid', 'message', 'Payment is already verified.');
  end if;
  if target_wedding.payment_status in ('manual_pending', 'ref_pending') then
    return jsonb_build_object('success', true, 'payment_status', target_wedding.payment_status);
  end if;
  if exists (
    select 1 from shaadi_paddle_live.payments p
    where p.wedding_id = target_wedding.id and p.purpose='purchase'
      and p.state in ('reserved','open','processing','review')
  ) then
    raise exception 'An online payment is awaiting confirmation. Check its status before requesting manual verification.' using errcode = '42501';
  end if;
  perform set_config('app.allow_payment_verification_request', 'on', true);
  update public.weddings set payment_status='manual_pending' where id=target_wedding.id;
  return jsonb_build_object('success', true, 'payment_status', 'manual_pending');
end;
$$;
revoke all on function public.request_payment_verification(uuid) from public;
grant execute on function public.request_payment_verification(uuid) to authenticated;

commit;
