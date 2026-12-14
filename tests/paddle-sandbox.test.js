import { createHmac, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';

import {
  createPaddleSandboxLedger, hasValidPaddleSignature, makePaddleSandboxHandler,
  makePaddleSandboxWebhook, readPaddleSandboxConfig, readPaddleSandboxWebhookSecret,
} from '../server/paddle-sandbox.js';

const priceId = 'pri_01m9r71d6rbc80azrwt293nn20';
const makeTransactionId = () => 'txn_' + randomUUID().replaceAll('-', '').slice(0, 26);
const credentials = {
  PADDLE_SANDBOX_ENABLED: 'true',
  PADDLE_SANDBOX_API_KEY: 'pdl_sdbx_example',
  PADDLE_SANDBOX_CLIENT_TOKEN: 'test_example',
  PADDLE_SANDBOX_PRICE_ID: priceId,
  PADDLE_SANDBOX_DATABASE_URL: 'postgresql://localhost/preview',
  PADDLE_SANDBOX_WEBHOOK_SECRET: 'sandbox_test_webhook',
  VITE_SUPABASE_URL: 'https://example.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'test-public-key',
};
const config = readPaddleSandboxConfig({ ...credentials, VERCEL_ENV: 'development' });
const signature = (timestamp, body) => createHmac('sha256', config.webhookSecret)
  .update(timestamp + ':').update(body).digest('hex');

test('Paddle is unavailable in production and with live credentials', () => {
  assert.equal(readPaddleSandboxConfig({ ...credentials, VERCEL_ENV: 'production' }), null);
  assert.equal(readPaddleSandboxConfig({ ...credentials, VERCEL_ENV: 'preview', PADDLE_SANDBOX_API_KEY: 'pdl_live_apikey_test' }), null);
  assert.equal(readPaddleSandboxConfig({ ...credentials, VERCEL_ENV: 'preview', PADDLE_SANDBOX_CLIENT_TOKEN: 'live_test' }), null);
  assert.equal(readPaddleSandboxConfig({ ...credentials, VERCEL_ENV: 'preview', PADDLE_SANDBOX_WEBHOOK_SECRET: '' }), null);
  assert.ok(config);
});

test('Webhook signatures are checked against raw bytes and a current timestamp', () => {
  const now = 1797000000000;
  const timestamp = now / 1000;
  const body = Buffer.from('{"test": true}');
  const header = 'ts=' + timestamp + ';h1=' + signature(timestamp, body);
  assert.equal(hasValidPaddleSignature(body, header, config.webhookSecret, now), true);
  assert.equal(hasValidPaddleSignature(Buffer.from('{"test":true}'), header, config.webhookSecret, now), false);
  assert.equal(hasValidPaddleSignature(body, header, config.webhookSecret, now + 6000), false);
});

test('Preview verifies a Paddle delivery without enabling checkout or storing a receipt', async () => {
  const previewEnv = { VERCEL_ENV: 'preview', PADDLE_SANDBOX_WEBHOOK_SECRET: config.webhookSecret };
  const webhook = makePaddleSandboxWebhook({
    getWebhookSecret: () => readPaddleSandboxWebhookSecret(previewEnv),
    getConfig: () => readPaddleSandboxConfig(previewEnv),
    getLedger: () => { throw new Error('Receipt storage should not be used'); },
  });
  const deliver = (customData, signed = true) => {
    const body = JSON.stringify({
      event_type: 'transaction.completed',
      data: { id: makeTransactionId(), custom_data: customData },
    });
    const timestamp = Math.floor(Date.now() / 1000);
    return webhook(new Request('https://example.vercel.app/api/paddle-sandbox-webhook', {
      method: 'POST',
      body,
      headers: { 'paddle-signature': signed ? 'ts=' + timestamp + ';h1=' + signature(timestamp, body) : 'invalid' },
    }));
  };

  assert.equal(readPaddleSandboxWebhookSecret({ ...previewEnv, VERCEL_ENV: 'production' }), undefined);
  assert.equal((await deliver({}, false)).status, 403);
  const testDelivery = await deliver({ sample: 'Paddle simulator' });
  assert.equal(testDelivery.status, 200);
  assert.deepEqual(await testDelivery.json(), { received: true });
  const appPayment = await deliver({ source: 'shaadi-nyota-preview', wedding_id: randomUUID() });
  assert.equal(appPayment.status, 503);
});

const databaseUrl = process.env.PADDLE_SANDBOX_TEST_DATABASE_URL;
test('A sandbox UPI payment persists only against its own draft and retries are safe', {
  skip: !databaseUrl && 'Set PADDLE_SANDBOX_TEST_DATABASE_URL to the local sandbox receipt database.',
}, async (t) => {
  const db = new pg.Pool({ connectionString: databaseUrl });
  const weddingId = randomUUID();
  const secondWeddingId = randomUUID();
  const price = { id: priceId, status: 'active', billing_cycle: null, unit_price: { currency_code: 'INR', amount: '1000000' } };
  const ledger = createPaddleSandboxLedger(db);
  const testTransactionId = makeTransactionId();
  let transaction;
  let created = 0;
  let status = 'draft';
  let realPaymentStatus = 'unpaid';
  const deps = { getConfig: () => config, getLedger: () => ledger };
  const handle = makePaddleSandboxHandler({
    ...deps,
    getAccess: (request, _config, id) => request.headers.get('authorization') === 'Bearer fixture'
      ? { operatorId: 'couple', wedding: { id, owner_id: 'couple', status, payment_status: realPaymentStatus, package_type: 'rsvp' } }
      : null,
    getAdminAccess: (request) => request.headers.get('authorization') === 'Bearer fixture-admin',
    paddle: async (_config, path, body) => {
      if (path === '/prices/' + priceId) return price;
      if (path === '/transactions') {
        created++;
        assert.deepEqual(body.items, [{ price_id: priceId, quantity: 1 }]);
        assert.equal(body.currency_code, 'INR');
        transaction = {
          id: created === 1 ? testTransactionId : makeTransactionId(), status: 'draft', currency_code: 'INR',
          collection_mode: 'automatic', items: [{ price, quantity: 1 }], custom_data: body.custom_data,
          details: { totals: { total: '1000000' } },
          payments: [{ status: 'captured', method_details: { type: 'upi' } }],
        };
        return transaction;
      }
      assert.equal(path, '/transactions/' + transaction.id);
      return transaction;
    },
  });
  const webhook = makePaddleSandboxWebhook(deps);
  const request = (method = 'GET', id = weddingId, authorized = true) => handle(new Request(
    'http://localhost/api/paddle-sandbox?weddingId=' + id,
    { method, headers: authorized ? { authorization: 'Bearer fixture' } : {} },
  ));
  const adminList = (authorized = true, method = 'GET') => handle(new Request(
    'http://localhost/api/paddle-sandbox?view=verified',
    { method, headers: { authorization: authorized ? 'Bearer fixture-admin' : 'Bearer fixture' } },
  ));
  const openLink = (id = testTransactionId, token = 'fixture', method = 'GET') => handle(new Request(
    'http://localhost/api/paddle-sandbox?transactionId=' + id,
    { method, headers: token ? { authorization: 'Bearer ' + token } : {} },
  ));
  const lookupReceipt = async (id) => (await (await adminList()).json()).receipts.find((entry) => entry.weddingId === id);
  const notify = (data, signed = true) => {
    const body = JSON.stringify({ event_type: 'transaction.completed', data });
    const timestamp = Math.floor(Date.now() / 1000);
    return webhook(new Request('http://localhost/api/paddle-sandbox-webhook', {
      method: 'POST', body,
      headers: { 'paddle-signature': signed ? 'ts=' + timestamp + ';h1=' + signature(timestamp, body) : 'bad' },
    }));
  };
  t.after(async () => {
    await db.query('delete from shaadi_paddle_sandbox.payments where wedding_id in ($1, $2)', [weddingId, secondWeddingId]);
    await db.end();
  });

  assert.equal((await openLink()).status, 404);
  assert.equal((await openLink('not-a-transaction')).status, 404);
  assert.equal((await openLink(undefined, 'fixture', 'POST')).status, 405);
  assert.equal((await adminList(false)).status, 403);
  assert.equal((await adminList(true, 'POST')).status, 405);
  assert.equal((await request('POST', weddingId, false)).status, 403);
  realPaymentStatus = 'paid';
  assert.equal((await (await request()).json()).state, 'ineligible');
  realPaymentStatus = 'unpaid';
  status = 'published';
  assert.equal((await (await request()).json()).state, 'ineligible');
  status = 'draft';

  for (const pendingStatus of ['manual_pending', 'ref_pending']) {
    realPaymentStatus = pendingStatus;
    assert.equal((await (await request()).json()).state, 'available');
  }
  realPaymentStatus = 'manual_pending';
  const openings = await Promise.all([request('POST'), request('POST')]);
  const states = await Promise.all(openings.map((response) => response.json()));
  assert.equal(created, 1);
  assert.ok(states.some((state) => state.transactionId === testTransactionId && state.clientToken === config.clientToken));
  assert.equal((await (await request()).json()).state, 'open');
  assert.equal((await (await request('POST')).json()).transactionId, testTransactionId);
  assert.equal(created, 1);

  assert.deepEqual(await (await openLink()).json(), {
    state: 'open', dashboardPath: '/dashboard', clientToken: config.clientToken,
  });
  assert.equal((await openLink(undefined, '')).status, 404);
  assert.equal((await openLink(undefined, 'other-account')).status, 404);
  assert.equal((await openLink(makeTransactionId())).status, 404);

  transaction.status = 'completed';
  assert.deepEqual(await (await openLink()).json(), { state: 'pending', dashboardPath: '/dashboard' });
  assert.equal((await ledger.find(weddingId)).completed_at, null);
  assert.equal((await notify(transaction, false)).status, 403);
  assert.equal((await notify({ ...transaction, custom_data: { ...transaction.custom_data, wedding_id: secondWeddingId } })).status, 200);
  assert.equal((await notify({ ...transaction, details: { totals: { total: '999999' } } })).status, 200);
  assert.equal((await notify({ ...transaction, payments: [{ status: 'captured', method_details: { type: 'card' } }] })).status, 200);
  assert.equal((await ledger.find(weddingId)).completed_at, null);
  assert.equal(await lookupReceipt(weddingId), undefined);
  assert.equal((await notify(transaction)).status, 200);
  const row = await ledger.find(weddingId);
  assert.ok(row.completed_at);
  assert.deepEqual(await (await openLink()).json(), { state: 'verified', dashboardPath: '/dashboard' });
  assert.equal((await notify(transaction)).status, 200);
  assert.deepEqual((await ledger.find(weddingId)).completed_at, row.completed_at);
  assert.deepEqual(await lookupReceipt(weddingId), { weddingId, packageType: 'rsvp' });
  assert.deepEqual(await (await request('POST')).json(), { state: 'verified' });
  assert.equal(created, 1);

  assert.equal((await (await request()).json()).state, 'verified');
  assert.equal((await (await request('GET', secondWeddingId)).json()).state, 'available');
  // Localhost can reconcile the same authenticated Paddle result without a public webhook.
  const second = await (await request('POST', secondWeddingId)).json();
  assert.equal(second.state, 'open');
  assert.notEqual(second.transactionId, testTransactionId);
  transaction.status = 'completed';
  assert.equal((await (await request('GET', secondWeddingId)).json()).state, 'verified');
  assert.ok((await ledger.find(secondWeddingId)).completed_at);
  assert.equal(realPaymentStatus, 'manual_pending');
});
