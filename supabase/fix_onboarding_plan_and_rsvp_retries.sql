-- Protect onboarding, paid plan entitlements, and group RSVP retries.
-- No existing customer rows are rewritten or removed.
begin;

-- Existing duplicates require an explicit account-level resolution rather than
-- silently deleting or reassigning a customer's wedding.
create unique index if not exists weddings_one_per_owner
  on public.weddings(owner_id) where owner_id is not null;

create or replace function public.guard_wedding_onboarding()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null and not public.is_admin() then
      if new.owner_id is distinct from auth.uid()
        or new.created_by is distinct from auth.uid()
        or new.status <> 'draft'
        or new.payment_status <> 'unpaid'
        or new.published_at is not null
        or new.package_type not in ('basic', 'rsvp')
        or new.guest_record_limit <> 2000
        or new.invitee_limit <> 10000
      then
        raise exception 'New weddings must start as an unpaid draft on Basic or Pro.' using errcode = '42501';
      end if;
    end if;
  else
    if (old.status = 'published' or old.published_at is not null)
      and new.slug is distinct from old.slug
    then
      raise exception 'The address of a previously published wedding is protected.' using errcode = '42501';
    end if;
    if old.published_at is not null then
      new.published_at := old.published_at;
    elsif new.status is distinct from old.status
      and (new.status = 'published' or old.status = 'published')
    then
      new.published_at := coalesce(new.published_at, now());
    end if;
  end if;

  if tg_op = 'INSERT' or new.slug is distinct from old.slug then
    if new.slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
      or new.slug in ('admin','api','assets','checkout','create-wedding','dashboard','forgot-password','login',
                      'marketing-envelope-preview','privacy-policy','refund-policy','reset-password','signup','templates','terms')
    then
      raise exception 'Choose a valid, unreserved website address.' using errcode = '22023';
    end if;
  end if;
  if new.status = 'published' and new.payment_status <> 'paid'
    and (tg_op = 'INSERT' or new.status is distinct from old.status or new.payment_status is distinct from old.payment_status) then
    raise exception 'Payment must be verified before publishing.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists weddings_guard_onboarding on public.weddings;
create trigger weddings_guard_onboarding before insert or update on public.weddings
for each row execute function public.guard_wedding_onboarding();
revoke all on function public.guard_wedding_onboarding() from public;

