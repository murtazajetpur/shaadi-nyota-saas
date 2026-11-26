import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { Pool } from 'pg';
import sendEndpoint from '../api/whatsapp-test.js';
import webhookEndpoint from '../api/whatsapp-test-webhook.js';
import { readConfig } from '../server/whatsapp-test.js';

const operator = '6c7028a0-809b-4149-836e-7a29125f7612';
const dbPort = Number(process.env.WHATSAPP_TEST_LOCAL_PG_PORT);
const localDbRequired = { skip: !dbPort && 'Set WHATSAPP_TEST_LOCAL_PG_PORT for a disposable local Postgres cluster.' };
const localDb = { host: '127.0.0.1', port: dbPort, database: 'postgres', max: 1 };
const runQuery = Pool.prototype.query;
let owner;
let runner;
const testEnv = {
  VERCEL_ENV: 'preview',
  WHATSAPP_TEST_ENABLED: 'true',
  WHATSAPP_TEST_PHONE_NUMBER_ID: '10001',
  WHATSAPP_TEST_MESSAGING_ACCOUNT_ID: '10002',
  WHATSAPP_TEST_RECIPIENT: '+12025550123',
  WHATSAPP_TEST_OPERATOR_ID: operator,
  WHATSAPP_TEST_ACCESS_TOKEN: 'fake-provider-token',
  WHATSAPP_TEST_APP_SECRET: 'fake-signature-key',
  WHATSAPP_TEST_VERIFY_TOKEN: 'fake-verify-token',
  WHATSAPP_TEST_DB_POOLER_HOST: 'fake-region.pooler.supabase.com',
  WHATSAPP_TEST_DB_PASSWORD: 'fake-db-password',
  VITE_SUPABASE_URL: 'https://testproject.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'fake-anon-key',
};
const testEndpoint = 'https://preview.example/api/whatsapp-test';
const webhookUrl = 'https://preview.example/api/whatsapp-test-webhook';
const timestamp = () => String(Math.floor(Date.now() / 1000));

before(async () => {
  if (!dbPort) return;
  owner = new Pool({ ...localDb, user: 'wa_local_admin' });
  const migration = await readFile(new URL('../supabase/add_whatsapp_test.sql', import.meta.url), 'utf8');
  // Intentional fresh-fixture setup. An existing database aborts on the first CREATE ROLE.
  await owner.query(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create table public.guests (id integer);
    create table public.rsvp_responses (id integer);
    grant select on public.guests to public;
  `);
  await assert.rejects(owner.query(migration), /would have access to existing application data/);
  await owner.query('rollback; revoke select on public.guests from public;');
  await owner.query(migration);
  await owner.query(migration);
  await owner.query('alter role shaadi_whatsapp_test login');
  runner = new Pool({ ...localDb, user: 'shaadi_whatsapp_test' });
});

after(async () => {
  await Promise.all([owner?.end(), runner?.end()]);
});

function request(action, token = 'operator-token') {
  return new Request(testEndpoint, {
    method: action ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}` },
    body: action && JSON.stringify(action),
  });
}

function eventRequest(change, { validSignature = true, account = '10002', sender = '10001' } = {}) {
  const body = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ id: account, changes: [{ field: 'messages', value: { metadata: { phone_number_id: sender }, ...change } }] }],
  });
  const secret = validSignature ? testEnv.WHATSAPP_TEST_APP_SECRET : 'wrong-signature-key';
  const signature = 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');
  return new Request(webhookUrl, { method: 'POST', headers: { 'x-hub-signature-256': signature }, body });
}

function incoming(id, body, from = '12025550123') {
  return { id, from, from_user_id: 'US.sample', type: 'text', timestamp: timestamp(), text: { body } };
}

