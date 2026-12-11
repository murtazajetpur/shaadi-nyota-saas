import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { Pool } from 'pg';
import operatorEndpoint from '../api/whatsapp-pilot.js';
import dashboardEndpoint from '../api/whatsapp-dashboard.js';
import webhookEndpoint from '../api/whatsapp-webhook.js';
import { readConfig } from '../server/whatsapp-pilot.js';

const operator = '6c7028a0-809b-4149-836e-7a29125f7612';
const sender = '1498882086631946';
const otherOwner = '65132207-8e6e-4dd5-aad7-e1b6dce02c00';
const weddingId = '32e3a724-a1d1-43c0-9dc2-b9c5a8e058da';
const otherWeddingId = 'db2ed151-2cd4-4adb-9a54-fa95d54d5580';
const guestId = '8ad2b084-5cff-4e89-9820-a075dec5ba95';
const otherGuestId = 'ff3ba9ec-60be-4545-9dac-0c230e591040';
const account = '4530886293895206';
const buttonUrl = 'https://www.shaadinyota.com/{{1}}';
const phone = '12025550123';
const testEnv = {
  VERCEL_ENV: 'production',
  WHATSAPP_DASHBOARD_WEDDING_IDS: weddingId + ',' + otherWeddingId,
  WHATSAPP_DASHBOARD_DAILY_LIMIT: '5',
  WHATSAPP_PILOT_ENABLED: 'true',
  WHATSAPP_ACCESS_TOKEN: 'fake-access-token',
  WHATSAPP_APP_SECRET: 'fake-app-secret',
  WHATSAPP_VERIFY_TOKEN: 'fake-verify-token',
  WHATSAPP_PILOT_RECIPIENT: '+' + phone,
  WHATSAPP_PILOT_OPERATOR_ID: operator,
  WHATSAPP_PILOT_GUEST_NAME: 'Priya and family',
  WHATSAPP_PILOT_COUPLE_NAMES: 'Aisha & Rohan',
  WHATSAPP_PILOT_INVITE_PATH: '/demo-wedding/invite/sample-1',
  WHATSAPP_PILOT_DB_POOLER_HOST: 'fake-region.pooler.supabase.com',
  WHATSAPP_PILOT_DB_PASSWORD: 'fake-db-password',
  VITE_SUPABASE_URL: 'https://testproject.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'fake-anon-key',
};
const dbPort = Number(process.env.WHATSAPP_PILOT_LOCAL_PG_PORT);
const withDb = { skip: !dbPort && 'Use an empty local PostgreSQL cluster with WHATSAPP_PILOT_LOCAL_PG_PORT.' };
const conn = { host: '127.0.0.1', port: dbPort, database: 'postgres', max: 1 };
const connect = Pool.prototype.connect;
let owner;
let runner;