-- One transaction creates both records. The unique owner index also protects
-- direct and concurrently retried requests from older deployed clients.
create or replace function public.create_wedding_shell(wedding_input jsonb, settings_input jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  caller uuid := auth.uid();
  saved public.weddings%rowtype;
  settings public.wedding_settings%rowtype;
begin
  if caller is null then
    raise exception 'Sign in before creating a wedding.' using errcode = '42501';
  end if;
  if jsonb_typeof(wedding_input) is distinct from 'object'
    or jsonb_typeof(settings_input) is distinct from 'object'
  then
    raise exception 'Wedding setup data is invalid.' using errcode = '22023';
  end if;
  if coalesce(wedding_input ->> 'package_type', '') not in ('basic','rsvp')
    or nullif(btrim(wedding_input ->> 'bride_name'), '') is null
    or nullif(btrim(wedding_input ->> 'groom_name'), '') is null
    or nullif(btrim(wedding_input ->> 'slug'), '') is null
  then
    raise exception 'Provide the wedding names, website address and plan.' using errcode = '22023';
  end if;
  select * into saved from public.weddings where owner_id = caller;
  if found then return to_jsonb(saved); end if;

  insert into public.weddings(owner_id, created_by, bride_name, groom_name, display_name, slug, package_type, theme_key, page_title)
  values(caller, caller, wedding_input->>'bride_name', wedding_input->>'groom_name', wedding_input->>'display_name',
         wedding_input->>'slug', wedding_input->>'package_type', wedding_input->>'theme_key', wedding_input->>'page_title')
  on conflict (owner_id) where owner_id is not null do nothing
  returning * into saved;
  if not found then
    select * into strict saved from public.weddings where owner_id = caller;
    return to_jsonb(saved);
  end if;

  settings := jsonb_populate_record(null::public.wedding_settings, settings_input);
  insert into public.wedding_settings(
    wedding_id, hero_reveal_style, hero_reveal_cta_text, hero_scroll_hint_text, hero_video_src,
    hero_poster_src, hero_skip_reveal_image, hero_reveal_image_src, hero_reveal_image_type,
    hero_reveal_image_alt, hero_reveal_image_show_at_seconds, hero_fade_at_seconds,
    music_audio_src, music_title, couple_enabled, couple_intro_line, couple_blessing_line,
    couple_background_image_src, story_title, story_text, story_image_src, story_image_alt,
    rsvp_enabled, rsvp_title, rsvp_subtitle, rsvp_labels, rsvp_meal_preference_enabled, rsvp_meal_options,
    rsvp_success_message, closing_include_photos, closing_layout, closing_line,
    closing_couple_display_name, closing_message, closing_carousel_images, closing_frame_image_src
  ) values (
    saved.id, settings.hero_reveal_style, settings.hero_reveal_cta_text, settings.hero_scroll_hint_text, settings.hero_video_src,
    settings.hero_poster_src, coalesce(settings.hero_skip_reveal_image,false), settings.hero_reveal_image_src, settings.hero_reveal_image_type,
    settings.hero_reveal_image_alt, settings.hero_reveal_image_show_at_seconds, settings.hero_fade_at_seconds,
    settings.music_audio_src, settings.music_title, coalesce(settings.couple_enabled,true), settings.couple_intro_line, settings.couple_blessing_line,
    settings.couple_background_image_src, settings.story_title, settings.story_text, settings.story_image_src, settings.story_image_alt,
    coalesce(settings.rsvp_enabled,true), settings.rsvp_title, settings.rsvp_subtitle, settings.rsvp_labels,
    coalesce(settings.rsvp_meal_preference_enabled,true), settings.rsvp_meal_options,
    settings.rsvp_success_message, coalesce(settings.closing_include_photos,false), coalesce(settings.closing_layout,'gallery'),
    settings.closing_line, settings.closing_couple_display_name, settings.closing_message,
    settings.closing_carousel_images, settings.closing_frame_image_src
  );
  return to_jsonb(saved);
end;
$$;
revoke all on function public.create_wedding_shell(jsonb,jsonb) from public, anon;
grant execute on function public.create_wedding_shell(jsonb,jsonb) to authenticated;

-- Restrictive policies apply in addition to ownership checks. Existing wedding
-- data remains intact if an administrator changes a plan.
do $$
declare
  target_table text;
begin
  foreach target_table in array array['guests','guest_event_invites','guest_message_history','rsvp_responses','open_invitations','open_invitation_events']
  loop
    execute format('drop policy if exists "Pro wedding data access" on public.%I', target_table);
    execute format(
      'create policy "Pro wedding data access" on public.%I as restrictive for all to authenticated
       using (public.is_admin() or exists (select 1 from public.weddings w where w.id = %I.wedding_id and w.package_type in (''rsvp'',''whatsapp'')))
       with check (public.is_admin() or exists (select 1 from public.weddings w where w.id = %I.wedding_id and w.package_type in (''rsvp'',''whatsapp'')))',
      target_table, target_table, target_table
    );
  end loop;
end;
$$;

-- Some legacy authenticated RPCs write as SECURITY DEFINER and bypass RLS.
-- Enforce the entitlement at the table boundary for those paths as well.
create or replace function public.guard_pro_wedding_data()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_plan text;
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  select package_type into target_plan from public.weddings where id = new.wedding_id for share;
  if target_plan is distinct from 'rsvp' and target_plan is distinct from 'whatsapp' then
    raise exception 'Guest invitations and RSVP management require the Pro plan.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_pro_wedding_data() from public;
do $$
declare
  target_table text;
begin
  foreach target_table in array array['guests','guest_event_invites','guest_message_history','rsvp_responses','open_invitations','open_invitation_events']
  loop
    execute format('drop trigger if exists guard_pro_wedding_data on public.%I', target_table);
    execute format('create trigger guard_pro_wedding_data before insert or update on public.%I for each row execute function public.guard_pro_wedding_data()', target_table);
  end loop;
end;
$$;

-- Idempotency keys belong to the guest's browser, not to shared phone/name
-- values. Receipts are private and are never returned by invitation readers.
create table if not exists public.open_invitation_submission_receipts (
  open_invitation_id uuid not null references public.open_invitations(id) on delete cascade,
  submission_key uuid not null,
  guest_id uuid not null references public.guests(id) on delete cascade,
  primary key(open_invitation_id, submission_key)
);
alter table public.open_invitation_submission_receipts enable row level security;
revoke all on table public.open_invitation_submission_receipts from public, anon, authenticated;



create or replace function public.get_public_invite_by_code(wedding_slug text, invite_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_wedding public.weddings%rowtype;
  target_guest public.guests%rowtype;
begin
  select * into target_wedding
  from public.weddings
  where slug = $1 and status = 'published' and payment_status = 'paid'
    and package_type in ('rsvp', 'whatsapp');
  if not found then return null; end if;

  select * into target_guest
  from public.guests
  where wedding_id = target_wedding.id and guests.invite_code = $2;
  if not found then return null; end if;

  return jsonb_build_object(
    'wedding', to_jsonb(target_wedding) - 'owner_id' - 'created_by',
    'settings', (select to_jsonb(settings) from public.wedding_settings as settings where settings.wedding_id = target_wedding.id),
    'guest', to_jsonb(target_guest),
    'events', coalesce((
      select jsonb_agg((to_jsonb(event_row) || jsonb_build_object(
        'guest_invited_count', coalesce(invite.invited_count, target_guest.invited_count, 1),
        'guest_invitee_count_display_mode', invite.invitee_count_display_mode
      )) order by event_row.sort_order)
      from public.events as event_row
      join public.guest_event_invites as invite
        on invite.wedding_id = target_wedding.id
       and invite.guest_id = target_guest.id
       and invite.event_id = event_row.id
      where event_row.wedding_id = target_wedding.id
    ), '[]'::jsonb),
    'rsvp_responses', coalesce((
      select jsonb_agg(to_jsonb(response_row) order by response_row.updated_at)
      from public.rsvp_responses as response_row
      where response_row.wedding_id = target_wedding.id and response_row.guest_id = target_guest.id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.list_open_invitations(target_wedding_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_wedding public.weddings%rowtype;
  result jsonb;
begin
  select * into target_wedding
  from public.weddings
  where id = target_wedding_id;

  if not found
    or auth.uid() is null
    or (target_wedding.owner_id is distinct from auth.uid() and not public.is_admin())
    or (target_wedding.package_type not in ('rsvp','whatsapp') and not public.is_admin())
  then
    raise exception 'Wedding not found or access denied.' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', invitation.id,
      'wedding_id', invitation.wedding_id,
      'label', invitation.label,
      'category', invitation.category,
      'invite_code', invitation.invite_code,
      'is_active', invitation.is_active,
      'max_party_size', invitation.max_party_size,
      'show_invitee_count', invitation.show_invitee_count,
      'meal_preference_enabled', invitation.meal_preference_enabled,
      'expires_at', invitation.expires_at,
      'created_at', invitation.created_at,
      'updated_at', invitation.updated_at,
      'event_ids', (
        select coalesce(jsonb_agg(event_row.id order by event_row.sort_order, event_row.created_at), '[]'::jsonb)
        from public.open_invitation_events as assignment
        join public.events as event_row on event_row.id = assignment.event_id
        where assignment.open_invitation_id = invitation.id
      ),
      'response_count', (
        select count(*)::integer
        from public.guests as guest_row
        where guest_row.open_invitation_id = invitation.id
      ),
      'registered_people', (
        select coalesce(sum(guest_row.invited_count), 0)::integer
        from public.guests as guest_row
        where guest_row.open_invitation_id = invitation.id
      )
    ) order by invitation.created_at desc
  ), '[]'::jsonb)
  into result
  from public.open_invitations as invitation
  where invitation.wedding_id = target_wedding_id;

  return result;
end;
$$;

create or replace function public.regenerate_open_invitation_code(
  target_wedding_id uuid,
  target_open_invitation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_wedding public.weddings%rowtype;
  next_code text := encode(extensions.gen_random_bytes(9), 'hex');
begin
  select * into target_wedding
  from public.weddings
  where id = target_wedding_id;

  if not found
    or auth.uid() is null
    or (target_wedding.owner_id is distinct from auth.uid() and not public.is_admin())
    or (target_wedding.package_type not in ('rsvp','whatsapp') and not public.is_admin())
  then
    raise exception 'Wedding not found or access denied.' using errcode = '42501';
  end if;

  update public.open_invitations
  set invite_code = next_code
  where id = target_open_invitation_id
    and wedding_id = target_wedding_id;

  if not found then
    raise exception 'Open invitation not found.' using errcode = 'P0002';
  end if;

  return jsonb_build_object('success', true, 'invite_code', next_code);
end;
$$;

create or replace function public.delete_open_invitation(
  target_wedding_id uuid,
  target_open_invitation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_wedding public.weddings%rowtype;
  deleted_count integer;
begin
  select * into target_wedding
  from public.weddings
  where id = target_wedding_id;

  if not found
    or auth.uid() is null
    or (target_wedding.owner_id is distinct from auth.uid() and not public.is_admin())
    or (target_wedding.package_type not in ('rsvp','whatsapp') and not public.is_admin())
  then
    raise exception 'Wedding not found or access denied.' using errcode = '42501';
  end if;

  delete from public.open_invitations
  where id = target_open_invitation_id
    and wedding_id = target_wedding_id;
  get diagnostics deleted_count = row_count;

  if deleted_count = 0 then
    raise exception 'Open invitation not found.' using errcode = 'P0002';
  end if;

  -- Submitted guests remain normal guest records. Their source reference is
  -- cleared by ON DELETE SET NULL and RSVP history remains intact.
  return jsonb_build_object('success', true, 'deleted', deleted_count);
end;
$$;

create or replace function public.submit_open_invitation_rsvp(
  wedding_slug text,
  open_invite_code text,
  respondent_name text,
  respondent_phone text,
  party_size integer,
  responses jsonb,
  meal_preference text,
  submission_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_wedding public.weddings%rowtype;
  target_invitation public.open_invitations%rowtype;
  existing_guest public.guests%rowtype;
  canonical_phone text;
  clean_name text := btrim(coalesce(respondent_name, ''));
  clean_phone text := btrim(coalesce(respondent_phone, ''));
  clean_meal text := nullif(btrim(coalesce(meal_preference, '')), '');
  allowed_event_count integer;
  response_item jsonb;
  response_event_id uuid;
  response_status text;
  response_attending_count integer;
  saved_guest_id uuid;
  created_invite_code text;
  requires_phone boolean := false;
  existing_guest_found boolean := false;
  receipt_matches boolean := false;
  submission_action text := 'created';
begin
  select invitation.* into target_invitation
  from public.open_invitations as invitation
  join public.weddings as wedding on wedding.id = invitation.wedding_id
  where wedding.slug = btrim(coalesce(wedding_slug, ''))
    and wedding.status = 'published'
    and wedding.payment_status = 'paid'
    and wedding.package_type in ('rsvp', 'whatsapp')
    and invitation.invite_code = btrim(coalesce(open_invite_code, ''))
    and invitation.is_active
    and (invitation.expires_at is null or invitation.expires_at > now())
  for update of invitation;

  if not found then
    raise exception 'This Open Invitation is invalid, paused, or expired.' using errcode = 'P0002';
  end if;

  select * into target_wedding
  from public.weddings
  where id = target_invitation.wedding_id
  for update;

  if clean_name = '' or char_length(clean_name) > 120 then
    raise exception 'Enter your name using no more than 120 characters.' using errcode = '22023';
  end if;

  if party_size is null or party_size < 1 or party_size > target_invitation.max_party_size then
    raise exception 'Group size must be between 1 and %.', target_invitation.max_party_size using errcode = '22023';
  end if;
  if not target_invitation.show_invitee_count and party_size <> 1 then
    raise exception 'Invitee count is hidden for this Open Invitation; group size must be 1.' using errcode = '22023';
  end if;

  if jsonb_typeof(coalesce(responses, '[]'::jsonb)) <> 'array' then
    raise exception 'RSVP responses must be an array.' using errcode = '22023';
  end if;

  select count(*)::integer into allowed_event_count
  from public.open_invitation_events
  where open_invitation_id = target_invitation.id;

  if allowed_event_count = 0
    or jsonb_array_length(responses) <> allowed_event_count
    or (
      select count(distinct item.value ->> 'event_id')
      from jsonb_array_elements(responses) as item
    ) <> allowed_event_count
  then
    raise exception 'Please answer every event in this invitation.' using errcode = '22023';
  end if;

  for response_item in select value from jsonb_array_elements(responses)
  loop
    begin
      response_event_id := (response_item ->> 'event_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'An RSVP event is invalid.' using errcode = '22023';
    end;
    response_status := btrim(coalesce(response_item ->> 'status', ''));
    response_attending_count := coalesce(nullif(response_item ->> 'attending_count', '')::integer, 0);

    if not exists (
      select 1 from public.open_invitation_events
      where open_invitation_id = target_invitation.id
        and event_id = response_event_id
    ) then
      raise exception 'An RSVP event is not included in this Open Invitation.' using errcode = '22023';
    end if;
    if response_status not in ('yes', 'no', 'maybe') then
      raise exception 'Choose Yes, No, or Maybe for every event.' using errcode = '22023';
    end if;
    if response_status in ('yes', 'maybe') then
      requires_phone := true;
    end if;
    if response_status = 'yes' and (response_attending_count < 1 or response_attending_count > party_size) then
      raise exception 'Attending count must be between 1 and your group size.' using errcode = '22023';
    end if;
    if response_status <> 'yes' and response_attending_count <> 0 then
      raise exception 'Attending count must be zero unless the response is Yes.' using errcode = '22023';
    end if;
  end loop;

  if requires_phone or clean_phone <> '' then
    begin
      canonical_phone := public.normalize_guest_phone_e164(clean_phone);
    exception when others then
      raise exception 'Enter a valid mobile number with its country code.' using errcode = '22023';
    end;
    if canonical_phone is null then
      raise exception 'Enter a valid mobile number with its country code.' using errcode = '22023';
    end if;
  else
    canonical_phone := null;
    clean_phone := '';
  end if;

  if not target_invitation.meal_preference_enabled or not requires_phone then
    clean_meal := null;
  elsif clean_meal is not null and clean_meal not in ('veg', 'nonVeg', 'jain') then
    raise exception 'Meal preference is invalid.' using errcode = '22023';
  end if;

  if canonical_phone is null and submission_key is null then
    raise exception 'Enter a mobile number or reload this invitation to respond without a phone number.' using errcode = '22023';
  end if;

  if submission_key is not null then
    select guest.* into existing_guest
    from public.open_invitation_submission_receipts as receipt
    join public.guests as guest on guest.id = receipt.guest_id
    where receipt.open_invitation_id = target_invitation.id
      and receipt.submission_key = $8
      and guest.wedding_id = target_wedding.id
      and guest.open_invitation_id = target_invitation.id
    for update of guest;
    receipt_matches := found;
    existing_guest_found := receipt_matches;
  end if;

  if canonical_phone is not null then
    if not existing_guest_found then
      select guest.* into existing_guest
      from public.guests as guest
      where guest.wedding_id = target_wedding.id
        and guest.open_invitation_id = target_invitation.id
        and guest.phone = canonical_phone
      order by guest.created_at, guest.id
      limit 1
      for update;
      existing_guest_found := found;
    end if;

    if exists (
      select 1
      from public.guests as guest
      where guest.wedding_id = target_wedding.id
        and guest.phone = canonical_phone
        and (not existing_guest_found or guest.id is distinct from existing_guest.id)
    ) then
      raise exception 'This mobile number is already connected to another invitation.' using errcode = '23505';
    end if;
  end if;

  if existing_guest_found then
    saved_guest_id := existing_guest.id;
    submission_action := 'updated';
    if receipt_matches then created_invite_code := existing_guest.invite_code; end if;

    update public.guests
    set guest_name = clean_name,
        phone = canonical_phone,
        phone_input = clean_phone,
        invited_count = party_size,
        category = target_invitation.category,
        meal_preference = clean_meal
    where id = saved_guest_id
      and wedding_id = target_wedding.id
      and open_invitation_id = target_invitation.id;
  else
    saved_guest_id := gen_random_uuid();

    loop
      created_invite_code := encode(extensions.gen_random_bytes(9), 'hex');
      exit when not exists (
        select 1 from public.guests
        where wedding_id = target_wedding.id
          and invite_code = created_invite_code
      );
    end loop;

    insert into public.guests (
      id, wedding_id, guest_name, phone, phone_input, invited_count,
      category, invite_code, meal_preference, open_invitation_id
    ) values (
      saved_guest_id, target_wedding.id, clean_name, canonical_phone, clean_phone,
      party_size, target_invitation.category, created_invite_code, clean_meal,
      target_invitation.id
    );
    if submission_key is not null then
      insert into public.open_invitation_submission_receipts(open_invitation_id, submission_key, guest_id)
      values (target_invitation.id, $8, saved_guest_id);
    end if;
  end if;

  delete from public.guest_event_invites as guest_invite
  where guest_invite.wedding_id = target_wedding.id
    and guest_invite.guest_id = saved_guest_id
    and not exists (
      select 1
      from public.open_invitation_events as assignment
      where assignment.open_invitation_id = target_invitation.id
        and assignment.event_id = guest_invite.event_id
    );

  insert into public.guest_event_invites (wedding_id, guest_id, event_id, invited_count)
  select target_wedding.id, saved_guest_id, assignment.event_id, party_size
  from public.open_invitation_events as assignment
  where assignment.open_invitation_id = target_invitation.id
  on conflict (guest_id, event_id)
  do update set
    wedding_id = excluded.wedding_id,
    invited_count = excluded.invited_count;

  delete from public.rsvp_responses as saved_response
  where saved_response.wedding_id = target_wedding.id
    and saved_response.guest_id = saved_guest_id
    and not exists (
      select 1
      from public.open_invitation_events as assignment
      where assignment.open_invitation_id = target_invitation.id
        and assignment.event_id = saved_response.event_id
    );

  for response_item in select value from jsonb_array_elements(responses)
  loop
    response_event_id := (response_item ->> 'event_id')::uuid;
    response_status := response_item ->> 'status';
    response_attending_count := coalesce(nullif(response_item ->> 'attending_count', '')::integer, 0);

    insert into public.rsvp_responses (
      wedding_id, guest_id, event_id, status, attending_count
    ) values (
      target_wedding.id, saved_guest_id, response_event_id,
      response_status, response_attending_count
    )
    on conflict (guest_id, event_id)
    do update set
      wedding_id = excluded.wedding_id,
      status = excluded.status,
      attending_count = excluded.attending_count,
      updated_at = now();
  end loop;

  return jsonb_build_object(
    'success', true,
    'submission_action', submission_action,
    'guest_id', saved_guest_id,
    'invite_code', created_invite_code,
    'guest_name', clean_name
  );
end;
$$;

-- Continue accepting phone-based requests from browsers that loaded the old
-- frontend before deployment. A no-phone submission requires a retry key.
create or replace function public.submit_open_invitation_rsvp(
  wedding_slug text, open_invite_code text, respondent_name text,
  respondent_phone text, party_size integer, responses jsonb, meal_preference text default null
)
returns jsonb
language sql
security invoker
set search_path = public, pg_temp
as $$
  select public.submit_open_invitation_rsvp($1,$2,$3,$4,$5,$6,$7,null::uuid);
$$;

revoke all on function public.submit_open_invitation_rsvp(text,text,text,text,integer,jsonb,text,uuid) from public;
grant execute on function public.submit_open_invitation_rsvp(text,text,text,text,integer,jsonb,text,uuid) to anon, authenticated;
revoke all on function public.submit_open_invitation_rsvp(text,text,text,text,integer,jsonb,text) from public;
grant execute on function public.submit_open_invitation_rsvp(text,text,text,text,integer,jsonb,text) to anon, authenticated;

commit;
notify pgrst, 'reload schema';
