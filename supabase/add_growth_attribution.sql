-- Release A. Requires the existing Supabase wedding and Paddle live schemas.
-- Provision credentials for the restricted role separately via psql.
begin;

create schema if not exists shaadi_growth;
revoke all on schema shaadi_growth from public, anon, authenticated;
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'shaadi_growth_ingest') then
    create role shaadi_growth_ingest login noinherit;
  end if;
end
$$;
grant usage on schema shaadi_growth to shaadi_growth_ingest;

create table if not exists shaadi_growth.journeys (
  id uuid primary key,
  first_source text not null,
  first_medium text,
  campaign text,
  content_code text,
  latest_source text,
  latest_medium text,
  latest_campaign text,
  latest_content text,
  owner_id uuid,
  started_at timestamptz not null default now()
);
create table if not exists shaadi_growth.events (
  event text not null,
  subject text not null,
  day date not null default (now() at time zone 'Asia/Kolkata')::date,
  happened_at timestamptz not null default now(),
  journey_id uuid,
  session_id uuid,
  wedding_id uuid,
  transaction_id text,
  category text,
  style text,
  plan text,
  placement text,
  market text check (market in ('INR','USD')),
  primary key(event,subject,day)
);
create index if not exists growth_events_day on shaadi_growth.events(day);
create unique index if not exists growth_signup_once on shaadi_growth.events(subject) where event='signup_complete';
create unique index if not exists growth_draft_once on shaadi_growth.events(wedding_id) where event='draft_saved';
create unique index if not exists growth_checkout_once on shaadi_growth.events(transaction_id) where event='checkout_start';
create table if not exists shaadi_growth.weddings (
  wedding_id uuid primary key references public.weddings(id) on delete cascade,
  first_source text not null default 'unknown',
  first_medium text,
  campaign text,
  content_code text,
  latest_source text,
  latest_medium text,
  latest_campaign text,
  latest_content text,
  consent text not null check (consent in ('linked','denied','unknown')),
  discovery text,
  created_at timestamptz not null default now()
);
create table if not exists shaadi_growth.rate (
  fingerprint text not null,
  bucket timestamptz not null,
  count integer not null,
  primary key(fingerprint,bucket)
);
revoke all on all tables in schema shaadi_growth from public, anon, authenticated, shaadi_growth_ingest;

create or replace function shaadi_growth.record_event(payload jsonb, actor uuid, rate_key text, market_code text)
returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  stage text := payload->>'event';
  journey uuid := nullif(payload->>'journey','')::uuid;
  session_id uuid := nullif(payload->>'session','')::uuid;
  target uuid := nullif(payload->>'wedding','')::uuid;
  txn text := payload->>'transaction';
  attached shaadi_growth.journeys%rowtype;
  first_signal jsonb := payload->'first';
  last_signal jsonb := payload->'latest';
  subject_key text;
  recorded_plan text := payload->>'plan';
  recorded_market text := market_code;
  bucket_time timestamptz := date_bin('5 minutes', now(), timestamptz '2026-01-01 UTC');
  hits integer;
