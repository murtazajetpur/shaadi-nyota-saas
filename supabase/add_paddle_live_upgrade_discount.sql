-- Accept the same ₹2,000 promotion on a ₹4,000 Basic-to-Pro upgrade.
-- Existing receipts keep their reserved totals. The server limits the upgrade offer to the test wedding.
begin;

-- The original migration let PostgreSQL name this multi-column check.
do $$
declare
  legacy_check name;
begin
  select conname into legacy_check
  from pg_constraint
  where conrelid = 'shaadi_paddle_live.payments'::regclass and contype = 'c'
    and pg_get_constraintdef(oid) like '%discount_id%'
    and pg_get_constraintdef(oid) like '%purpose%purchase%original_plan%rsvp%catalog_amount%500000%'
    and pg_get_constraintdef(oid) not like '%upgrade%';
  if found then
    execute format('alter table shaadi_paddle_live.payments drop constraint %I', legacy_check);
  end if;
end;
$$;

alter table shaadi_paddle_live.payments
  drop constraint if exists payments_discount_eligibility_check,
  add constraint payments_discount_eligibility_check check (
    discount_id is null or (
      discount_id ~ '^dsc_[a-z0-9]{26}$' and not zero_cost_test and (
        (purpose = 'purchase' and original_plan = 'rsvp' and catalog_amount = 500000)
        or (purpose = 'upgrade' and original_plan = 'basic' and catalog_amount = 400000
          and discounted_total is not null and discounted_total = 200000)
      )
    )
  );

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
    if is_zero_cost_test
      or requested_discount_id !~ '^dsc_[a-z0-9]{26}$'
      or requested_total is null or requested_total <= 0 or requested_total >= expected_amount
      or not (
        (payment_purpose = 'purchase' and intended_plan = 'rsvp' and expected_amount = 500000)
        or (payment_purpose = 'upgrade' and intended_plan = 'basic' and expected_amount = 400000 and requested_total = 200000)
      )
      or redemption_limit is null or redemption_limit < 1 then
      raise exception 'Discount is not available for this checkout.' using errcode = '22023';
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

revoke all on function shaadi_paddle_live.reserve_checkout(uuid,uuid,text,text,text,integer,boolean,uuid,text,integer,integer) from public, anon, authenticated;
grant execute on function shaadi_paddle_live.reserve_checkout(uuid,uuid,text,text,text,integer,boolean,uuid,text,integer,integer) to shaadi_paddle_live;

commit;
