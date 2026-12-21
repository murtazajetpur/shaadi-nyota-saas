-- Preserve the authorised total on each receipt and permit safe unpaid plan changes.
begin;
alter table shaadi_paddle_live.payments add column if not exists discounted_total integer
  check (discounted_total is null or (discount_id is not null and discounted_total > 0 and discounted_total < catalog_amount));

create or replace function shaadi_paddle_live.reserve_checkout(
  target_wedding uuid, target_owner uuid, intended_plan text, payment_purpose text,
  expected_price text, expected_amount integer, is_zero_cost_test boolean, new_request uuid, requested_discount_id text, requested_total integer, redemption_limit integer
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

  if requested_discount_id is not null then
    if is_zero_cost_test or payment_purpose <> 'purchase' or intended_plan <> 'rsvp'
      or requested_discount_id !~ '^dsc_[a-z0-9]{26}$'
      or requested_total is null or requested_total <= 0 or requested_total >= expected_amount
      or redemption_limit is null or redemption_limit < 1 then
      raise exception 'Discount is not available for this purchase.' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(requested_discount_id, 0));
    if (select count(*) from shaadi_paddle_live.payments where discount_id = requested_discount_id
      and state not in ('failed','canceled')) >= redemption_limit then
      raise exception 'Discount redemption limit reached.' using errcode = 'P0003';
    end if;
  elsif requested_total is not null or redemption_limit is not null then
    raise exception 'Unexpected discount configuration.' using errcode = '22023';
  end if;

  insert into shaadi_paddle_live.payments(
    request_id,wedding_id,owner_id,purpose,original_plan,price_id,catalog_amount,zero_cost_test,discount_id,discounted_total
  ) values (new_request,target_wedding,target_owner,payment_purpose,intended_plan,expected_price,expected_amount,is_zero_cost_test,requested_discount_id,requested_total)
  returning * into receipt;
  return to_jsonb(receipt);
end;
$$;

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
  expected_total := case when receipt.zero_cost_test then 0 when receipt.discount_id is not null then coalesce(receipt.discounted_total,300000) else receipt.catalog_amount end;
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

create or replace function shaadi_paddle_live.change_unpaid_plan(
  target_wedding uuid, target_owner uuid, intended_plan text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, shaadi_paddle_live, pg_temp
as $$
declare
  wedding public.weddings%rowtype;
begin
  select * into wedding from public.weddings where id = target_wedding for update;
  if not found or wedding.owner_id is distinct from target_owner
    or wedding.status <> 'draft' or wedding.payment_status <> 'unpaid'
    or wedding.published_at is not null
    or wedding.package_type not in ('basic','rsvp')
    or intended_plan is null or intended_plan not in ('basic','rsvp')
  then return false; end if;
  if exists (
    select 1 from shaadi_paddle_live.payments
    where wedding_id = target_wedding
      and state in ('reserved','open','processing','completed','review')
  ) then return false; end if;
  update public.weddings set package_type = intended_plan where id = target_wedding;
  return true;
end;
$$;

revoke all on function shaadi_paddle_live.change_unpaid_plan(uuid,uuid,text) from public, anon, authenticated;
grant execute on function shaadi_paddle_live.change_unpaid_plan(uuid,uuid,text) to shaadi_paddle_live;
revoke all on function shaadi_paddle_live.reserve_checkout(uuid,uuid,text,text,text,integer,boolean,uuid,text,integer,integer) from public, anon, authenticated;
grant execute on function shaadi_paddle_live.reserve_checkout(uuid,uuid,text,text,text,integer,boolean,uuid,text,integer,integer) to shaadi_paddle_live;
commit;
