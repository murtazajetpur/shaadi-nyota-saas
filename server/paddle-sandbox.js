import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import pg from 'pg';
import { getWeddingAccess } from './whatsapp-dashboard.js';
import { getRequestAuth, json, uuidPattern } from './whatsapp-pilot.js';

const sandboxApi = 'https://sandbox-api.paddle.com';
const pricePattern = /^pri_[a-z0-9]{26}$/;
const transactionPattern = /^txn_[a-z0-9]{26}$/;
const amountMinor = '1000000';
const currency = 'INR';
const source = 'shaadi-nyota-preview';
let pool;

function isSandboxEnvironment(env) {
  return ['development', 'preview'].includes(env.VERCEL_ENV);
}

export function readPaddleSandboxWebhookSecret(env) {
  return isSandboxEnvironment(env) ? env.PADDLE_SANDBOX_WEBHOOK_SECRET : undefined;
}

export function readPaddleSandboxConfig(env) {
  const { VERCEL_ENV, PADDLE_SANDBOX_ENABLED, PADDLE_SANDBOX_API_KEY: apiKey,
    PADDLE_SANDBOX_CLIENT_TOKEN: clientToken, PADDLE_SANDBOX_PRICE_ID: priceId,
    PADDLE_SANDBOX_DATABASE_URL: databaseUrl, PADDLE_SANDBOX_WEBHOOK_SECRET: webhookSecret,
    VITE_SUPABASE_URL: supabaseUrl, VITE_SUPABASE_ANON_KEY: anonKey } = env;
  if (!isSandboxEnvironment(env) || PADDLE_SANDBOX_ENABLED !== 'true'
    || !apiKey?.startsWith('pdl_sdbx_') || !clientToken?.startsWith('test_') || !pricePattern.test(priceId ?? '')
    || !databaseUrl || !supabaseUrl || !anonKey || (VERCEL_ENV === 'preview' && !webhookSecret)) return null;
  return { apiKey, clientToken, priceId, databaseUrl, webhookSecret, supabaseUrl, anonKey };
}

const paymentStore = (config) => {
  pool ??= new pg.Pool({ connectionString: config.databaseUrl, max: 2, connectionTimeoutMillis: 5000,
    query_timeout: 5000, allowExitOnIdle: true });
  return pool;
};

export function createPaddleSandboxLedger(db) {
  return {
    async find(weddingId) {
      const { rows } = await db.query('select * from shaadi_paddle_sandbox.payments where wedding_id = $1', [weddingId]);
      return rows[0];
    },
    async findTransaction(transactionId) {
      const { rows } = await db.query('select * from shaadi_paddle_sandbox.payments where transaction_id = $1', [transactionId]);
      return rows[0];
    },
    async listVerified() {
      const { rows } = await db.query(
        'select wedding_id as "weddingId", package_type as "packageType" from shaadi_paddle_sandbox.payments where completed_at is not null',
      );
      return rows;
    },
    async reserve(weddingId, requestId, packageType, priceId) {
      const { rowCount } = await db.query(
        'insert into shaadi_paddle_sandbox.payments (wedding_id, request_id, package_type, price_id) values ($1, $2, $3, $4) on conflict (wedding_id) do nothing',
        [weddingId, requestId, packageType, priceId],
      );
      return rowCount === 1;
    },
    async attach(weddingId, requestId, transactionId) {
      await db.query(
        'update shaadi_paddle_sandbox.payments set transaction_id = $3 where wedding_id = $1 and request_id = $2 and transaction_id is null',
        [weddingId, requestId, transactionId],
      );
    },
    async removeReservation(weddingId, requestId) {
      await db.query(
        'delete from shaadi_paddle_sandbox.payments where wedding_id = $1 and request_id = $2 and transaction_id is null',
        [weddingId, requestId],
      );
    },
    async retireCancelled(weddingId, requestId, transactionId) {
      await db.query(
        'delete from shaadi_paddle_sandbox.payments where wedding_id = $1 and request_id = $2 and transaction_id = $3 and completed_at is null',
        [weddingId, requestId, transactionId],
      );
    },
    async recordCompleted(weddingId, requestId, transactionId) {
      const { rowCount } = await db.query(
        'update shaadi_paddle_sandbox.payments set completed_at = now() where wedding_id = $1 and request_id = $2 and transaction_id = $3 and completed_at is null',
        [weddingId, requestId, transactionId],
      );
      return rowCount === 1;
    },
  };
}

class PaddleRequestError extends Error {
  constructor(status) {
    super('Paddle sandbox API request failed');
    this.status = status;
  }
}

