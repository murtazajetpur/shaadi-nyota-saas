-- Release B. Run after add_growth_attribution.sql and the existing Paddle ledger migrations.
begin;

create or replace function public.growth_discovery(target uuid, response text)
returns text
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare saved text;
begin
  if auth.uid() is null or not exists(select 1 from public.weddings where id=target and owner_id=auth.uid()) then
    raise exception 'Wedding not available.' using errcode='42501';
  end if;
  if not exists(select 1 from public.weddings where id=target and created_at > now() - interval '7 days') then
    return 'skipped';
  end if;
  if response is not null and response not in ('chatgpt','claude','google','instagram','another-ai','invitation','friend-family','vendor','other','unknown','skipped') then
    raise exception 'Choose a listed answer.' using errcode='22023';
  end if;
  if response is not null then
    insert into shaadi_growth.weddings as w(wedding_id,consent,discovery)
    values(target,'unknown',response)
    on conflict(wedding_id) do update set discovery=coalesce(w.discovery,excluded.discovery);
  end if;
  select discovery into saved from shaadi_growth.weddings where wedding_id=target;
  return saved;
end
$$;
revoke all on function public.growth_discovery(uuid,text) from public, anon;
grant execute on function public.growth_discovery(uuid,text) to authenticated;

create or replace function public.growth_report(start_day date, end_day date, excluded_weddings uuid[], excluded_discounts text[])
returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
declare output jsonb;
begin
  if public.is_admin() is not true then raise exception 'Admin access required.' using errcode='42501'; end if;
  if start_day is null or end_day is null or end_day < start_day or end_day - start_day > 366 then
    raise exception 'Select a range of up to 367 days.' using errcode='22023';
  end if;
  with receipts as (
    select p.transaction_id, p.wedding_id, p.purpose, p.original_plan, p.currency_code,
      p.paid_amount, p.completed_at, (p.completed_at at time zone 'Asia/Kolkata')::date as day
    from shaadi_paddle_live.payments p
    where p.state='completed' and p.paid_amount>0 and not p.zero_cost_test
      and (p.completed_at at time zone 'Asia/Kolkata')::date<=end_day
      and not(p.wedding_id=any(coalesce(excluded_weddings,'{}'::uuid[])))
      and not(coalesce(p.discount_id,'')=any(coalesce(excluded_discounts,'{}'::text[])))
  ), refund_running as (
    select r.transaction_id,r.wedding_id,r.currency_code,r.paid_amount,a.occurred_at,a.adjustment_id,
      sum(a.total_minor) over(partition by r.transaction_id order by a.occurred_at,a.adjustment_id) as running,
      coalesce(sum(a.total_minor) over(partition by r.transaction_id order by a.occurred_at,a.adjustment_id rows between unbounded preceding and 1 preceding),0) as previous
    from receipts r join shaadi_paddle_live.adjustments a
      on a.transaction_id=r.transaction_id and a.currency_code=r.currency_code
    where a.action='refund' and a.status='approved' and a.total_minor>0
      and (a.occurred_at at time zone 'Asia/Kolkata')::date<=end_day
  ), refunds as (
    select transaction_id,wedding_id,currency_code,occurred_at,
      (occurred_at at time zone 'Asia/Kolkata')::date as day,
      least(paid_amount,running)-least(paid_amount,previous) as amount,
      (previous<paid_amount and running>=paid_amount) as reached_full
    from refund_running where previous<paid_amount
  ), first_paid as (
    select distinct on (wedding_id) wedding_id,currency_code,original_plan,day
    from receipts where purpose='purchase' order by wedding_id,completed_at,transaction_id
  ), fully_refunded as (
    select r.wedding_id,max(a.day) as day
    from receipts r left join refunds a on a.transaction_id=r.transaction_id and a.reached_full
    group by r.wedding_id
    having count(distinct r.transaction_id)=count(distinct a.transaction_id)
  ), event_rows as (
    select e.*,coalesce(w.first_source,j.first_source,'unknown') as source,
      coalesce(w.campaign,j.campaign) as campaign,coalesce(w.content_code,j.content_code) as content_code
    from shaadi_growth.events e left join shaadi_growth.journeys j on j.id=e.journey_id
    left join shaadi_growth.weddings w on w.wedding_id=e.wedding_id
    where e.day between start_day and end_day and (e.wedding_id is null or not(e.wedding_id=any(coalesce(excluded_weddings,'{}'::uuid[]))))
  ), days as (
    select start_day + n as day from generate_series(0,end_day-start_day) series(n)
  ), daily_events as (
    select day,count(*) filter(where event='marketing_visit') as visits,
      count(*) filter(where event='demo_open') as demos,count(*) filter(where event='create_click') as creates,
      count(distinct coalesce(session_id::text,subject)) filter(where event='signup_complete') as signups,
      count(distinct coalesce(session_id::text,subject)) filter(where event='checkout_start') as checkouts
    from event_rows group by day
  ), daily as (
    select d.day,coalesce(e.visits,0) as visits,coalesce(e.demos,0) as demos,coalesce(e.creates,0) as creates,
      coalesce(e.signups,0) as signups,coalesce(e.checkouts,0) as checkouts,
      (select count(*) from first_paid p where p.day=d.day) as new_paid,
      (select count(*) from fully_refunded f join first_paid p using(wedding_id) where f.day=d.day) as refunded
    from days d left join daily_events e using(day)
  ), money as (
    select wedding_id,currency_code,day,paid_amount::bigint as net,original_plan from receipts
    union all
    select f.wedding_id,f.currency_code,f.day,-f.amount,r.original_plan from refunds f join receipts r using(transaction_id)
  ), report_lines as (
    select day,source,coalesce(content_code,'') as content_code,'' as currency_code,1::bigint as sessions,
      0::bigint as new_paid,null::bigint as net from event_rows where event='marketing_visit'
    union all
    select p.day,coalesce(w.first_source,'unknown'),coalesce(w.content_code,''),p.currency_code,0,1,0
    from first_paid p left join shaadi_growth.weddings w using(wedding_id) where p.day between start_day and end_day
    union all
    select m.day,coalesce(w.first_source,'unknown'),coalesce(w.content_code,''),m.currency_code,0,0,m.net
    from money m left join shaadi_growth.weddings w using(wedding_id) where m.day between start_day and end_day
  ), sources as (
    select day,source,content_code,currency_code,sum(sessions) as sessions,sum(new_paid) as new_paid,sum(net) as net
    from report_lines group by day,source,content_code,currency_code
  ), stage_rows as (
    select day,source,campaign,plan,market as currency,event,1::bigint as amount,null::bigint as net from event_rows
    union all
    select p.day,coalesce(w.first_source,'unknown'),w.campaign,p.original_plan,p.currency_code,'payment_verified',1,null
    from first_paid p left join shaadi_growth.weddings w using(wedding_id) where p.day between start_day and end_day
    union all
    select p.day,coalesce(w.first_source,'unknown'),w.campaign,p.original_plan,p.currency_code,'retained_paid',1,null
    from first_paid p left join shaadi_growth.weddings w using(wedding_id) left join fully_refunded f using(wedding_id)
    where p.day between start_day and end_day and f.wedding_id is null
    union all
    select f.day,coalesce(w.first_source,'unknown'),w.campaign,p.original_plan,p.currency_code,'refunded',1,null
    from fully_refunded f join first_paid p using(wedding_id) left join shaadi_growth.weddings w using(wedding_id)
    where f.day between start_day and end_day
    union all
    select m.day,coalesce(w.first_source,'unknown'),w.campaign,m.original_plan,m.currency_code,'net_receipts',0,m.net
    from money m left join shaadi_growth.weddings w using(wedding_id) where m.day between start_day and end_day
    union all
    select (wedding.published_at at time zone 'Asia/Kolkata')::date,coalesce(w.first_source,'unknown'),w.campaign,wedding.package_type,null,'published',1,null
    from public.weddings wedding left join shaadi_growth.weddings w on w.wedding_id=wedding.id
    where (wedding.published_at at time zone 'Asia/Kolkata')::date between start_day and end_day
      and not(wedding.id=any(coalesce(excluded_weddings,'{}'::uuid[])))
  ), weekly as (
    select date_trunc('week',day::timestamp)::date as week,source,campaign,plan,currency,event,sum(amount) as count,sum(net) as net
    from stage_rows group by week,source,campaign,plan,currency,event
  ), discovery as (
    select coalesce(w.discovery,'unanswered') as answer,coalesce(w.consent,'unknown') as consent,count(*) as paid
    from first_paid p left join shaadi_growth.weddings w using(wedding_id)
    where p.day between start_day and end_day
    group by answer,consent
  )
  select jsonb_build_object(
    'daily',coalesce((select jsonb_agg(d order by d.day) from daily d),'[]'::jsonb),
    'sources',coalesce((select jsonb_agg(s order by s.day,s.source,s.content_code,s.currency_code) from sources s),'[]'::jsonb),
    'weekly',coalesce((select jsonb_agg(w order by w.week,w.source,w.event,w.currency) from weekly w),'[]'::jsonb),
    'discovery',coalesce((select jsonb_agg(d order by d.answer,d.consent) from discovery d),'[]'::jsonb)
  ) into output;
  return output;
end
$$;
revoke all on function public.growth_report(date,date,uuid[],text[]) from public, anon;
grant execute on function public.growth_report(date,date,uuid[],text[]) to authenticated;

-- Operational retention. Call using an owner-controlled database connection.
create or replace function shaadi_growth.prune_events()
returns void language sql security definer set search_path = pg_catalog, pg_temp
as $$
  delete from shaadi_growth.events where happened_at < now() - interval '180 days';
  delete from shaadi_growth.journeys where started_at < now() - interval '180 days';
  delete from shaadi_growth.rate where bucket < now() - interval '2 days';
$$;
revoke all on function shaadi_growth.prune_events() from public, anon, authenticated, shaadi_growth_ingest;
commit;
