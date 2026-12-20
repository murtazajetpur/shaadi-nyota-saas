import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

const port = Number(process.env.ONBOARDING_LOCAL_PG_PORT);
const sql = name => readFile(new URL('../supabase/' + name, import.meta.url), 'utf8');

test('onboarding, publication, plan access and group RSVP retries are enforced by the database', {
  skip: !port && 'Use an empty local PostgreSQL cluster via ONBOARDING_LOCAL_PG_PORT',
}, async () => {
  const pool = new Pool({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres', max: 4 });
  const db = await pool.connect();
  const basicOwner = randomUUID();
  const proOwner = randomUUID();
  const admin = randomUUID();
  const freshOwner = randomUUID();
  const rollbackOwner = randomUUID();
  const legacyOwner = randomUUID();
  async function as(role, uid, operation) {
    const session = await pool.connect();
    try {
      await session.query("select set_config('audit.user_id', $1, false)", [uid || '']);
      await session.query(role === 'anon' ? 'set role anon' : 'set role authenticated');
      return await operation(session);
    } finally {
      await session.query('reset role');
      await session.query("select set_config('audit.user_id', '', false)");
      session.release();
    }
  }
  const input = (slug, plan) => ({
    slug, package_type: plan, theme_key: 'test', bride_name: 'Audit', groom_name: 'Couple', display_name: 'Audit Couple',
  });
  const create = (session, slug, plan, settings = {}) => session.query(
    'select public.create_wedding_shell($1,$2) as wedding', [JSON.stringify(input(slug, plan)), JSON.stringify(settings)],
  ).then(result => result.rows[0].wedding);
  const publish = (id) => as('authenticated',admin,session => session.query(
    "update public.weddings set payment_status='paid',status='published' where id=$1", [id],
  ));
  const readInvite = (slug, code) => as('anon',null,session => session.query(
    'select public.get_public_invite_by_code($1,$2) data',[slug,code],
  )).then(result => result.rows[0].data);

  try {
    await db.query('create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create schema auth; create schema extensions; create extension pgcrypto with schema extensions; create table auth.users(id uuid primary key, raw_user_meta_data jsonb default \'{}\'::jsonb); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting(\'audit.user_id\',true),\'\')::uuid $$; create function auth.role() returns text language sql stable as $$ select current_user::text $$; grant usage on schema auth to anon,authenticated;');
    for (const file of ['schema.sql','rls_policies.sql','fix_guest_save_conflict_retry_storm.sql','fix_invitation_event_privacy_and_calendar.sql','fix_payment_verification_race.sql','upsert_open_invitation_rsvp.sql']) {
      await db.query(await sql(file));
    }
    for (const owner of [basicOwner,proOwner,admin,freshOwner,rollbackOwner,legacyOwner]) await db.query('insert into auth.users(id) values($1)',[owner]);
    await db.query("update public.profiles set role='admin' where id=$1",[admin]);
    await db.query("insert into public.themes(theme_key,display_name) values('test','Audit')");
    // Simulate a legitimate older wedding with retained data after a plan change.
    const legacy = (await db.query("insert into public.weddings(owner_id,created_by,slug,package_type,status,payment_status,theme_key) values($1,$1,'legacy-basic','basic','published','paid','test') returning id",[legacyOwner])).rows[0].id;
    const legacyEvent = (await db.query("insert into public.events(wedding_id,event_name) values($1,'Legacy event') returning id",[legacy])).rows[0].id;
    const legacyGuest = (await db.query("insert into public.guests(wedding_id,guest_name,phone,invite_code,invited_count) values($1,'Legacy guest','+919876543210','legacy-code',1) returning id",[legacy])).rows[0].id;
    await db.query('insert into public.guest_event_invites(wedding_id,guest_id,event_id,invited_count) values($1,$2,$3,1)',[legacy,legacyGuest,legacyEvent]);
    const before = (await db.query("select to_jsonb(w) data from public.weddings w where id=$1",[legacy])).rows[0].data;
    const migration = await sql('fix_onboarding_plan_and_rsvp_retries.sql');
    await db.query(migration);
    await db.query(migration);
    assert.deepEqual((await db.query('select to_jsonb(w) data from public.weddings w where id=$1',[legacy])).rows[0].data,before);

    for (const [owner,plan] of [[basicOwner,'basic'],[proOwner,'rsvp']]) {
      await assert.rejects(as('authenticated',owner,session => session.query(
        "insert into public.weddings(owner_id,created_by,slug,package_type,theme_key,status,payment_status) values($1,$1,$2,$3,'test','published','paid')",
        [owner,'bypass-'+plan,plan],
      )),{code:'42501'});
      await assert.rejects(as('authenticated',owner,session => session.query(
        "insert into public.weddings(owner_id,created_by,slug,package_type,theme_key,guest_record_limit) values($1,$1,$2,$3,'test',10000)",
        [owner,'capacity-'+plan,plan],
      )),{code:'42501'});
    }

    const [basic,pro] = await Promise.all([
      as('authenticated',basicOwner,session=>create(session,'audit-basic','basic',{hero_reveal_style:'scroll'})),
      as('authenticated',proOwner,session=>create(session,'audit-pro','rsvp',{hero_reveal_style:'palace-door'})),
    ]);
    assert.equal(basic.status,'draft');
    assert.equal(pro.payment_status,'unpaid');
    assert.equal((await db.query('select hero_reveal_style from public.wedding_settings where wedding_id=$1',[pro.id])).rows[0].hero_reveal_style,'palace-door');
    await assert.rejects(as('authenticated',rollbackOwner,session=>create(session,'audit-rollback','basic',{closing_layout:'invalid'})),{code:'23514'});
    assert.equal((await db.query('select count(*)::int n from public.weddings where owner_id=$1',[rollbackOwner])).rows[0].n,0);

    const [first,second] = await Promise.all([
      as('authenticated',freshOwner,session=>create(session,'audit-race-one','rsvp')),
      as('authenticated',freshOwner,session=>create(session,'audit-race-two','basic')),
    ]);
    assert.equal(first.id,second.id);
    assert.equal((await db.query('select count(*)::int n from public.wedding_settings where wedding_id=$1',[first.id])).rows[0].n,1);
    await assert.rejects(as('authenticated',freshOwner,session=>session.query(
      "insert into public.weddings(owner_id,created_by,slug,package_type,theme_key) values($1,$1,'duplicate','basic','test')",[freshOwner],
    )),{code:'23505'});
    await assert.rejects(as('authenticated',proOwner,session=>session.query("update public.weddings set payment_status='paid' where id=$1",[pro.id])),{code:'42501'});
    await assert.rejects(as('authenticated',admin,session=>session.query("update public.weddings set status='published' where id=$1",[pro.id])),{code:'42501'});
    await as('authenticated',proOwner,session=>session.query("update public.weddings set slug='audit-pro-updated' where id=$1",[pro.id]));
    await as('authenticated',proOwner,session=>session.query('select public.request_payment_verification($1)',[pro.id]));
    assert.equal((await db.query('select payment_status from public.weddings where id=$1',[pro.id])).rows[0].payment_status,'manual_pending');

    const basicEvent = (await db.query("insert into public.events(wedding_id,event_name) values($1,'Public event') returning id",[basic.id])).rows[0].id;
    const proEvent = (await db.query("insert into public.events(wedding_id,event_name) values($1,'Private event') returning id",[pro.id])).rows[0].id;
    await assert.rejects(as('authenticated',basicOwner,session=>session.query(
      "insert into public.guests(wedding_id,guest_name,invite_code,invited_count) values($1,'Blocked','blocked',1)",[basic.id],
    )),{code:'42501'});
    const guestPayload = JSON.stringify({id:'audit-guest',guest_name:'Audit guest',phone:'+919123456780',invite_code:'audit-guest-code',invited_count:1,invited_event_ids:[basicEvent],invited_event_counts:{[basicEvent]:1}});
    await assert.rejects(as('authenticated',basicOwner,session=>session.query('select public.save_wedding_guest_draft($1,$2,null)',[basic.id,guestPayload])),{code:'42501'});
    assert.equal((await as('authenticated',legacyOwner,session=>session.query('select * from public.guests where wedding_id=$1',[legacy]))).rowCount,0);
    assert.equal(await readInvite('legacy-basic','legacy-code'),null);
    assert.equal((await as('authenticated',admin,session=>session.query('select * from public.guests where wedding_id=$1',[legacy]))).rowCount,1);
    await assert.rejects(as('authenticated',basicOwner,session=>session.query('select public.list_open_invitations($1)',[basic.id])),{code:'42501'});

    const guest = (await as('authenticated',proOwner,session => session.query(
      "insert into public.guests(wedding_id,guest_name,phone,invite_code,invited_count) values($1,'Guest','+919123456781','pro-code',1) returning id",[pro.id],
    ))).rows[0].id;
    await as('authenticated',proOwner,session=>session.query('insert into public.guest_event_invites(wedding_id,guest_id,event_id,invited_count) values($1,$2,$3,1)',[pro.id,guest,proEvent]));
    assert.equal(await readInvite('audit-pro-updated','pro-code'),null);
    await publish(pro.id);
    await publish(basic.id);
    assert.equal((await readInvite('audit-pro-updated','pro-code')).events[0].id,proEvent);
    assert.deepEqual((await as('anon',null,session=>session.query('select id from public.events where wedding_id in ($1,$2)',[basic.id,pro.id]))).rows.map(row=>row.id),[basicEvent]);
    for (const owner of [proOwner,admin]) await assert.rejects(as('authenticated',owner,session=>session.query(
      "update public.weddings set slug='changed-published' where id=$1",[pro.id],
    )),{code:'42501'});
    await as('authenticated',admin,session=>session.query("update public.weddings set status='draft',payment_status='unpaid' where id=$1",[pro.id]));
    await assert.rejects(as('authenticated',proOwner,session=>session.query("update public.weddings set slug='changed-unpublished' where id=$1",[pro.id])),{code:'42501'});
    await publish(pro.id);

    const group = (await db.query("insert into public.open_invitations(wedding_id,label,invite_code) values($1,'Audit group','group-code') returning id",[pro.id])).rows[0].id;
    await db.query('insert into public.open_invitation_events(wedding_id,open_invitation_id,event_id) values($1,$2,$3)',[pro.id,group,proEvent]);
    const token = randomUUID();
    const response = JSON.stringify([{event_id:proEvent,status:'no',attending_count:0}]);
    const submit = (key,phone=null) => as('anon',null,session=>session.query(
      "select public.submit_open_invitation_rsvp('audit-pro-updated','group-code','Same name',$1,1,$2,null,$3) data",[phone,response,key],
    ).then(result=>result.rows[0].data));
    const retries = await Promise.all([submit(token),submit(token)]);
    assert.equal(retries[0].guest_id,retries[1].guest_id);
    assert.equal(retries[0].invite_code,retries[1].invite_code);
    assert.ok(retries[0].invite_code);
    const another = await submit(randomUUID());
    assert.notEqual(another.guest_id,retries[0].guest_id);
    assert.equal((await db.query('select count(*)::int n from public.guests where open_invitation_id=$1',[group])).rows[0].n,2);
    await assert.rejects(as('anon',null,session=>session.query('select * from public.open_invitation_submission_receipts')),{code:'42501'});
    const phoneEntry=await submit(randomUUID(),'+919123456782');
    const differentBrowser=await submit(randomUUID(),'+919123456782');
    assert.equal(differentBrowser.guest_id,phoneEntry.guest_id);
    assert.equal(differentBrowser.invite_code,null);
    await assert.rejects(as('anon',null,session=>session.query(
      "select public.submit_open_invitation_rsvp('audit-pro-updated','group-code','Old browser',null,1,$1,null)",[response],
    )),{code:'22023'});
    const oldClient = (await as('anon',null,session=>session.query(
      "select public.submit_open_invitation_rsvp('audit-pro-updated','group-code','Old browser','+919123456783',1,$1,null) data",[response],
    ))).rows[0].data;
    assert.ok(oldClient.guest_id);
    // A downgrade keeps existing data and disables access until restored.
    await as('authenticated',admin,session=>session.query("update public.weddings set package_type='basic' where id=$1",[pro.id]));
    assert.equal(await readInvite('audit-pro-updated','pro-code'),null);
    assert.equal((await as('authenticated',proOwner,session=>session.query('select * from public.guests where wedding_id=$1',[pro.id]))).rowCount,0);
    await as('authenticated',admin,session=>session.query("update public.weddings set package_type='rsvp' where id=$1",[pro.id]));
    assert.equal((await readInvite('audit-pro-updated','pro-code')).guest.id,guest);
    assert.equal((await db.query('select count(*)::int n from public.guests where id=$1',[legacyGuest])).rows[0].n,1);
  } finally {
    db.release();
    await pool.end();
  }
});
