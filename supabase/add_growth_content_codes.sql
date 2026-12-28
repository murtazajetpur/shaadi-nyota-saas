-- Apply after add_growth_attribution.sql and before releasing the updated collectors.
begin;

create or replace function shaadi_growth.is_approved_content_code(value text)
returns boolean
language sql immutable strict
set search_path = pg_catalog
as $$
  select value in (
    'bio','palace_story','scroll_story','envelope_story','story','reel',
    'pinned','profile','guide','launch','r01','r02','c01','c02','s01'
  );
$$;

alter table shaadi_growth.journeys drop constraint if exists growth_journey_campaign_content;
alter table shaadi_growth.journeys add constraint growth_journey_campaign_content
  check (shaadi_growth.is_approved_content_code(content_code) and shaadi_growth.is_approved_content_code(latest_content));

alter table shaadi_growth.weddings drop constraint if exists growth_wedding_campaign_content;
alter table shaadi_growth.weddings add constraint growth_wedding_campaign_content
  check (shaadi_growth.is_approved_content_code(content_code) and shaadi_growth.is_approved_content_code(latest_content));

commit;