begin
  if stage is null or stage not in (
    'marketing_visit','demo_open','demo_reveal','use_style','create_click','plan_select','support_click',
    'signup_start','signup_complete','draft_saved','checkout_start'
  ) or rate_key is null or rate_key !~ '^[a-f0-9]{64}$' then return false; end if;

  insert into shaadi_growth.rate(fingerprint,bucket,count) values(rate_key,bucket_time,1)
  on conflict(fingerprint,bucket) do update set count = shaadi_growth.rate.count + 1
  where shaadi_growth.rate.count < 120 returning count into hits;
  if hits is null then return false; end if;
  if random() < .02 then delete from shaadi_growth.rate where bucket < now() - interval '2 days'; end if;

  if stage in ('signup_complete','draft_saved','checkout_start') then
    if actor is null then return false; end if;
    if stage = 'signup_complete' and not exists (
      select 1 from auth.users where id = actor and email_confirmed_at is not null and created_at > now() - interval '7 days'
    ) then return false; end if;
    if target is not null and not exists (select 1 from public.weddings where id=target and owner_id=actor) then return false; end if;
    if stage <> 'signup_complete' and target is null then return false; end if;
    if stage='draft_saved' then
      select package_type into recorded_plan from public.weddings where id=target;
    elsif stage='checkout_start' then
      select case when p.purpose='upgrade' then 'rsvp' else p.original_plan end,p.currency_code
      into recorded_plan,recorded_market from shaadi_paddle_live.payments p
      where p.wedding_id=target and p.owner_id=actor and p.transaction_id=txn
        and p.state in ('open','processing','completed');
      if not found then return false; end if;
      -- Historical checkout records may still use another supported currency.
      if recorded_market not in ('INR','USD') then recorded_market := null; end if;
    end if;
    if journey is not null then
      update shaadi_growth.journeys set owner_id=actor
        where id=journey and (owner_id is null or owner_id=actor) and started_at > now() - interval '7 days'
        returning * into attached;
      if not found then journey := null; session_id := null; end if;
    end if;
    if stage='draft_saved' or stage='checkout_start' then
      insert into shaadi_growth.weddings (wedding_id, first_source, first_medium, campaign, content_code, latest_source, latest_medium, latest_campaign, latest_content, consent)
      values(target, coalesce(attached.first_source,'unknown'), attached.first_medium, attached.campaign, attached.content_code, attached.latest_source,
        attached.latest_medium, attached.latest_campaign, attached.latest_content,
        case when attached.id is not null then 'linked' when payload->>'consent'='denied' then 'denied' else 'unknown' end)
      on conflict(wedding_id) do update set first_source=excluded.first_source,first_medium=excluded.first_medium,
        campaign=excluded.campaign,content_code=excluded.content_code,latest_source=excluded.latest_source,
        latest_medium=excluded.latest_medium,latest_campaign=excluded.latest_campaign,latest_content=excluded.latest_content,
        consent=excluded.consent
      where shaadi_growth.weddings.consent='unknown' and excluded.consent='linked';
    end if;
    subject_key := coalesce(session_id::text,journey::text, target::text,actor::text);
    if stage='signup_complete' then subject_key := actor::text; end if;
    if stage='checkout_start' then subject_key := txn; end if;
  else
    if journey is null then return false; end if;
    if stage <> 'signup_start' then
      insert into shaadi_growth.journeys as j (id,first_source,first_medium,campaign,content_code,latest_source,latest_medium,latest_campaign,latest_content)
      values(journey,coalesce(first_signal->>'source','direct'),first_signal->>'medium',first_signal->>'campaign',first_signal->>'content',
        last_signal->>'source',last_signal->>'medium',last_signal->>'campaign',last_signal->>'content')
      on conflict(id) do update set latest_source=excluded.latest_source,latest_medium=excluded.latest_medium,
        latest_campaign=excluded.latest_campaign,latest_content=excluded.latest_content
        where j.owner_id is null and excluded.latest_source is not null;
    end if;
    subject_key := coalesce(session_id::text,journey::text);
  end if;
  insert into shaadi_growth.events(event,subject,journey_id,session_id,wedding_id,transaction_id,category,style,plan,placement,market)
  values(stage,subject_key,journey,session_id,target,txn,payload->>'category',payload->>'style',recorded_plan,payload->>'placement',recorded_market)
  on conflict do nothing;
  return true;
end
$$;
revoke all on function shaadi_growth.record_event(jsonb,uuid,text,text) from public, anon, authenticated;
grant execute on function shaadi_growth.record_event(jsonb,uuid,text,text) to shaadi_growth_ingest;

create or replace function shaadi_growth.check_reserved_slug()
returns trigger language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if lower(new.slug) = 'guides' then
    if tg_op = 'INSERT' then raise exception 'This website address is reserved.' using errcode='22023'; end if;
    if new.slug is distinct from old.slug then raise exception 'This website address is reserved.' using errcode='22023'; end if;
  end if;
  return new;
end
$$;
drop trigger if exists growth_reserve_guides on public.weddings;
create trigger growth_reserve_guides before insert or update of slug on public.weddings
for each row execute function shaadi_growth.check_reserved_slug();

commit;
