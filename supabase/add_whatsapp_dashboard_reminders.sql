-- Store RSVP reminders separately so existing invitation history stays compatible with earlier dashboard releases.
begin;

create table if not exists shaadi_whatsapp_pilot.dashboard_reminders (
  like shaadi_whatsapp_pilot.dashboard_invites including defaults including constraints including indexes,
  foreign key (wedding_id) references public.weddings(id) on delete cascade,
  foreign key (guest_id) references public.guests(id) on delete cascade,
  foreign key (consent_confirmed_by) references public.profiles(id) on delete set null
);

alter table shaadi_whatsapp_pilot.dashboard_reminders enable row level security;

revoke all on shaadi_whatsapp_pilot.dashboard_reminders
  from public, anon, authenticated, service_role, shaadi_whatsapp_pilot;
grant select, insert on shaadi_whatsapp_pilot.dashboard_reminders to shaadi_whatsapp_pilot;
grant update (state, provider_id, recipient_user_id, delivery_status, error_code)
  on shaadi_whatsapp_pilot.dashboard_reminders to shaadi_whatsapp_pilot;

drop policy if exists whatsapp_dashboard_reminders on shaadi_whatsapp_pilot.dashboard_reminders;
create policy whatsapp_dashboard_reminders on shaadi_whatsapp_pilot.dashboard_reminders
  to shaadi_whatsapp_pilot using (true) with check (true);

commit;
