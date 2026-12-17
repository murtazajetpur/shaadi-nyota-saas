-- Prevent ordinary cross-session edit conflicts from being treated as retryable
-- PostgreSQL serialization failures. Run once in the Supabase SQL Editor.
--
-- This preserves the deployed function bodies and changes only the SQLSTATE
-- used by their optimistic-concurrency checks: 40001 -> PT409.

do $migration$
declare
  target_function oid;
  function_sql text;
  old_conflict_sql constant text := 'using errcode = ''40001''';
  new_conflict_sql constant text := 'using errcode = ''PT409''';
begin
  target_function := to_regprocedure(
    'public.save_wedding_guest_draft(uuid,jsonb,timestamptz)'
  );

  if target_function is null then
    raise exception 'Function public.save_wedding_guest_draft(uuid,jsonb,timestamptz) was not found. Run guest_autosave_and_save_reliability.sql first.';
  end if;

  function_sql := pg_get_functiondef(target_function);
  if position(old_conflict_sql in function_sql) > 0 then
    execute replace(function_sql, old_conflict_sql, new_conflict_sql);
  elsif position(new_conflict_sql in function_sql) = 0 then
    raise exception 'The guest-save conflict check could not be identified safely. No function was changed.';
  end if;

  target_function := to_regprocedure(
    'public.save_wedding_dashboard_transactional(uuid,jsonb,jsonb,jsonb,timestamptz)'
  );

  if target_function is null then
    raise exception 'Function public.save_wedding_dashboard_transactional(uuid,jsonb,jsonb,jsonb,timestamptz) was not found. Run guest_autosave_and_save_reliability.sql first.';
  end if;

  function_sql := pg_get_functiondef(target_function);
  if position(old_conflict_sql in function_sql) > 0 then
    execute replace(function_sql, old_conflict_sql, new_conflict_sql);
  elsif position(new_conflict_sql in function_sql) = 0 then
    raise exception 'The dashboard-save conflict check could not be identified safely. No function was changed.';
  end if;
end
$migration$;

notify pgrst, 'reload schema';

-- Verification: both rows should contain PT409 and should not contain 40001.
select
  procedure_name,
  position('PT409' in definition) > 0 as uses_http_conflict,
  position('40001' in definition) > 0 as uses_retryable_serialization_failure
from (
  select
    'save_wedding_guest_draft' as procedure_name,
    pg_get_functiondef(
      'public.save_wedding_guest_draft(uuid,jsonb,timestamptz)'::regprocedure
    ) as definition
  union all
  select
    'save_wedding_dashboard_transactional' as procedure_name,
    pg_get_functiondef(
      'public.save_wedding_dashboard_transactional(uuid,jsonb,jsonb,jsonb,timestamptz)'::regprocedure
    ) as definition
) as procedures;
