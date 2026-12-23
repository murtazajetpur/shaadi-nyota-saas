import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { normalizeSectionTypography, mergeSectionTypography, typographyTextStyle } from '../src/data/weddingTypography.ts';
import { mergeDashboardEvents } from '../src/lib/dashboardEventRecovery.ts';

const sql = name => readFile(new URL('../supabase/' + name, import.meta.url), 'utf8');

test('default typography is absent, approved colors/fonts round-trip and invalid CSS is excluded', () => {
  assert.equal(typographyTextStyle(undefined, 'heading'), undefined);
  assert.equal(normalizeSectionTypography({}), undefined);
  assert.deepEqual(normalizeSectionTypography({ headingFont: 'Great Vibes', detailsColor: '#faCC15', unknown: 'ignored', headingColor: 'red;display:none' }), {
    headingFont: 'Great Vibes', detailsColor: '#FACC15',
  });
  assert.deepEqual(typographyTextStyle({ headingFont: 'Allura', headingColor: '#FFFFFF' }, 'heading'), { fontFamily: '"Allura", serif', color: '#FFFFFF' });
  assert.deepEqual(normalizeSectionTypography({ headingFontStyle: 'bold-italic', detailsFontStyle: 'italic', headingColor: '#800020' }), {
    headingColor: '#800020', headingFontStyle: 'bold-italic', detailsFontStyle: 'italic',
  });
  assert.equal(normalizeSectionTypography({ headingFontStyle: 'bolder;display:none', detailsFontStyle: 700 }), undefined);
  for (const [style, weight, fontStyle] of [['normal', 400, 'normal'], ['bold', 700, 'normal'], ['italic', 400, 'italic'], ['bold-italic', 700, 'italic']]) {
    assert.deepEqual(typographyTextStyle({ headingFontStyle: style }, 'heading'), { fontFamily: undefined, color: undefined, fontWeight: weight, fontStyle });
    assert.deepEqual(typographyTextStyle({ detailsFontStyle: style }, 'details'), { fontFamily: undefined, color: undefined, fontWeight: weight, fontStyle });
  }
  assert.equal(typographyTextStyle({ headingFontStyle: 'bold' }, 'details'), undefined);
});

test('concurrent edits to event typography preserve independent fields and explicit resets', () => {
  const baseline = { headingFont: 'Allura', headingColor: '#000000' };
  const updated = { ...baseline, detailsFont: 'Poppins' };
  assert.deepEqual(mergeSectionTypography({ ...baseline, headingColor: '#FFFFFF' }, updated, baseline), { headingFont: 'Allura', detailsFont: 'Poppins', headingColor: '#FFFFFF' });
  assert.deepEqual(mergeSectionTypography(undefined, updated, baseline), { detailsFont: 'Poppins' });
  const event = { id: 'event-a', eventName: 'Wedding', typography: baseline };
  assert.deepEqual(mergeDashboardEvents([{ ...event, typography: { ...baseline } }], [], [event]), []);
  assert.deepEqual(mergeDashboardEvents([{ ...event, typography: undefined }], [{ ...event, typography: updated }], [event])[0].typography, { detailsFont: 'Poppins' });
  const styledBaseline = { ...baseline, headingFontStyle: 'bold', detailsFontStyle: 'italic' };
  assert.deepEqual(mergeSectionTypography({ ...styledBaseline, headingFontStyle: 'normal' }, { ...styledBaseline, detailsFontStyle: 'bold-italic' }, styledBaseline), {
    ...baseline, headingFontStyle: 'normal', detailsFontStyle: 'bold-italic',
  });
  assert.deepEqual(mergeSectionTypography({ ...styledBaseline, headingFontStyle: undefined }, styledBaseline, styledBaseline), { ...baseline, detailsFontStyle: 'italic' });
});