async function setup(context) {
  await owner.query('truncate shaadi_whatsapp_test.sends, shaadi_whatsapp_test.events');
  context.mock.method(Pool.prototype, 'query', (...args) => runQuery.apply(runner, args));
  const oldValues = Object.fromEntries(Object.keys(testEnv).map((key) => [key, process.env[key]]));
  Object.assign(process.env, testEnv);
  context.after(() => {
    for (const [key, value] of Object.entries(oldValues)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const messages = [];
  const provider = { unavailable: false };
  context.mock.method(globalThis, 'fetch', async (input, options = {}) => {
    const url = new URL(input);
    if (url.hostname === 'graph.facebook.com') {
      assert.equal(url.pathname, '/v27.0/10001/messages');
      messages.push(JSON.parse(options.body));
      if (provider.unavailable) return Response.json({ error: { code: 2 } }, { status: 503 });
      return Response.json({ messages: [{ id: `wamid-${messages.length}` }] });
    }
    assert.equal(url.hostname, 'testproject.supabase.co');
    const token = new Headers(options.headers).get('authorization');
    if (url.pathname === '/auth/v1/user') {
      return Response.json({ id: token === 'Bearer operator-token' ? operator : randomUUID() });
    }
    if (url.pathname.endsWith('/rpc/is_admin')) return Response.json(true);
    throw new Error(`Unexpected mocked fetch to ${url.origin}${url.pathname}`);
  });
  return { messages, provider };
}

test('Only a Preview with a managed Supabase pooler and restricted password enables the feature', () => {
  assert.equal(readConfig(testEnv).projectRef, 'testproject');
  assert.equal(readConfig({ ...testEnv, VERCEL_ENV: 'production' }), null);
  assert.equal(readConfig({ ...testEnv, WHATSAPP_TEST_DB_PASSWORD: '' }), null);
  assert.equal(readConfig({ ...testEnv, WHATSAPP_TEST_DB_POOLER_HOST: 'another.example' }), null);
});

test('The runner cannot read existing app rows or alter any test event; browser roles cannot read test data',
  localDbRequired, async () => {
    for (const table of ['public.guests', 'public.rsvp_responses']) {
      await assert.rejects(runner.query(`select * from ${table}`), { code: '42501' });
    }
    await assert.rejects(runner.query('delete from shaadi_whatsapp_test.sends'), { code: '42501' });
    await assert.rejects(runner.query("update shaadi_whatsapp_test.events set event = 'read'"), { code: '42501' });
    await assert.rejects(owner.query('set role authenticated; select * from shaadi_whatsapp_test.sends'), { code: '42501' });
  });

test('Preview handlers verify the test operator and accept only signed callbacks for this test sender', localDbRequired, async (context) => {
  const { messages } = await setup(context);
  const params = '?hub.mode=subscribe&hub.challenge=123&hub.verify_token=fake-verify-token';
  const challenge = await webhookEndpoint.fetch(new Request(webhookUrl + params));
  assert.equal(await challenge.text(), '123');
  assert.equal((await webhookEndpoint.fetch(new Request(webhookUrl + params + 'wrong'))).status, 403);
  assert.equal((await sendEndpoint.fetch(request(null, 'not-the-operator'))).status, 403);

  const reply = { messages: [incoming('m1', 'Hi')] };
  assert.equal((await webhookEndpoint.fetch(eventRequest(reply, { validSignature: false }))).status, 401);
  await webhookEndpoint.fetch(eventRequest(reply, { sender: 'different-number' }));
  await webhookEndpoint.fetch(eventRequest(reply, { account: 'different-account' }));
  const state = await (await sendEndpoint.fetch(request())).json();
  assert.equal(state.chatOpen, false);

  process.env.VERCEL_ENV = 'production';
  assert.equal((await sendEndpoint.fetch(request({ kind: 'welcome', requestId: randomUUID() }))).status, 404);
  assert.equal((await webhookEndpoint.fetch(new Request(webhookUrl + params))).status, 404);
  assert.equal(messages.length, 0);
});

test('One test recipient receives a sample after replying, delivery never regresses, and STOP blocks sends', localDbRequired, async (context) => {
  const { messages } = await setup(context);
  const invite = { kind: 'invite', requestId: randomUUID(), to: '+12025550199' };
  assert.equal((await sendEndpoint.fetch(request(invite))).status, 409);
  const welcome = { kind: 'welcome', requestId: randomUUID() };
  await sendEndpoint.fetch(request(welcome));
  await sendEndpoint.fetch(request(welcome));
  assert.deepEqual(messages.map(({ type }) => type), ['template']);

  await webhookEndpoint.fetch(eventRequest({ messages: [incoming('opt-1', 'Hi')] }));
  const sent = await (await sendEndpoint.fetch(request(invite))).json();
  assert.equal(sent.chatOpen, true);
  assert.equal(sent.messages.find(({ kind }) => kind === 'invite').state, 'accepted');
  assert.equal(messages[1].to, testEnv.WHATSAPP_TEST_RECIPIENT);
  assert.match(messages[1].text.body, /shaadinyota\.com\/templates\/classic-envelope/);
  const earlierReply = { ...incoming('before-invite', 'Earlier reply'), timestamp: String(Number(timestamp()) - 60) };
  await webhookEndpoint.fetch(eventRequest({ messages: [earlierReply] }));
  assert.equal(messages.length, 2);

  const status = (state) => ({ id: 'wamid-2', status: state, recipient_id: '12025550123',
    recipient_user_id: 'US.sample', timestamp: timestamp() });
  await webhookEndpoint.fetch(eventRequest({ statuses: [status('delivered')] }));
  await webhookEndpoint.fetch(eventRequest({ statuses: [status('sent'), status('delivered')] }));
  const delivered = await (await sendEndpoint.fetch(request())).json();
  assert.equal(delivered.messages.find(({ kind }) => kind === 'invite').state, 'delivered');

  const inbound = eventRequest({ messages: [incoming('opt-2', 'Thanks')] });
  const retry = inbound.clone();
  await webhookEndpoint.fetch(inbound);
  await webhookEndpoint.fetch(retry);
  assert.equal(messages.length, 3);
  await webhookEndpoint.fetch(eventRequest({ messages: [incoming('opt-3', 'STOP', '12025550100')] }));
  assert.equal((await (await sendEndpoint.fetch(request())).json()).optedOut, false);
  await webhookEndpoint.fetch(eventRequest({
    messages: [{ ...incoming('opt-4', 'STOP'), from: undefined }],
  }));
  const stopped = await (await sendEndpoint.fetch(request())).json();
  assert.equal(stopped.optedOut, true);
  assert.equal((await sendEndpoint.fetch(request({ kind: 'welcome', requestId: randomUUID() }))).status, 409);
  assert.equal(messages.length, 3);
});

test('An ambiguous provider failure is recorded without an automatic retry', localDbRequired, async (context) => {
  const { messages, provider } = await setup(context);
  provider.unavailable = true;
  const welcome = { kind: 'welcome', requestId: randomUUID() };
  const response = await (await sendEndpoint.fetch(request(welcome))).json();
  assert.equal(response.messages[0].state, 'unconfirmed');
  await sendEndpoint.fetch(request(welcome));
  assert.equal(messages.length, 1);
});
