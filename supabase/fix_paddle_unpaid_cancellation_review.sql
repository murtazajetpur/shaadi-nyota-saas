-- Preserve genuine late payments and allow verified unpaid cancellations to recover.
begin;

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
  -- Only a fresh Paddle lookup may clear this specific legacy false review.
  if provider_state = 'confirmed_unpaid_canceled' then
    if notification_event is null and received_total is null and received_invoice is null
      and receipt.state = 'review' and receipt.review_reason = 'closed_payment_completed'
      and receipt.transaction_id = provider_transaction
      and receipt.invoice_number is null and receipt.completed_at is null
      and (receipt.last_provider_at is null or provider_at >= receipt.last_provider_at)
      and not exists (
        select 1 from shaadi_paddle_live.events
        where transaction_id = provider_transaction
          and event_type in ('transaction.paid','transaction.completed')
      )
      and not exists (
        select 1 from shaadi_paddle_live.adjustments
        where transaction_id = provider_transaction
      )
    then
      update shaadi_paddle_live.payments
      set state='canceled', paid_amount=null, review_reason=null, last_provider_at=provider_at
      where request_id=target_request returning * into receipt;
    end if;
    return to_jsonb(receipt);
  end if;
  if receipt.state in ('completed','review') then
    -- Do not roll back a confirmed receipt when an older event arrives.
    return to_jsonb(receipt);
  end if;
  if receipt.state in ('canceled','failed') then
    if provider_state = 'completed'
      or (provider_state in ('processing','review') and received_total is not null) then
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

commit;
