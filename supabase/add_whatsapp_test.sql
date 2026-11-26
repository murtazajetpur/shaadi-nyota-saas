-- Isolated storage for the WhatsApp preview in the existing Supabase project.
-- This migration leaves the login disabled until a password is set separately.
begin;

do $$
declare
  runner_name constant name := 'shaadi_whatsapp_test';
  runner_oid oid;
begin
  if not exists (select 1 from pg_roles where rolname = runner_name) then
    create role shaadi_whatsapp_test nologin noinherit nosuperuser nocreatedb
      nocreaterole noreplication nobypassrls;
  end if;

  select oid into runner_oid
  from pg_roles
  where rolname = runner_name
    and not (rolinherit or rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls);

  if runner_oid is null or exists (select 1 from pg_auth_members where member = runner_oid) then
    raise exception 'The WhatsApp test role already has unexpected privileges';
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
    raise exception 'The WhatsApp test role would have access to existing application data or schemas';
  end if;
end
$$;

create schema if not exists shaadi_whatsapp_test;
revoke all on schema shaadi_whatsapp_test from public, anon, authenticated, service_role;
grant usage on schema shaadi_whatsapp_test to shaadi_whatsapp_test;

create table if not exists shaadi_whatsapp_test.sends (
  id uuid primary key,
  sender_id text not null,
  recipient text not null,
  kind text not null check (kind in ('welcome', 'invite', 'reply')),
  state text not null default 'submitting'
    check (state in ('submitting', 'accepted', 'failed', 'unconfirmed', 'cancelled')),
  provider_id text unique,
  error_code integer,
  created_at timestamptz not null default now()
);

create unique index if not exists whatsapp_test_one_reply
  on shaadi_whatsapp_test.sends (sender_id, recipient) where kind = 'reply';

create index if not exists whatsapp_test_sends_recipient
  on shaadi_whatsapp_test.sends (sender_id, recipient, created_at desc);

create table if not exists shaadi_whatsapp_test.events (
  sender_id text not null,
  recipient text not null,
  provider_id text not null,
  event text not null check (event in ('received', 'stop', 'sent', 'delivered', 'read', 'failed')),
  event_at timestamptz not null,
  user_id text,
  error_code integer,
  primary key (sender_id, recipient, provider_id, event)
);

create index if not exists whatsapp_test_events_recipient
  on shaadi_whatsapp_test.events (sender_id, recipient, event, event_at desc);

alter table shaadi_whatsapp_test.sends enable row level security;
alter table shaadi_whatsapp_test.events enable row level security;
revoke all on shaadi_whatsapp_test.sends, shaadi_whatsapp_test.events
  from public, anon, authenticated, service_role, shaadi_whatsapp_test;
grant select, insert on shaadi_whatsapp_test.sends, shaadi_whatsapp_test.events to shaadi_whatsapp_test;
grant update (state, provider_id, error_code) on shaadi_whatsapp_test.sends to shaadi_whatsapp_test;

drop policy if exists whatsapp_preview_sends on shaadi_whatsapp_test.sends;
create policy whatsapp_preview_sends on shaadi_whatsapp_test.sends to shaadi_whatsapp_test using (true) with check (true);
drop policy if exists whatsapp_preview_events on shaadi_whatsapp_test.events;
create policy whatsapp_preview_events on shaadi_whatsapp_test.events to shaadi_whatsapp_test using (true) with check (true);

commit;