async function paddleRequest(config, path, body) {
  const response = await fetch(sandboxApi + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + config.apiKey, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(8000),
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new PaddleRequestError(response.status);
  return (await response.json()).data;
}

function isCompletedPayment(payment, row) {
  return payment?.id === row.transaction_id
    && payment.status === 'completed' && payment.collection_mode === 'automatic'
    && payment.currency_code === currency
    && !payment.subscription_id && !payment.discount_id
    && payment.custom_data?.source === source
    && payment.custom_data?.wedding_id === row.wedding_id
    && payment.custom_data?.request_id === row.request_id
    && payment.items?.length === 1 && payment.items[0]?.quantity === 1
    && payment.items[0]?.price?.id === row.price_id
    && payment.items[0]?.price?.billing_cycle === null
    && payment.details?.totals?.total === amountMinor
    && Array.isArray(payment.payments)
    && payment.payments.some((attempt) => attempt.status === 'captured' && attempt.method_details?.type === 'upi');
}

function isSandboxDraft(wedding) {
  return wedding.status === 'draft' && ['unpaid', 'manual_pending', 'ref_pending'].includes(wedding.payment_status);
}

function canResumePayment(payment) {
  return ['draft', 'ready', 'past_due'].includes(payment?.status);
}

function paymentView(row, transactionId) {
  if (row?.completed_at) return { state: 'verified' };
  if (transactionId) return { state: 'open', transactionId };
  return { state: row ? 'pending' : 'available' };
}

async function canReadSandboxReceipts(request, config) {
  const auth = getRequestAuth(request, config);
  if (!auth) return false;
  const { data, error } = await auth.client.rpc('is_admin');
  return !error && data === true;
}

export function makePaddleSandboxHandler({
  getConfig = () => readPaddleSandboxConfig(process.env),
  getLedger = (config) => createPaddleSandboxLedger(paymentStore(config)),
  getAccess = getWeddingAccess,
  getAdminAccess = canReadSandboxReceipts,
  paddle = paddleRequest,
} = {}) {
  return async (request) => {
    const config = getConfig();
    const query = new URL(request.url).searchParams;
    const weddingId = query.get('weddingId')?.toLowerCase();
    if (query.has('transactionId')) {
      if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
      const transactionId = query.get('transactionId');
      const unavailable = () => json({ error: 'Sandbox payment link is unavailable.' }, 404);
      if (!config || !transactionPattern.test(transactionId ?? '') || !request.headers.has('authorization')) {
        return unavailable();
      }
      try {
        const row = await getLedger(config).findTransaction(transactionId);
        const access = row && await getAccess(request, config, row.wedding_id);
        if (!access) return unavailable();
        const { wedding, operatorId } = access;
        const dashboardPath = wedding.owner_id === operatorId ? '/dashboard' : '/admin/weddings/' + row.wedding_id;
        if (!isSandboxDraft(wedding) || wedding.package_type !== row.package_type) {
          return json({ state: 'ineligible', dashboardPath });
        }
        if (row.completed_at) return json({ state: 'verified', dashboardPath });
        const payment = await paddle(config, '/transactions/' + transactionId);
        if (payment?.status === 'canceled') return json({ state: 'ineligible', dashboardPath });
        if (!canResumePayment(payment)) return json({ state: 'pending', dashboardPath });
        return json({ state: 'open', dashboardPath, clientToken: config.clientToken });
      } catch (error) {
        if (error instanceof PaddleRequestError && error.status === 404) return unavailable();
        console.error('Sandbox payment link lookup failed:', error instanceof Error ? error.name : 'unknown');
        return json({ error: 'Could not open the sandbox payment link.' }, 503);
      }
    }
    if (query.get('view') === 'verified') {
      if (!config) return json({ error: 'Sandbox checkout is unavailable.' }, 404);
      if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
      try {
        if (!await getAdminAccess(request, config)) return json({ error: 'Admin access is required.' }, 403);
        return json({ receipts: await getLedger(config).listVerified() });
      } catch (error) {
        console.error('Paddle sandbox receipt lookup failed:', error instanceof Error ? error.name : 'unknown');
        return json({ error: 'Could not read sandbox receipts.' }, 503);
      }
    }
    if (!config || !uuidPattern.test(weddingId ?? '')) return json({ error: 'Sandbox checkout is unavailable.' }, 404);
    if (request.method !== 'GET' && request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

    try {
      const access = await getAccess(request, config, weddingId);
      if (!access) return json({ error: 'Wedding dashboard access is required.' }, 403);
      const { wedding } = access;
      if (!isSandboxDraft(wedding)) {
        return json({ state: 'ineligible' });
      }

      const ledger = getLedger(config);
      let row = await ledger.find(weddingId);
      if (row && row.package_type !== wedding.package_type) {
        return json({ error: 'This draft’s plan changed after checkout was created. Use a fresh draft for another test.' }, 409);
      }
      if (row?.completed_at) return json(paymentView(row));

      if (row?.transaction_id) {
        const payment = await paddle(config, '/transactions/' + row.transaction_id);
        if (payment?.status === 'completed') {
          if (!isCompletedPayment(payment, row)) {
            return json({ error: 'Paddle completed the checkout with different details. Verify the INR price and that the ₹10,000 total includes any tax.' }, 409);
          }
          await ledger.recordCompleted(weddingId, row.request_id, row.transaction_id);
          return json({ state: 'verified' });
        }
        if (payment?.status === 'canceled') {
          await ledger.retireCancelled(weddingId, row.request_id, row.transaction_id);
          row = await ledger.find(weddingId);
        } else {
          // A Paddle transaction may be paid while its completion event is still being processed.
          const canResume = canResumePayment(payment);
          return json({
            ...paymentView(row, canResume ? row.transaction_id : undefined),
            ...(canResume && request.method === 'POST' ? { clientToken: config.clientToken } : {}),
          });
        }
      }

      if (request.method === 'GET' || row) return json(paymentView(row));

      const price = await paddle(config, '/prices/' + config.priceId);
      if (price?.id !== config.priceId || price.status !== 'active' || price.billing_cycle !== null
        || price.unit_price?.currency_code !== currency || price.unit_price?.amount !== amountMinor) {
        return json({ error: 'The sandbox price must be active, one-time, and ₹10,000 INR.' }, 409);
      }

      const requestId = randomUUID();
      if (!await ledger.reserve(weddingId, requestId, wedding.package_type, config.priceId)) {
        return json(paymentView(await ledger.find(weddingId)));
      }
      try {
        const transaction = await paddle(config, '/transactions', {
          collection_mode: 'automatic',
          currency_code: currency,
          items: [{ price_id: config.priceId, quantity: 1 }],
          custom_data: { source, wedding_id: weddingId, request_id: requestId },
        });
        if (!transactionPattern.test(transaction?.id ?? '')) throw new Error('Missing sandbox transaction ID');
        await ledger.attach(weddingId, requestId, transaction.id);
        return json({ state: 'open', transactionId: transaction.id, clientToken: config.clientToken });
      } catch (error) {
        if (error instanceof PaddleRequestError && [400, 401, 403, 404, 422, 429].includes(error.status)) {
          await ledger.removeReservation(weddingId, requestId);
        }
        throw error;
      }
    } catch (error) {
      console.error('Paddle sandbox checkout failed:', error instanceof Error ? error.name : 'unknown');
      return json({ error: 'Could not check the sandbox payment. Refresh its status before trying again.' }, 503);
    }
  };
}

export function hasValidPaddleSignature(body, header, secret, now = Date.now()) {
  const parts = header?.split(';').map((part) => part.trim()) ?? [];
  const times = parts.filter((part) => /^ts=\d+$/.test(part));
  if (times.length !== 1) return false;
  const timestamp = times[0].slice(3);
  if (Math.abs(now / 1000 - Number(timestamp)) > 5) return false;
  const digest = createHmac('sha256', secret).update(timestamp + ':').update(body).digest();
  return parts.some((part) => /^h1=[a-f0-9]{64}$/i.test(part)
    && timingSafeEqual(digest, Buffer.from(part.slice(3), 'hex')));
}

export function makePaddleSandboxWebhook({
  getConfig = () => readPaddleSandboxConfig(process.env),
  getWebhookSecret = () => getConfig()?.webhookSecret,
  getLedger = (config) => createPaddleSandboxLedger(paymentStore(config)),
} = {}) {
  return async (request) => {
    const secret = getWebhookSecret();
    if (!secret) return json({ error: 'Sandbox webhook is unavailable.' }, 404);
    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    const body = Buffer.from(await request.arrayBuffer());
    if (!hasValidPaddleSignature(body, request.headers.get('paddle-signature'), secret)) {
      return json({ error: 'Invalid webhook signature.' }, 403);
    }
    let event;
    try {
      event = JSON.parse(body.toString('utf8'));
    } catch {
      return json({ error: 'Invalid webhook body.' }, 400);
    }

    const payment = event?.data;
    const weddingId = payment?.custom_data?.wedding_id;
    if (event?.event_type !== 'transaction.completed' || payment?.custom_data?.source !== source
      || !uuidPattern.test(weddingId ?? '') || !transactionPattern.test(payment?.id ?? '')) {
      return json({ received: true });
    }

    const config = getConfig();
    if (!config) return json({ error: 'Sandbox receipt storage is unavailable.' }, 503);
    try {
      const ledger = getLedger(config);
      const row = await ledger.find(weddingId);
      if (row && row.request_id === payment.custom_data.request_id) {
        // Never attach an unknown checkout from a notification.
        if (!row.transaction_id) return json({ error: 'Sandbox transaction is still being recorded.' }, 503);
        if (isCompletedPayment(payment, row)) await ledger.recordCompleted(weddingId, row.request_id, row.transaction_id);
      }
      return json({ received: true });
    } catch (error) {
      console.error('Paddle sandbox webhook failed:', error instanceof Error ? error.name : 'unknown');
      return json({ error: 'Could not record the sandbox payment.' }, 503);
    }
  };
}
