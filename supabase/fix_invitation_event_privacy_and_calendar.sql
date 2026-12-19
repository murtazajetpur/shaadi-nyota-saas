-- Restrict direct event reads to Basic published weddings, the wedding owner,
-- and administrators. Personalized/group RPCs still enforce invitation scope.
-- Store optional venue time zones without modifying any existing event row.
begin;

alter table public.events add column if not exists event_time_zone text;

drop policy if exists "Public can read published events" on public.events;
drop policy if exists "Public can read paid published events" on public.events;
drop policy if exists "Public can read Basic wedding events" on public.events;
create policy "Public can read Basic wedding events"
on public.events for select to anon, authenticated
using (
  exists (
    select 1 from public.weddings
    where weddings.id = events.wedding_id
      and weddings.package_type = 'basic'
      and weddings.status = 'published'
      and weddings.payment_status = 'paid'
  )
);

-- This restrictive policy also protects against any older permissive SELECT
-- policy left in a project. It preserves authorized owner/admin access.
drop policy if exists "Protect private wedding events" on public.events;
create policy "Protect private wedding events"
on public.events as restrictive for select to anon, authenticated
using (
  public.is_admin() or exists (
    select 1 from public.weddings
    where weddings.id = events.wedding_id
      and (weddings.owner_id = auth.uid() or (
        weddings.package_type = 'basic'
        and weddings.status = 'published'
        and weddings.payment_status = 'paid'
      ))
  )
);

-- Preserve the deployed transactional save function, including any earlier
-- recovery and conflict fixes. Add only the new optional event field.
do $migration$
declare
  target_function regprocedure := to_regprocedure(
    'public.save_wedding_dashboard_transactional(uuid,jsonb,jsonb,jsonb,timestamptz)'
  );
  function_sql text;
  old_line constant text := 'start_time_label = event_item ->> ''start_time_label'',';
  new_line constant text := 'event_time_zone = case when event_item ? ''event_time_zone'' then nullif(event_item ->> ''event_time_zone'', '''') else events.event_time_zone end,';
begin
  if target_function is null then
    raise exception 'The transactional wedding save function is missing. No changes were applied.';
  end if;
  function_sql := pg_get_functiondef(target_function);
  if position(new_line in function_sql) = 0 then
    if position(old_line in function_sql) = 0 or
      length(function_sql) - length(replace(function_sql, old_line, '')) <> length(old_line) then
      raise exception 'The event save assignment could not be located uniquely. No changes were applied.';
    end if;
    execute replace(function_sql, old_line, old_line || E'\n      ' || new_line);
  end if;
end
$migration$;

notify pgrst, 'reload schema';
commit;
