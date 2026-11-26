-- Apply to the dedicated test Supabase project only.
begin;

create table if not exists public.whatsapp_test_sends (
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
  on public.whatsapp_test_sends (sender_id, recipient) where kind = 'reply';

create index if not exists whatsapp_test_sends_recipient
  on public.whatsapp_test_sends (sender_id, recipient, created_at desc);

create table if not exists public.whatsapp_test_events (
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
  on public.whatsapp_test_events (sender_id, recipient, event, event_at desc);

alter table public.whatsapp_test_sends enable row level security;
alter table public.whatsapp_test_events enable row level security;
revoke all on public.whatsapp_test_sends, public.whatsapp_test_events from public, anon, authenticated;
grant select, insert, update on public.whatsapp_test_sends, public.whatsapp_test_events to service_role;

commit;
