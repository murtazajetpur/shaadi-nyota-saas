import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';

const port = Number(process.env.INVITATION_PRIVACY_LOCAL_PG_PORT);
const sql = name => readFile(new URL('../supabase/' + name, import.meta.url), 'utf8');

test('event privacy and venue timezone preserve existing rows, guest access and authorized saves', {
  skip: !port && 'Use an empty local PostgreSQL cluster via INVITATION_PRIVACY_LOCAL_PG_PORT',
}, async () => {
  const pool = new Pool({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres', max: 1 });
  const db = await pool.connect();
  const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const other='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const admin='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const pro='10000000-0000-4000-8000-000000000001';
  const basic='10000000-0000-4000-8000-000000000002';
  const draft='10000000-0000-4000-8000-000000000003';
  const eventA='20000000-0000-4000-8000-000000000001';
  const eventB='20000000-0000-4000-8000-000000000002';
  const eventBasic='20000000-0000-4000-8000-000000000003';
  const eventDraft='20000000-0000-4000-8000-000000000004';
  const guest='30000000-0000-4000-8000-000000000001';
  const group='40000000-0000-4000-8000-000000000001';
  async function as(role, uid, operation) {
    await db.query('reset role');
    await db.query("select set_config('audit.user_id', $1, false)", [uid || '']);
    await db.query(role==='anon'?'set role anon':'set role authenticated');
    try { return await operation(); } finally { await db.query('reset role'); }
  }
  const visible = async () => (await db.query('select id from public.events order by id')).rows.map(row => row.id);
  try {
    // Fail immediately if this is anything other than an empty disposable cluster.
    await db.query(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create schema auth;
      create schema extensions;
      create extension pgcrypto with schema extensions;
      create table auth.users (id uuid primary key, raw_user_meta_data jsonb default '{}'::jsonb);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('audit.user_id', true), '')::uuid
      $$;
      create function auth.role() returns text language sql stable as $$ select current_user::text $$;
      grant usage on schema auth to anon, authenticated;
    `);
    await db.query(await sql('schema.sql'));
    await db.query(await sql('rls_policies.sql'));
    await db.query(await sql('fix_guest_save_conflict_retry_storm.sql'));
    await db.query(`
      insert into auth.users(id) values ('${owner}'),('${other}'),('${admin}');
      update public.profiles set role='admin' where id='${admin}';
      insert into public.themes(theme_key, display_name) values ('test','Test');
      insert into public.weddings(id, owner_id, slug, package_type, status, payment_status, theme_key)
      values ('${pro}','${owner}','test-pro','rsvp','published','paid','test'),
             ('${basic}','${other}','test-basic','basic','published','paid','test'),
             ('${draft}','${other}','test-draft','basic','draft','unpaid','test');
      insert into public.wedding_settings(wedding_id) values ('${pro}'),('${basic}'),('${draft}');
      insert into public.events(id,wedding_id,event_name,date_label,start_time_label,city)
      values ('${eventA}','${pro}','Assigned','31 January 2027','7 PM','Mumbai'),
             ('${eventB}','${pro}','Private','1 February 2027','19:00','Mumbai'),
             ('${eventBasic}','${basic}','Public','2027-02-01','19:00','Dubai'),
             ('${eventDraft}','${draft}','Draft','2027-02-01','19:00','Dubai');
      insert into public.guests (id,wedding_id,guest_name,phone,invite_code,invited_count)
      values ('${guest}','${pro}','Sample family','+919876543210','guest-code',4);
      insert into public.guest_event_invites(wedding_id,guest_id,event_id,invited_count)
      values ('${pro}','${guest}','${eventA}',4);
      insert into public.open_invitations(id,wedding_id,label,invite_code)
      values ('${group}','${pro}','Sample group','group-code');
      insert into public.open_invitation_events(wedding_id,open_invitation_id,event_id)
      values ('${pro}','${group}','${eventB}');
      -- Simulate a leftover permissive policy to test the restrictive safeguard.
      create policy "audit permissive legacy" on public.events for select to anon,authenticated using (true);
    `);
    const before = (await db.query('select to_jsonb(e) as row from public.events e order by id')).rows;
    const migration=await sql('fix_invitation_event_privacy_and_calendar.sql');
    await db.query(migration);
    await db.query(migration);
    assert.deepEqual((await db.query("select to_jsonb(e)-'event_time_zone' as row from public.events e order by id")).rows,before);
    const definition=(await db.query("select pg_get_functiondef('public.save_wedding_dashboard_transactional(uuid,jsonb,jsonb,jsonb,timestamptz)'::regprocedure) as text")).rows[0].text;
    assert.match(definition,/PT409/);
    assert.deepEqual(await as('anon',null,visible),[eventBasic]);
    assert.deepEqual(await as('authenticated',other,visible),[eventBasic,eventDraft]);
    assert.deepEqual(await as('authenticated',owner,visible),[eventA,eventB,eventBasic]);
    assert.deepEqual(await as('authenticated',admin,visible),[eventA,eventB,eventBasic,eventDraft]);
    await as('anon',null,async()=>{
      const result=(await db.query("select public.get_public_invite_by_code('test-pro','guest-code') as data")).rows[0].data;
      assert.deepEqual(result.events.map(event=>event.id),[eventA]);
      assert.equal((await db.query("select public.get_public_invite_by_code('test-pro','wrong-code') as data")).rows[0].data,null);
      const open=(await db.query("select public.get_public_open_invitation_by_code('test-pro','group-code') as data")).rows[0].data;
      assert.deepEqual(open.events.map(event=>event.id),[eventB]);
    });
    await as('authenticated',owner,async()=>{
      const wedding=(await db.query('select to_jsonb(w) as row from public.weddings w where id=$1',[pro])).rows[0].row;
      const settings=(await db.query('select to_jsonb(s) as row from public.wedding_settings s where wedding_id=$1',[pro])).rows[0].row;
      const events=(await db.query('select to_jsonb(e) as row from public.events e where id=$1',[eventA])).rows.map(x=>x.row);
      const save = (event)=>db.query('select public.save_wedding_dashboard_transactional($1,$2,$3,$4,null) as result', [pro,JSON.stringify(wedding),JSON.stringify(settings),JSON.stringify([event])]);
      const changed={...events[0],event_time_zone:'Asia/Kolkata'};
      assert.equal((await save(changed)).rows[0].result.success,true);
      const legacy={...changed}; delete legacy.event_time_zone;
      assert.equal((await save(legacy)).rows[0].result.success,true);
      assert.equal((await db.query('select event_time_zone from public.events where id=$1',[eventA])).rows[0].event_time_zone,'Asia/Kolkata');
      assert.equal((await save({...legacy,event_time_zone:null})).rows[0].result.success,true);
      assert.equal((await db.query('select event_time_zone from public.events where id=$1',[eventA])).rows[0].event_time_zone,null);
    });
    assert.equal((await db.query('select count(*)::int as n from public.guests')).rows[0].n,1);
    assert.equal((await db.query('select count(*)::int as n from public.events')).rows[0].n,4);
  } finally {
    db.release();
    await pool.end();
  }
});