before(async () => {
  if (!dbPort) return;
  owner = new Pool({ ...conn, user: 'wa_local_admin' });
  const migration = await readFile(new URL('../supabase/add_whatsapp_pilot.sql', import.meta.url), 'utf8');
  // Refuse to reuse a cluster which already has app roles or tables.
  await owner.query(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create table public.profiles (id uuid primary key);
    create table public.weddings (id uuid primary key);
    create table public.guests (id uuid primary key, wedding_id uuid not null references public.weddings(id));
    insert into public.profiles values ('${operator}'), ('${otherOwner}');
    insert into public.weddings values ('${weddingId}'), ('${otherWeddingId}');
    insert into public.guests values ('${guestId}', '${weddingId}'), ('${otherGuestId}', '${otherWeddingId}');
    grant select on public.guests to public;
  `);
  await assert.rejects(owner.query(migration), /would have access to existing application data/);
  await owner.query('rollback; revoke select on public.guests from public;');
  await owner.query(migration);
  await owner.query(migration);
  await owner.query(await readFile(new URL('../supabase/add_whatsapp_dashboard_sending.sql', import.meta.url), 'utf8'));
  const reminderMigration = await readFile(new URL('../supabase/add_whatsapp_dashboard_reminders.sql', import.meta.url), 'utf8');
  await owner.query(reminderMigration);
  await owner.query(reminderMigration);
  const role = await owner.query("select rolcanlogin from pg_roles where rolname = 'shaadi_whatsapp_pilot'");
  assert.equal(role.rows[0].rolcanlogin, false);
  await owner.query('alter role shaadi_whatsapp_pilot login');
  runner = new Pool({ ...conn, user: 'shaadi_whatsapp_pilot' });
});

after(async () => Promise.all([owner?.end(), runner?.end()]));

function sendRequest(data, token = 'operator-token') {
  return operatorEndpoint.fetch(new Request('https://www.shaadinyota.com/api/whatsapp-pilot', {
    method: data ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token },
    body: data && JSON.stringify(data),
  }));
}

function eventRequest(change, { waba = account, number = sender, valid = true } = {}) {
  const body = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ id: waba, changes: [{ field: 'messages', value: { metadata: { phone_number_id: number }, ...change } }] }],
  });
  const key = valid ? testEnv.WHATSAPP_APP_SECRET : 'wrong-secret';
  const signature = 'sha256=' + createHmac('sha256', key).update(body).digest('hex');
  return webhookEndpoint.fetch(new Request('https://www.shaadinyota.com/api/whatsapp-webhook', {
    method: 'POST', headers: { 'x-hub-signature-256': signature }, body,
  }));
}

function timestamp(offset = 0) {
  return String(Math.floor(Date.now() / 1000) + offset);
}

function message(id, body, from = phone) {
  return { id, from, from_user_id: 'US.sample', type: 'text', timestamp: timestamp(), text: { body } };
}

function action(consentConfirmed = true) {
  return { consentConfirmed, requestId: randomUUID() };
}

async function setup(context) {
  await owner.query('truncate shaadi_whatsapp_pilot.sends, shaadi_whatsapp_pilot.events, shaadi_whatsapp_pilot.dashboard_invites, shaadi_whatsapp_pilot.dashboard_reminders, shaadi_whatsapp_pilot.sender_opt_outs, shaadi_whatsapp_pilot.dashboard_send_quota');
  context.mock.method(Pool.prototype, 'connect', function (...args) {
    return connect.apply(this === owner || this === runner ? this : runner, args);
  });
  const oldValues = Object.fromEntries(Object.keys(testEnv).map((key) => [key, process.env[key]]));
  Object.assign(process.env, testEnv);
  context.after(() => {
    for (const [key, value] of Object.entries(oldValues)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const sent = [];
  const provider = { status: 'APPROVED', buttonUrl, statusCode: 200, reminderStatus: 'APPROVED', reminderButtonUrl: buttonUrl };
  const guestRsvp = Object.fromEntries([guestId, otherGuestId].map((id) => [id, {
    manualInvitation: false, invitedEvents: [{ event_id: 'event-one' }, { event_id: 'event-two' }], answeredEvents: [],
  }]));
  context.mock.method(globalThis, 'fetch', async (input, options = {}) => {
    const url = new URL(input);
    if (url.hostname === 'graph.facebook.com') {
      assert.equal(options.headers.Authorization, 'Bearer fake-access-token');
      if (url.pathname === '/v27.0/1919196992785633') {
        return Response.json({
          name: 'shaadi_nyota_wedding_invite_en', language: 'en', status: provider.status,
          parameter_format: 'POSITIONAL',
          components: [
            { type: 'BODY', text: 'Dear {{1}}, celebrate with us. With love, {{2}}. Reply STOP to opt out.' },
            { type: 'BUTTONS', buttons: [{ type: 'URL', url: provider.buttonUrl }] },
          ],
        });
      }
      if (url.pathname === '/v27.0/' + account + '/message_templates') {
        assert.equal(url.searchParams.get('name'), 'shaadi_nyota_rsvp_reminder_en');
        return Response.json({ data: [{
          name: 'shaadi_nyota_rsvp_reminder_en', language: 'en', status: provider.reminderStatus,
          parameter_format: 'POSITIONAL',
          components: [
            { type: 'BODY', text: 'Dear {{1}}, a reminder. With love, {{2}}. Reply STOP to opt out.' },
            { type: 'BUTTONS', buttons: [{ type: 'URL', url: provider.reminderButtonUrl }] },
          ],
        }] });
      }
      assert.equal(url.pathname, '/v27.0/' + sender + '/messages');
      sent.push(JSON.parse(options.body));
      if (provider.statusCode !== 200) {
        return Response.json({ error: { code: 190 } }, { status: provider.statusCode });
      }
      return Response.json({ messages: [{ id: 'wamid-' + sent.length }] });
    }
    assert.equal(url.hostname, 'testproject.supabase.co');
    const token = new Headers(options.headers).get('authorization');
    if (url.pathname === '/auth/v1/user') {
      const id = token === 'Bearer wrong-user' ? randomUUID() : token === 'Bearer other-owner' ? otherOwner : operator;
      return Response.json({ id });
    }
    if (url.pathname === '/rest/v1/weddings') {
      const id = url.searchParams.get('id')?.slice(3);
      const ownerId = id === weddingId ? operator : otherOwner;
      return Response.json([{
        id, owner_id: ownerId, slug: 'test-wedding', status: 'published',
        payment_status: 'paid', package_type: 'rsvp', display_name: 'Aisha and Rohan',
      }]);
    }
    if (url.pathname === '/rest/v1/guests') {
      const id = url.searchParams.get('id')?.slice(3);
      const wedding = url.searchParams.get('wedding_id')?.slice(3);
      const belongs = (id === guestId && wedding === weddingId) || (id === otherGuestId && wedding === otherWeddingId);
      if (!belongs) return Response.json([]);
      const guest = { id, guest_name: 'Test guest', phone: '+' + phone, invite_code: 'guest-123' };
      if (url.searchParams.get('select')?.includes('guest_event_invites')) {
        assert.equal(url.searchParams.get('guest_message_history.message_type'), 'eq.invitation');
        for (const key of ['guest_message_history', 'guest_event_invites', 'rsvp_responses']) {
          assert.equal(url.searchParams.get(key + '.wedding_id'), 'eq.' + wedding);
        }
        const { invitedEvents, answeredEvents, manualInvitation } = guestRsvp[id];
        Object.assign(guest, {
          guest_event_invites: invitedEvents, rsvp_responses: answeredEvents,
          guest_message_history: manualInvitation ? [{ id: 'manual-invitation' }] : [],
        });
      }
      return Response.json([guest]);
    }
    assert.equal(url.pathname, '/rest/v1/rpc/is_admin');
    return Response.json(token === 'Bearer operator-token');
  });
  return { provider, sent, guestRsvp };
}

test('The pilot is disabled outside explicitly configured production and accepts only a personalised invite path', () => {
  assert.equal(readConfig(testEnv).projectRef, 'testproject');
  assert.equal(readConfig({ ...testEnv, VERCEL_ENV: 'preview' }), null);
  assert.equal(readConfig({ ...testEnv, WHATSAPP_PILOT_ENABLED: 'false' }), null);
  assert.equal(readConfig({ ...testEnv, WHATSAPP_PILOT_INVITE_PATH: '//elsewhere.test/x' }), null);
});

test('The pilot role has no access to guest data and cannot change inbound events', withDb, async () => {
  await assert.rejects(runner.query('select * from public.guests'), { code: '42501' });
  await assert.rejects(runner.query("update shaadi_whatsapp_pilot.events set event = 'read'"), { code: '42501' });
  for (const role of ['anon', 'authenticated', 'service_role']) {
    const client = await owner.connect();
    try {
      await client.query('set role ' + role);
      await assert.rejects(client.query('select * from shaadi_whatsapp_pilot.sends'), { code: '42501' });
    } finally {
      await client.query('reset role');
      client.release();
    }
  }
});

test('Admin, consent, and a signed inbound callback are required before sending', withDb, async (context) => {
  const { sent } = await setup(context);
  const challenge = 'https://www.shaadinyota.com/api/whatsapp-webhook?hub.mode=subscribe&hub.challenge=42&hub.verify_token=fake-verify-token';
  assert.equal(await (await webhookEndpoint.fetch(new Request(challenge))).text(), '42');
  assert.equal((await webhookEndpoint.fetch(new Request(challenge + '-wrong'))).status, 403);
  assert.equal((await sendRequest(null, 'wrong-user')).status, 403);
  assert.equal((await sendRequest(null, 'non-admin')).status, 403);
  assert.equal((await sendRequest(action(false))).status, 400);
  const event = { messages: [message('incoming-1', 'Hi')] };
  assert.equal((await eventRequest(event, { valid: false })).status, 401);
  await eventRequest(event, { waba: 'wrong-account' });
  await eventRequest(event, { number: 'wrong-number' });
  await eventRequest({ messages: [message('other-phone', 'Hi', '12025550124')] });
  assert.equal((await sendRequest(action())).status, 409);
  assert.equal(sent.length, 0);
});

test('The personalised template sends once, reports delivery, answers once, and respects STOP', withDb, async (context) => {
  const { sent } = await setup(context);
  const hello = { messages: [message('hello', 'Hi')] };
  await eventRequest(hello);
  assert.equal((await (await sendRequest()).json()).webhookConfirmed, true);
  const requests = await Promise.all([sendRequest(action()), sendRequest(action())]);
  assert.ok(requests.every((response) => response.ok));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, phone);
  assert.equal(sent[0].messaging_account_id, account);
  assert.deepEqual(sent[0].template, {
    name: 'shaadi_nyota_wedding_invite_en', language: { code: 'en' },
    components: [
      { type: 'body', parameters: [{ type: 'text', text: 'Priya and family' }, { type: 'text', text: 'Aisha & Rohan' }] },
      { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: 'demo-wedding/invite/sample-1' }] },
    ],
  });
  const receipt = (status) => ({ id: 'wamid-1', status, recipient_id: phone, timestamp: timestamp() });
  await eventRequest({ statuses: [receipt('delivered')] });
  await eventRequest({ statuses: [receipt('sent'), receipt('delivered')] });
  const history = await (await sendRequest()).json();
  assert.equal(history.messages[0].state, 'delivered');
  assert.equal(history.messages[0].blocksRetry, true);
  await eventRequest(hello);
  const earlierReply = { ...message('earlier', 'Older message'), timestamp: timestamp(-60) };
  await eventRequest({ messages: [earlierReply] });
  assert.equal(sent.length, 1);
  const reply = { messages: [message('reply-1', 'Thanks')] };
  await Promise.all([eventRequest(reply), eventRequest(reply)]);
  assert.equal(sent.length, 2);
  assert.match(sent[1].text.body, /contact your host/);
  await eventRequest({ messages: [{ ...message('stop-1', 'STOP'), from: undefined }] });
  assert.equal((await (await sendRequest()).json()).optedOut, true);
  assert.equal((await sendRequest(action())).status, 409);
  assert.equal(sent.length, 2);
});

test('A mismatched template blocks sending, a rejection permits retry, and an ambiguous send never retries', withDb, async (context) => {
  const { provider, sent } = await setup(context);
  const hello = { messages: [message('hello', 'Hi')] };
  await eventRequest(hello);
  provider.status = 'PENDING';
  assert.equal((await sendRequest(action())).status, 409);
  provider.status = 'APPROVED';
  provider.buttonUrl = 'https://different.example/{{1}}';
  assert.equal((await sendRequest(action())).status, 409);
  assert.equal(sent.length, 0);

  provider.buttonUrl = buttonUrl;
  provider.statusCode = 400;
  const first = action();
  const failed = await (await sendRequest(first)).json();
  assert.equal(failed.messages[0].state, 'failed');
  assert.equal(failed.messages[0].errorCode, 190);
  await sendRequest(first);
  assert.equal(sent.length, 1);

  provider.statusCode = 503;
  const unconfirmed = await (await sendRequest(action())).json();
  assert.equal(unconfirmed.messages[0].state, 'unconfirmed');
  await sendRequest(action());
  assert.equal(sent.length, 2);
});

function dashboardRequest(data, { id = weddingId, token = 'operator-token' } = {}) {
  return dashboardEndpoint.fetch(new Request('https://www.shaadinyota.com/api/whatsapp-dashboard?weddingId=' + id, {
    method: data ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token },
    body: data && JSON.stringify(data),
  }));
}

function dashboardInvite(id = guestId) {
  return { guestId: id, phone: '+' + phone, consentConfirmed: true, requestId: randomUUID() };
}

test('Dashboard sending checks rollout, ownership, consent and saved contact details', withDb, async (context) => {
  const { sent } = await setup(context);
  assert.equal((await dashboardRequest(null, { id: randomUUID() })).status, 404);
  assert.equal((await dashboardRequest(null, { token: 'other-owner' })).status, 403);
  assert.equal((await dashboardRequest({ ...dashboardInvite(), consentConfirmed: false })).status, 400);
  assert.equal((await dashboardRequest(dashboardInvite(otherGuestId))).status, 409);
  assert.equal((await dashboardRequest({ ...dashboardInvite(), phone: '+12025550124' })).status, 409);
  assert.equal(sent.length, 0);
  await assert.rejects(async () => {
    const dbClient = await owner.connect();
    try {
      await dbClient.query('set role authenticated');
      await dbClient.query('select * from shaadi_whatsapp_pilot.dashboard_invites');
    } finally {
      await dbClient.query('reset role');
      dbClient.release();
    }
  }, { code: '42501' });
});

test('Dashboard sends once, reconciles a late receipt, and honours a BSUID opt-out across weddings', withDb, async (context) => {
  const { provider, sent } = await setup(context);
  provider.statusCode = 503;
  const first = dashboardInvite();
  const responses = await Promise.all([dashboardRequest(first), dashboardRequest(dashboardInvite())]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, phone);
  assert.equal(sent[0].template.components[1].parameters[0].text, 'test-wedding/invite/guest-123');
  assert.match(sent[0].biz_opaque_callback_data, /^dashboard-invite:/);

  const saved = await owner.query('select consent_confirmed_by, state from shaadi_whatsapp_pilot.dashboard_invites');
  assert.equal(saved.rows[0].consent_confirmed_by, operator);
  assert.equal(saved.rows[0].state, 'unconfirmed');

  const receipt = (status) => ({
    id: 'wamid-dashboard', status, recipient_id: phone, recipient_user_id: 'US.sample',
    biz_opaque_callback_data: sent[0].biz_opaque_callback_data, timestamp: timestamp(),
  });
  await eventRequest({ statuses: [receipt('read')] });
  await eventRequest({ statuses: [receipt('sent'), receipt('delivered')] });
  const outcome = await (await dashboardRequest()).json();
  assert.equal(outcome.invites[0].state, 'read');
  assert.equal(outcome.invites[0].blocksRetry, true);

  process.env.WHATSAPP_DASHBOARD_DAILY_LIMIT = '0';
  await eventRequest({ messages: [{ ...message('dashboard-stop', 'STOP'), from: undefined }] });
  process.env.WHATSAPP_DASHBOARD_DAILY_LIMIT = '5';
  const second = await dashboardRequest(dashboardInvite(otherGuestId), { id: otherWeddingId, token: 'other-owner' });
  assert.equal(second.status, 409);
  assert.match((await second.json()).error, /opted out/);
  assert.equal(sent.length, 1);
});

test('Reminders require a prior invitation and at least one unanswered event', withDb, async (context) => {
  const { sent, guestRsvp } = await setup(context);
  const reminder = () => ({ ...dashboardInvite(), messageType: 'reminder' });
  assert.equal((await dashboardRequest({ ...reminder(), messageType: 'other' })).status, 400);
  assert.equal((await dashboardRequest({ ...reminder(), consentConfirmed: false })).status, 400);
  const withoutInvite = await dashboardRequest(reminder());
  assert.equal(withoutInvite.status, 409);
  assert.match((await withoutInvite.json()).error, /Send or record/);

  guestRsvp[guestId].manualInvitation = true;
  guestRsvp[guestId].answeredEvents = [{ event_id: 'event-one', status: 'maybe' }, { event_id: 'event-two', status: 'no' }];
  const answered = await dashboardRequest(reminder());
  assert.equal(answered.status, 409);
  assert.match((await answered.json()).error, /no unanswered RSVPs/);
  const attempts = await owner.query('select count(*) from shaadi_whatsapp_pilot.dashboard_send_quota');
  assert.equal(Number(attempts.rows[0].count), 0);
  assert.equal(sent.length, 0);
});

test('An approved reminder uses its own template and webhook delivery status and is sent once', withDb, async (context) => {
  const { provider, sent, guestRsvp } = await setup(context);
  assert.equal((await dashboardRequest(dashboardInvite())).status, 200);
  guestRsvp[guestId].answeredEvents = [{ event_id: 'event-one', status: 'yes' }];

  const reminder = () => ({ ...dashboardInvite(), messageType: 'reminder' });
  provider.reminderStatus = 'PENDING';
  const pending = await dashboardRequest(reminder());
  assert.equal(pending.status, 409);
  const pendingResponse = await pending.json();
  assert.equal(pendingResponse.stopBatch, true);
  assert.match(pendingResponse.error, /reminder template must be Active/);
  provider.reminderStatus = 'APPROVED';
  provider.reminderButtonUrl = 'https://www.shaadinyota.com/templates/classic-envelope';
  const staticLink = await dashboardRequest(reminder());
  assert.equal(staticLink.status, 409);
  assert.match((await staticLink.json()).error, /dynamic Shaadi Nyota URL/);
  assert.equal(sent.length, 1);

  provider.reminderButtonUrl = buttonUrl;
  const responses = await Promise.all([dashboardRequest(reminder()), dashboardRequest(reminder())]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].template.name, 'shaadi_nyota_rsvp_reminder_en');
  assert.equal(sent[1].template.components[1].parameters[0].text, 'test-wedding/invite/guest-123');
  assert.match(sent[1].biz_opaque_callback_data, /^dashboard-reminder:/);

  await eventRequest({ statuses: [{
    id: 'wamid-2', status: 'delivered', recipient_id: phone, recipient_user_id: 'US.reminder',
    biz_opaque_callback_data: sent[1].biz_opaque_callback_data, timestamp: timestamp(),
  }] });
  const status = await (await dashboardRequest()).json();
  assert.equal(status.invites[0].state, 'accepted');
  assert.equal(status.reminders[0].state, 'delivered');
  assert.equal(status.reminders[0].blocksRetry, true);
});

test('Reminders honour the shared send cap and sender opt-outs', withDb, async (context) => {
  const { sent, guestRsvp } = await setup(context);
  guestRsvp[guestId].manualInvitation = true;
  process.env.WHATSAPP_DASHBOARD_DAILY_LIMIT = '1';
  assert.equal((await dashboardRequest({ ...dashboardInvite(), messageType: 'reminder' })).status, 200);
  const invite = await dashboardRequest(dashboardInvite(otherGuestId), { id: otherWeddingId, token: 'other-owner' });
  assert.equal(invite.status, 409);
  assert.match((await invite.json()).error, /sending limit/);

  // Reconcile the reminder before STOP to exercise an identity learned only through a reminder.
  await eventRequest({ statuses: [{
    id: 'wamid-1', status: 'sent', recipient_id: phone, recipient_user_id: 'US.reminder',
    biz_opaque_callback_data: sent[0].biz_opaque_callback_data, timestamp: timestamp(),
  }] });
  await eventRequest({ messages: [{ ...message('reminder-stop', 'STOP'), from: undefined, from_user_id: 'US.reminder' }] });
  process.env.WHATSAPP_DASHBOARD_DAILY_LIMIT = '5';
  guestRsvp[otherGuestId].manualInvitation = true;
  const stopped = await dashboardRequest({ ...dashboardInvite(otherGuestId), messageType: 'reminder' },
    { id: otherWeddingId, token: 'other-owner' });
  assert.equal(stopped.status, 409);
  assert.match((await stopped.json()).error, /opted out/);
  assert.equal(sent.length, 1);
});

test('The shared dashboard cap applies to every enabled wedding', withDb, async (context) => {
  const { sent } = await setup(context);
  process.env.WHATSAPP_DASHBOARD_DAILY_LIMIT = '1';
  assert.equal((await dashboardRequest(dashboardInvite())).status, 200);
  await owner.query('delete from public.guests where id = $1', [guestId]);
  const blocked = await dashboardRequest(dashboardInvite(otherGuestId), { id: otherWeddingId, token: 'other-owner' });
  assert.equal(blocked.status, 409);
  const issue = await blocked.json();
  assert.match(issue.error, /sending limit/);
  assert.equal(issue.stopBatch, true);
  assert.equal(sent.length, 1);
});
