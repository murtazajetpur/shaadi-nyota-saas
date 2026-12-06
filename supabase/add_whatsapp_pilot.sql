-- Isolated storage for the production WhatsApp pilot in the existing Supabase project.
-- This migration leaves the login disabled until a password is set separately.
begin;

do $$
declare
  runner_name constant name := 'shaadi_whatsapp_pilot';
  runner_oid oid;
begin
  if not exists (select 1 from pg_roles where rolname = runner_name) then
    create role shaadi_whatsapp_pilot nologin noinherit nosuperuser nocreatedb
      nocreaterole noreplication nobypassrls;
  end if;

  select oid into runner_oid
  from pg_roles
  where rolname = runner_name
    and not (rolinherit or rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls);

  if runner_oid is null or exists (select 1 from pg_auth_members where member = runner_oid) then
    raise exception 'The WhatsApp pilot role already has unexpected privileges';
  end if;

  if exists (
    select 1
    from pg_namespace n
    where n.nspname in ('public', 'auth', 'storage')
      and has_schema_privilege(runner_oid, n.oid, 'CREATE')
  ) or exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'auth', 'storage')
      and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and has_table_privilege(runner_oid, c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
  ) then
    raise exception 'The WhatsApp pilot role would have access to existing application data or schemas';
  end if;
end
$$;

create schema if not exists shaadi_whatsapp_pilot;
revoke all on schema shaadi_whatsapp_pilot from public, anon, authenticated, service_role;
grant usage on schema shaadi_whatsapp_pilot to shaadi_whatsapp_pilot;

create table if not exists shaadi_whatsapp_pilot.sends (
  id uuid primary key,
  sender_id text not null,
  recipient text not null,
  kind text not null check (kind in ('invite', 'reply')),
  state text not null default 'submitting'
    check (state in ('submitting', 'accepted', 'failed', 'unconfirmed', 'cancelled')),
  provider_id text unique,
  error_code integer,
  created_at timestamptz not null default now()
);

create unique index if not exists whatsapp_pilot_one_send
  on shaadi_whatsapp_pilot.sends (sender_id, recipient, kind) where kind = 'reply' or state not in ('failed', 'cancelled');

create index if not exists whatsapp_pilot_sends_recipient
  on shaadi_whatsapp_pilot.sends (sender_id, recipient, created_at desc);

create table if not exists shaadi_whatsapp_pilot.events (
  sender_id text not null,
  recipient text not null,
  provider_id text not null,
  event text not null check (event in ('received', 'stop', 'sent', 'delivered', 'read', 'failed')),
  event_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  user_id text,
  error_code integer,
  primary key (sender_id, recipient, provider_id, event)
);

create index if not exists whatsapp_pilot_events_recipient
  on shaadi_whatsapp_pilot.events (sender_id, recipient, event, event_at desc);

alter table shaadi_whatsapp_pilot.sends enable row level security;
alter table shaadi_whatsapp_pilot.events enable row level security;
revoke all on shaadi_whatsapp_pilot.sends, shaadi_whatsapp_pilot.events
  from public, anon, authenticated, service_role, shaadi_whatsapp_pilot;
grant select, insert on shaadi_whatsapp_pilot.sends, shaadi_whatsapp_pilot.events to shaadi_whatsapp_pilot;
grant update (state, provider_id, error_code) on shaadi_whatsapp_pilot.sends to shaadi_whatsapp_pilot;

drop policy if exists whatsapp_pilot_sends on shaadi_whatsapp_pilot.sends;
create policy whatsapp_pilot_sends on shaadi_whatsapp_pilot.sends to shaadi_whatsapp_pilot using (true) with check (true);
drop policy if exists whatsapp_pilot_events on shaadi_whatsapp_pilot.events;
create policy whatsapp_pilot_events on shaadi_whatsapp_pilot.events to shaadi_whatsapp_pilot using (true) with check (true);

commit;
