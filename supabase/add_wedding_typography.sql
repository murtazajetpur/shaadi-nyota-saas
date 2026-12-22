-- Persist only invitation text appearance. Existing wedding settings and events
-- retain their original appearance through the empty, immutable defaults.
begin;

create or replace function public.valid_wedding_typography(appearance jsonb)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select case when jsonb_typeof(appearance) = 'object' then
    appearance - array['headingFont', 'detailsFont', 'headingColor', 'detailsColor'] = '{}'::jsonb
    and (not appearance ? 'headingFont' or (
      jsonb_typeof(appearance -> 'headingFont') = 'string'
      and appearance ->> 'headingFont' in ('Mea Culpa', 'Great Vibes', 'Allura', 'Cormorant Garamond', 'Playfair Display')
    ))
    and (not appearance ? 'detailsFont' or (
      jsonb_typeof(appearance -> 'detailsFont') = 'string'
      and appearance ->> 'detailsFont' in ('Poppins', 'Inter', 'Montserrat', 'Lato', 'DM Sans')
    ))
    and (not appearance ? 'headingColor' or (
      jsonb_typeof(appearance -> 'headingColor') = 'string'
      and appearance ->> 'headingColor' ~ '^#[0-9A-Fa-f]{6}$'
    ))
    and (not appearance ? 'detailsColor' or (
      jsonb_typeof(appearance -> 'detailsColor') = 'string'
      and appearance ->> 'detailsColor' ~ '^#[0-9A-Fa-f]{6}$'
    ))
  else false end;
$$;

alter table public.wedding_settings add column if not exists story_typography jsonb not null default '{}'::jsonb;
alter table public.wedding_settings add column if not exists closing_typography jsonb not null default '{}'::jsonb;
alter table public.events add column if not exists event_typography jsonb not null default '{}'::jsonb;

-- Idempotent constraints, so malformed direct writes cannot inject CSS or fonts.
do $constraints$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.wedding_settings'::regclass and conname = 'wedding_settings_story_typography_valid') then
    alter table public.wedding_settings add constraint wedding_settings_story_typography_valid check (public.valid_wedding_typography(story_typography));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.wedding_settings'::regclass and conname = 'wedding_settings_closing_typography_valid') then
    alter table public.wedding_settings add constraint wedding_settings_closing_typography_valid check (public.valid_wedding_typography(closing_typography));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.events'::regclass and conname = 'events_typography_valid') then
    alter table public.events add constraint events_typography_valid check (public.valid_wedding_typography(event_typography));
  end if;
end
$constraints$;

-- Extend the installed RPC rather than replacing its recovery, permissions,
-- conflict handling or calendar changes. Omitted keys from older dashboards
-- preserve previously saved appearance; {} explicitly resets to the theme.
do $migration$
declare
  target_function regprocedure := to_regprocedure('public.save_wedding_dashboard_transactional(uuid,jsonb,jsonb,jsonb,timestamptz)');
  function_sql text;
  old_lines text[] := array[
    'closing_frame_image_src, closing_background_image_src',
    'settings_row ->> ''closing_frame_image_src'', settings_row ->> ''closing_background_image_src''',
    'closing_background_image_src = excluded.closing_background_image_src;',
    'event_text_style = coalesce(nullif(event_item ->> ''event_text_style'', ''''), ''auto''),'
  ];
  new_lines text[] := array[
    'closing_frame_image_src, closing_background_image_src, story_typography, closing_typography',
    'settings_row ->> ''closing_frame_image_src'', settings_row ->> ''closing_background_image_src'', coalesce(settings_row -> ''story_typography'', ''{}''::jsonb), coalesce(settings_row -> ''closing_typography'', ''{}''::jsonb)',
    'closing_background_image_src = excluded.closing_background_image_src, story_typography = case when settings_row ? ''story_typography'' then excluded.story_typography else wedding_settings.story_typography end, closing_typography = case when settings_row ? ''closing_typography'' then excluded.closing_typography else wedding_settings.closing_typography end;',
    'event_text_style = coalesce(nullif(event_item ->> ''event_text_style'', ''''), ''auto''), event_typography = case when event_item ? ''event_typography'' then coalesce(event_item -> ''event_typography'', ''{}''::jsonb) else events.event_typography end,'
  ];
  line_index integer;
begin
  if target_function is null then raise exception 'Dashboard save function not found. No changes applied.'; end if;
  function_sql := pg_get_functiondef(target_function);
  for line_index in 1..array_length(old_lines, 1) loop
    if position(new_lines[line_index] in function_sql) = 0 then
      if length(function_sql) - length(replace(function_sql, old_lines[line_index], '')) <> length(old_lines[line_index]) then
        raise exception 'Dashboard appearance migration could not locate save assignment %. No changes applied.', line_index;
      end if;
      function_sql := replace(function_sql, old_lines[line_index], new_lines[line_index]);
    end if;
  end loop;
  execute function_sql;
end
$migration$;

notify pgrst, 'reload schema';
commit;