const port = Number(process.env.APPEARANCE_LOCAL_PG_PORT);
test('appearance migration is additive, transactional, authorized and visible on guest invitations', { skip: !port && 'Use an empty disposable PostgreSQL cluster via APPEARANCE_LOCAL_PG_PORT' }, async () => {
  const pool = new Pool({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres', max: 1 });
  const db = await pool.connect();
  const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const pro = '10000000-0000-4000-8000-000000000001', basic = '10000000-0000-4000-8000-000000000002';
  const eventA = '20000000-0000-4000-8000-000000000001', eventB = '20000000-0000-4000-8000-000000000002', eventBasic = '20000000-0000-4000-8000-000000000003';
  const guest = '30000000-0000-4000-8000-000000000001', group = '40000000-0000-4000-8000-000000000001';
  const originalStory = { headingFont: 'Allura', headingColor: '#B8860B' };
  const story = { ...originalStory, headingFontStyle: 'bold', detailsFontStyle: 'italic' };
  const closing = { detailsFont: 'DM Sans', detailsColor: '#FFFFFF', detailsFontStyle: 'bold-italic' };
  const eventAppearance = { headingFont: 'Playfair Display', detailsColor: '#800020', headingFontStyle: 'italic', detailsFontStyle: 'normal' };
  async function as(role, uid, operation) {
    await db.query('reset role');
    await db.query("select set_config('audit.user_id', $1, false)", [uid || '']);
    await db.query(role === 'anon' ? 'set role anon' : 'set role authenticated');
    try { return await operation(); } finally { await db.query('reset role'); }
  }
  try {
    await db.query(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create schema auth;
      create schema extensions;
      create extension pgcrypto with schema extensions;
      create table auth.users (id uuid primary key, raw_user_meta_data jsonb default '{}'::jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('audit.user_id', true), '')::uuid $$;
      create function auth.role() returns text language sql stable as $$ select current_user::text $$;
      grant usage on schema auth to anon, authenticated;
    `);
    await db.query(await sql('schema.sql'));
    await db.query(await sql('rls_policies.sql'));
    await db.query(await sql('fix_guest_save_conflict_retry_storm.sql'));
    await db.query(await sql('fix_invitation_event_privacy_and_calendar.sql'));
    await db.query(`
      insert into auth.users(id) values ('${owner}'),('${other}');
      insert into public.themes(theme_key, display_name) values ('test','Test');
      insert into public.weddings(id, owner_id, slug, package_type, status, payment_status, theme_key)
      values ('${pro}','${owner}','appearance-pro','rsvp','published','paid','test'), ('${basic}','${other}','appearance-basic','basic','published','paid','test');
      insert into public.wedding_settings(wedding_id, story_title, closing_line) values ('${pro}','Original story','Original closing'), ('${basic}','Basic story','Basic closing');
      insert into public.events(id,wedding_id,event_name,event_time_zone) values ('${eventA}','${pro}','Wedding','Asia/Kolkata'), ('${eventB}','${pro}','Reception','Asia/Kolkata'), ('${eventBasic}','${basic}','Basic wedding','Asia/Dubai');
      insert into public.guests(id,wedding_id,guest_name,phone,invite_code,invited_count) values ('${guest}','${pro}','Example family','+919876543210','guest-code',1);
      insert into public.guest_event_invites(wedding_id,guest_id,event_id,invited_count) values ('${pro}','${guest}','${eventA}',1);
      insert into public.open_invitations(id,wedding_id,label,invite_code) values ('${group}','${pro}','Example group','group-code');
      insert into public.open_invitation_events(wedding_id,open_invitation_id,event_id) values ('${pro}','${group}','${eventB}');
    `);
    const migration = await sql('add_wedding_typography.sql');
    const snapshot = async () => (await db.query("select to_jsonb(s)-'story_typography'-'closing_typography' as settings from public.wedding_settings s order by wedding_id")).rows;
    const originalSettings = await snapshot();
    const originalEvents = (await db.query("select to_jsonb(e)-'event_typography' as event from public.events e order by id")).rows;
    await db.query(migration);
    await db.query(migration);
    assert.deepEqual(await snapshot(), originalSettings);
    assert.deepEqual((await db.query("select to_jsonb(e)-'event_typography' as event from public.events e order by id")).rows, originalEvents);
    const state = async () => (await db.query('select story_typography,closing_typography from wedding_settings where wedding_id=$1',[pro])).rows[0];
    assert.deepEqual(await state(), { story_typography: {}, closing_typography: {} });
    await db.query('update wedding_settings set story_typography=$2 where wedding_id=$1',[pro,originalStory]);
    await assert.rejects(db.query('update wedding_settings set story_typography=$2 where wedding_id=$1',[pro,story]), /constraint/i);
    const stylesMigration = await sql('add_wedding_typography_styles.sql');
    await db.query(stylesMigration);
    await db.query(stylesMigration);
    assert.deepEqual(await state(), { story_typography: originalStory, closing_typography: {} });
    const wedding = { bride_name: 'Example', groom_name: 'Couple', display_name: 'Example Couple', slug: 'appearance-pro', theme_key: 'test' };
    const settings = { hero_reveal_style: 'envelope', story_title: 'Original story', closing_line: 'Original closing', story_typography: story, closing_typography: closing };
    const event = { id: eventA, event_name: 'Wedding', event_typography: eventAppearance, event_time_zone: 'Asia/Kolkata' };
    const save = (weddingId, config, events) => db.query('select public.save_wedding_dashboard_transactional($1,$2::jsonb,$3::jsonb,$4::jsonb,null) as result', [weddingId, JSON.stringify(wedding), JSON.stringify(config), JSON.stringify(events)]);
    await assert.rejects(as('authenticated', other, () => save(pro, settings, [event])), /permission/i);
    const result = await as('authenticated', owner, () => save(pro, settings, [event]));
    assert.deepEqual(result.rows[0].result.events.find(e => e.id === eventA).event_typography, eventAppearance);
    assert.deepEqual(await state(), { story_typography: story, closing_typography: closing });
    const personal = await as('anon', '', () => db.query("select public.get_public_invite_by_code('appearance-pro','guest-code') result"));
    assert.deepEqual(personal.rows[0].result.settings.story_typography, story);
    assert.deepEqual(personal.rows[0].result.events.map(e=>e.id), [eventA]);
    assert.deepEqual(personal.rows[0].result.events[0].event_typography, eventAppearance);
    const open = await as('anon', '', () => db.query("select public.get_public_open_invitation_by_code('appearance-pro','group-code') result"));
    assert.deepEqual(open.rows[0].result.settings.closing_typography, closing);
    assert.deepEqual(open.rows[0].result.events.map(e=>e.id), [eventB]);
    const { story_typography, closing_typography, ...legacySettings } = settings;
    const { event_typography, ...legacyEvent } = event;
    await as('authenticated', owner, () => save(pro, legacySettings, [legacyEvent]));
    assert.deepEqual(await state(), { story_typography: story, closing_typography: closing });
    assert.deepEqual((await db.query('select event_typography,event_time_zone from events where id=$1',[eventA])).rows[0], { event_typography: eventAppearance, event_time_zone: 'Asia/Kolkata' });
    await assert.rejects(as('authenticated', owner,()=>save(pro,{...settings,story_typography:{headingColor:'red;display:none'}},[event])), /constraint/i);
    await assert.rejects(as('authenticated', owner,()=>save(pro,{...settings,story_typography:{headingFontStyle:'bold;display:none'}},[event])), /constraint/i);
    assert.deepEqual(await state(), { story_typography: story, closing_typography: closing });
    await as('authenticated', owner,()=>save(pro,{...settings,story_typography:{},closing_typography:{}},[{...event,event_typography:{}}]));
    assert.deepEqual(await state(), { story_typography: {}, closing_typography: {} });
    assert.deepEqual((await db.query('select event_typography from events where id=$1',[eventA])).rows[0].event_typography, {});
    await as('authenticated', other,()=>db.query('update wedding_settings set story_typography=$2 where wedding_id=$1',[basic,story]));
    const publicBasic = await as('anon','',()=>db.query('select story_typography from wedding_settings where wedding_id=$1',[basic]));
    assert.deepEqual(publicBasic.rows[0].story_typography,story);
    assert.equal((await db.query('select count(*)::int as count from guests')).rows[0].count,1);
  } finally { db.release(); await pool.end(); }
});
