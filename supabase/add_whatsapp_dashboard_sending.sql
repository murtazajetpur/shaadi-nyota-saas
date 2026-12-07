-- Storage for invitations sent by the shared WhatsApp number from the wedding dashboard.
begin;

create table if not exists shaadi_whatsapp_pilot.dashboard_invites (
  id uuid primary key,
  wedding_id uuid not null references public.weddings(id) on delete cascade,
  guest_id uuid not null references public.guests(id) on delete cascade,
  recipient text not null check (recipient ~ '^\+[1-9][0-9]{7,14}$'),
  consent_confirmed_by uuid references public.profiles(id) on delete set null,
  consent_confirmed_at timestamptz not null default now(),
  state text not null default 'submitting'
    check (state in ('submitting', 'accepted', 'failed', 'unconfirmed', 'cancelled')),
  provider_id text unique,
  recipient_user_id text,
  delivery_status text check (delivery_status in ('sent', 'failed', 'delivered', 'read')),
  error_code integer,
  created_at timestamptz not null default now()
);

create unique index if not exists dashboard_whatsapp_one_invite
  on shaadi_whatsapp_pilot.dashboard_invites (wedding_id, guest_id)
  where state in ('submitting', 'accepted', 'unconfirmed');
create index if not exists dashboard_whatsapp_history
  on shaadi_whatsapp_pilot.dashboard_invites (wedding_id, guest_id, created_at desc);
create index if not exists dashboard_whatsapp_recipient
  on shaadi_whatsapp_pilot.dashboard_invites (recipient, recipient_user_id);

create table if not exists shaadi_whatsapp_pilot.sender_opt_outs (
  identity text primary key,
  created_at timestamptz not null default now()
);

alter table shaadi_whatsapp_pilot.dashboard_invites enable row level security;
alter table shaadi_whatsapp_pilot.sender_opt_outs enable row level security;

revoke all on shaadi_whatsapp_pilot.dashboard_invites, shaadi_whatsapp_pilot.sender_opt_outs
  from public, anon, authenticated, service_role, shaadi_whatsapp_pilot;
grant select, insert on shaadi_whatsapp_pilot.dashboard_invites, shaadi_whatsapp_pilot.sender_opt_outs
  to shaadi_whatsapp_pilot;
grant update (state, provider_id, recipient_user_id, delivery_status, error_code)
  on shaadi_whatsapp_pilot.dashboard_invites to shaadi_whatsapp_pilot;

drop policy if exists whatsapp_dashboard_invites on shaadi_whatsapp_pilot.dashboard_invites;
create policy whatsapp_dashboard_invites on shaadi_whatsapp_pilot.dashboard_invites
  to shaadi_whatsapp_pilot using (true) with check (true);
drop policy if exists whatsapp_dashboard_opt_outs on shaadi_whatsapp_pilot.sender_opt_outs;
create policy whatsapp_dashboard_opt_outs on shaadi_whatsapp_pilot.sender_opt_outs
  to shaadi_whatsapp_pilot using (true) with check (true);

-- Keep the rolling quota intact when a guest or wedding is deleted.
create table if not exists shaadi_whatsapp_pilot.dashboard_send_quota (
  id uuid primary key,
  attempted_at timestamptz not null default now()
);
create index if not exists dashboard_whatsapp_quota_time
  on shaadi_whatsapp_pilot.dashboard_send_quota (attempted_at desc);
alter table shaadi_whatsapp_pilot.dashboard_send_quota enable row level security;
revoke all on shaadi_whatsapp_pilot.dashboard_send_quota
  from public, anon, authenticated, service_role, shaadi_whatsapp_pilot;
grant select, insert on shaadi_whatsapp_pilot.dashboard_send_quota to shaadi_whatsapp_pilot;
drop policy if exists whatsapp_dashboard_quota on shaadi_whatsapp_pilot.dashboard_send_quota;
create policy whatsapp_dashboard_quota on shaadi_whatsapp_pilot.dashboard_send_quota
  to shaadi_whatsapp_pilot using (true) with check (true);

commit;
