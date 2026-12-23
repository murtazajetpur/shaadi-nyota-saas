-- Extend the existing appearance JSON validator to allow font style choices.
-- Existing wedding settings, guest invitations and events require no updates.
begin;

create or replace function public.valid_wedding_typography(appearance jsonb)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select case when jsonb_typeof(appearance) = 'object' then
    appearance - array['headingFont', 'detailsFont', 'headingColor', 'detailsColor', 'headingFontStyle', 'detailsFontStyle'] = '{}'::jsonb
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
    and (not appearance ? 'headingFontStyle' or (
      jsonb_typeof(appearance -> 'headingFontStyle') = 'string'
      and appearance ->> 'headingFontStyle' in ('normal', 'bold', 'italic', 'bold-italic')
    ))
    and (not appearance ? 'detailsFontStyle' or (
      jsonb_typeof(appearance -> 'detailsFontStyle') = 'string'
      and appearance ->> 'detailsFontStyle' in ('normal', 'bold', 'italic', 'bold-italic')
    ))
  else false end;
$$;

notify pgrst, 'reload schema';
commit;
