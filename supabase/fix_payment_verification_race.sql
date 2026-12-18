-- Serialize manual payment verification against administrator updates.
-- Run once in the existing Supabase project; existing paid weddings stay paid.
create or replace function public.request_payment_verification(wedding_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_wedding public.weddings%rowtype;
begin
  select * into target_wedding
  from public.weddings
  where id = $1 and owner_id = auth.uid()
  for update;

  if not found then
    raise exception 'Wedding not found or access denied.' using errcode = '42501';
  end if;

  if target_wedding.payment_status = 'paid' then
    return jsonb_build_object('success', false, 'payment_status', 'paid', 'message', 'Payment is already verified.');
  end if;

  if target_wedding.payment_status in ('manual_pending', 'ref_pending') then
    return jsonb_build_object('success', true, 'payment_status', target_wedding.payment_status);
  end if;

  perform set_config('app.allow_payment_verification_request', 'on', true);
  update public.weddings
  set payment_status = 'manual_pending'
  where id = target_wedding.id;

  return jsonb_build_object('success', true, 'payment_status', 'manual_pending');
end;
$$;

revoke all on function public.request_payment_verification(uuid) from public;
grant execute on function public.request_payment_verification(uuid) to authenticated;
