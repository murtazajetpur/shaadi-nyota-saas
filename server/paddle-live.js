import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Pool } from 'pg';
import { getWeddingAccess } from './whatsapp-dashboard.js';
import { json, uuidPattern } from './whatsapp-pilot.js';
import marketPrices from '../src/data/paddleMarketPrices.json' with { type: 'json' };
import { indiaPaddlePrices, internationalPaddlePrices, marketForRequest } from './paddle-market.js';

const apiBase = 'https://api.paddle.com';
const checkoutUrl = 'https://www.shaadinyota.com/checkout';
const source = 'shaadi-nyota-live-v1';
const pricePattern = /^pri_[a-z0-9]{26}$/;
const transactionPattern = /^txn_[a-z0-9]{26}$/;
const eventPattern = /^evt_[a-z0-9]{26}$/;
const adjustmentPattern = /^adj_[a-z0-9]{26}$/;
const discountPattern = /^dsc_[a-z0-9]{26}$/;
const purposes = ['purchase', 'upgrade'];
const currentStates = ['reserved', 'open', 'processing', 'completed', 'review'];
const recoverableStates = ['open', 'processing'];
const paymentEvents = new Set(['transaction.created', 'transaction.paid', 'transaction.completed', 'transaction.canceled', 'transaction.payment_failed']);
const adjustmentEvents = new Set(['adjustment.created', 'adjustment.updated']);
const catalogAmounts = marketPrices.INR;
let pool;

function readDatabaseConfig(env) {
  if (env.VERCEL_ENV !== 'production') return null;
  const supabaseUrl = env.VITE_SUPABASE_URL;
  const projectRef = supabaseUrl?.match(/^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/)?.[1];
  const anonKey = env.VITE_SUPABASE_ANON_KEY;
  const dbHost = env.PADDLE_LIVE_DB_POOLER_HOST || env.WHATSAPP_PILOT_DB_POOLER_HOST;
  const dbCa = env.PADDLE_LIVE_DB_CA_PEM || env.WHATSAPP_PILOT_DB_CA_PEM;
  const dbPassword = env.PADDLE_LIVE_DB_PASSWORD;
  if (!projectRef || !anonKey || !dbPassword || !dbCa || !/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(dbHost ?? '')) return null;
  return { supabaseUrl, projectRef, anonKey, dbHost, dbCa, dbPassword };
}

export function readLiveWebhookConfig(env) {
  const database = readDatabaseConfig(env);
  if (!database || !env.PADDLE_LIVE_WEBHOOK_SECRET) return null;
  const apiKey = /^pdl_live_/.test(env.PADDLE_LIVE_API_KEY ?? '') ? env.PADDLE_LIVE_API_KEY : undefined;
  return { ...database, apiKey, webhookSecret: env.PADDLE_LIVE_WEBHOOK_SECRET };
}

export function readLiveCheckoutConfig(env) {
  const config = readLiveWebhookConfig(env);
  const allowed = (env.PADDLE_LIVE_TEST_WEDDING_IDS ?? '').split(',').map(id => id.trim().toLowerCase()).filter(Boolean);
  const prices = indiaPaddlePrices(env);
  const clientToken = env.PADDLE_LIVE_CLIENT_TOKEN;
  const zeroCost = env.PADDLE_LIVE_TEST_ZERO_COST ?? 'true';
  const publicEnabled = env.PADDLE_LIVE_PUBLIC_ENABLED === 'true';
  const promoCode = env.PADDLE_LIVE_PROMO_CODE?.trim().toUpperCase();
  const promoId = env.PADDLE_LIVE_PROMO_DISCOUNT_ID;
  const promoAmount = Number(env.PADDLE_LIVE_PROMO_AMOUNT_MINOR ?? '200000');
  const promoPercentSetting = env.PADDLE_LIVE_PROMO_PERCENT
    ?? (['SHAADI2000', 'SHADI2000'].includes(promoCode) ? '40' : undefined);
  const promoPercent = Number(promoPercentSetting);
  const percentagePromo = Number.isInteger(promoPercent) && promoPercent > 0 && promoPercent < 100;
  const proDiscount = promoPercentSetting === undefined ? promoAmount : catalogAmounts.rsvp * promoPercent / 100;
  const promoLimit = Number(env.PADDLE_LIVE_PROMO_MAX_USES ?? '20');
  const promo = promoCode && promoCode.length <= 32 && discountPattern.test(promoId ?? '')
    && (promoPercentSetting === undefined || percentagePromo)
    && Number.isSafeInteger(proDiscount) && proDiscount > 0 && proDiscount < catalogAmounts.rsvp
    && Number.isSafeInteger(promoLimit) && promoLimit > 0 && promoLimit <= 2147483647
    ? { code: promoCode, id: promoId, total: catalogAmounts.rsvp - proDiscount, limit: promoLimit } : null;
  const upgradePromoWeddingId = env.PADDLE_LIVE_UPGRADE_PROMO_TEST_WEDDING_ID?.trim().toLowerCase();
  const upgradePromo = promo && percentagePromo
    ? { ...promo, testWeddingId: uuidPattern.test(upgradePromoWeddingId ?? '') ? upgradePromoWeddingId : null,
      total: catalogAmounts.upgrade * (100 - promoPercent) / 100 } : null;
  const promoWeddings = [env.PADDLE_LIVE_PROMO_TEST_WEDDING_ID, env.PADDLE_LIVE_PROMO_TEST_WEDDING_IDS]
    .filter(Boolean).join(',').split(',').map(id => id.trim().toLowerCase()).filter(Boolean);
  const validPromoWeddings = promoWeddings.every(id => uuidPattern.test(id)) ? promoWeddings : [];
  allowed.push(...validPromoWeddings);
  const upiWeddingId = env.PADDLE_LIVE_UPI_TEST_WEDDING_ID?.trim().toLowerCase();
  const upiDiscountId = env.PADDLE_LIVE_UPI_TEST_DISCOUNT_ID?.trim();
  // Only a previously allowlisted wedding may use this single-redemption test.
  const upiTest = allowed.includes(upiWeddingId) && uuidPattern.test(upiWeddingId ?? '')
    && discountPattern.test(upiDiscountId ?? '') && upiDiscountId !== promoId
    && promoCode !== 'UPITEST60'
    ? { weddingId: upiWeddingId, code: 'UPITEST60', id: upiDiscountId, total: 6000, limit: 1 }
    : null;
  const usdTestWeddingId = env.PADDLE_LIVE_USD_TEST_WEDDING_ID?.trim().toLowerCase();
  const usdTestDiscountId = env.PADDLE_LIVE_USD_TEST_DISCOUNT_ID?.trim();
  const usdCardTest = uuidPattern.test(usdTestWeddingId ?? '') && discountPattern.test(usdTestDiscountId ?? '')
    && usdTestDiscountId !== promoId && usdTestDiscountId !== upiDiscountId && promoCode !== 'USDTEST70'
    ? { weddingId: usdTestWeddingId, code: 'USDTEST70', id: usdTestDiscountId, total: 70, limit: 1 }
    : null;
  if (!config?.apiKey || env.PADDLE_LIVE_ENABLED !== 'true' || !clientToken?.startsWith('live_')
    || (!publicEnabled && !allowed.length) || allowed.some(id => !uuidPattern.test(id))
    || !Object.values(prices).every(id => pricePattern.test(id ?? '')) || new Set(Object.values(prices)).size !== 3
    || !['true', 'false'].includes(zeroCost)) return null;
  return { ...config, clientToken, prices, internationalPrices: internationalPaddlePrices(env, prices),
    promoPercent: percentagePromo ? promoPercent : null, weddingIds: new Set(allowed), publicEnabled, publicPromo: promo, zeroCost: zeroCost === 'true', promo: zeroCost === 'false' ? promo : null,
    promoTest: validPromoWeddings.length ? { weddingIds: new Set(validPromoWeddings), ...promo } : null, upiTest, usdCardTest, upgradePromo };
}

export function connectLiveLedger(config) {
  if (!pool) {
    pool = new Pool({
      host: config.dbHost, port: 6543, database: 'postgres',
      user: 'shaadi_paddle_live.' + config.projectRef, password: config.dbPassword,
      ssl: { rejectUnauthorized: true, ca: config.dbCa },
      max: 2, connectionTimeoutMillis: 4500, query_timeout: 4500, allowExitOnIdle: true,
    });
    pool.on('error', () => console.error('Paddle live payment database connection closed.'));
  }
  return createLiveLedger(pool);
}

export function createLiveLedger(db) {
  return {
    async list(weddingId) {
      const { rows } = await db.query('select * from shaadi_paddle_live.payments where wedding_id=$1 order by created_at desc', [weddingId]);
      return rows;
    },
    async findRequest(requestId) {
      const { rows } = await db.query('select * from shaadi_paddle_live.payments where request_id=$1', [requestId]);
      return rows[0];
    },
    async findTransaction(transactionId) {
      const { rows } = await db.query('select * from shaadi_paddle_live.payments where transaction_id=$1', [transactionId]);
      return rows[0];
    },
    async adjustments(weddingId) {
      const { rows } = await db.query(
        'select a.transaction_id,a.action,a.status,a.adjustment_type,a.total_minor,a.currency_code,a.occurred_at from shaadi_paddle_live.adjustments a join shaadi_paddle_live.payments p on p.transaction_id=a.transaction_id where p.wedding_id=$1 order by a.occurred_at desc',
        [weddingId]);
      return rows;
    },
    async reserve(wedding, purpose, price, amount, zeroCost, requestId, discountId = null, discountedTotal = discountId ? 300000 : null, redemptionLimit = discountId ? 20 : null, currency = 'INR') {
      const args = [wedding.id, wedding.owner_id, wedding.package_type, purpose, price, amount, zeroCost, requestId, discountId, discountedTotal, redemptionLimit];
      const { rows } = currency === 'INR'
        ? await db.query('select shaadi_paddle_live.reserve_checkout($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as receipt', args)
        : await db.query('select shaadi_paddle_live.reserve_checkout($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) as receipt', [...args, currency]);
      return rows[0].receipt;
    },
    async changePlan(wedding, targetPlan) {
      const { rows } = await db.query('select shaadi_paddle_live.change_unpaid_plan($1,$2,$3) as changed',
        [wedding.id, wedding.owner_id, targetPlan]);
      return rows[0].changed;
    },
    async reject(requestId) {
      await db.query('select shaadi_paddle_live.reject_creation($1)', [requestId]);
    },
    async observe(row, transaction, outcome, event, issue = null) {
      const paymentObserved = ['paid', 'completed'].includes(transaction.status)
        || transaction.payments?.some(attempt => attempt.status === 'captured');
      const total = paymentObserved ? minorAmount(transaction.details?.totals?.total) : null;
      const { rows } = await db.query('select shaadi_paddle_live.record_transaction($1,$2,$3,$4,$5,$6,$7,$8,$9) as receipt',
        [row.request_id, transaction.id, outcome, total, transaction.invoice_number || null,
          timestamp(event?.occurred_at ?? transaction.updated_at), event?.event_id ?? null, event?.event_type ?? null, issue]);
      return rows[0].receipt;
    },
    async adjustment(event) {
      const data = event.data;
      const { rows } = await db.query('select shaadi_paddle_live.record_adjustment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as recorded',
        [data.id, data.transaction_id, data.action, data.status, data.type ?? null,
          minorAmount(data.totals?.total), data.currency_code ?? null, event.event_id, event.event_type, timestamp(event.occurred_at)]);
      return rows[0].recorded;
    },
  };
}

class PaddleRequestError extends Error {
  constructor(status) {
    super('Paddle live API request failed');
    this.status = status;
  }
}

class InvalidDiscountError extends Error {}

class CatalogPriceError extends Error {
  constructor(amount, currency) {
    const price = new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'code' }).format(amount / 100);
    super(`The Paddle price must be active, one-time, limited to quantity one, and tax-inclusive at ${price}.`);
  }
}

export async function paddleRequest(config, path, body, method = body ? 'POST' : 'GET') {
  const response = await fetch(apiBase + path, {
    method,
    headers: { Authorization: 'Bearer ' + config.apiKey, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(8000),
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new PaddleRequestError(response.status);
  return (await response.json()).data;
}

function minorAmount(value) {
  if (typeof value !== 'string' || !/^\d{1,9}$/.test(value)) return null;
  return Number(value);
}

function timestamp(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : new Date().toISOString();
}

export function validCatalogPrice(price, expectedId, amount, currency = 'INR') {
  return price?.id === expectedId && price.status === 'active'
    && price.billing_cycle === null && price.tax_mode === 'internal'
    && price.quantity?.minimum === 1 && price.quantity?.maximum === 1
    && price.unit_price?.currency_code === currency && minorAmount(price.unit_price?.amount) === amount
    && !(price.unit_price_overrides ?? []).some(override =>
      override.unit_price?.currency_code !== currency || minorAmount(override.unit_price?.amount) !== amount);
}

function isEligible(wedding, purpose) {
  if (!wedding.owner_id) return false;
  if (purpose === 'purchase') return wedding.status === 'draft' && wedding.payment_status === 'unpaid'
    && ['basic', 'rsvp'].includes(wedding.package_type);
  return wedding.status === 'published' && wedding.payment_status === 'paid' && wedding.package_type === 'basic';
}

function rowStillEligible(row, wedding) {
  return row.owner_id === wedding.owner_id && row.original_plan === wedding.package_type && isEligible(wedding, row.purpose);
}

function currentPayment(rows, purpose) {
  const matches = rows.filter(row => row.purpose === purpose);
  return matches.find(row => row.state === 'review') ?? matches.find(row => currentStates.includes(row.state)) ?? matches[0];
}

function associationMatches(row, transaction) {
  return transactionPattern.test(transaction.id ?? '')
    && (!row.transaction_id || row.transaction_id === transaction.id)
    && transaction.custom_data?.source === source
    && transaction.custom_data?.wedding_id === row.wedding_id
    && transaction.custom_data?.request_id === row.request_id
    && transaction.custom_data?.purpose === row.purpose;
}

function transactionMatches(row, transaction) {
  const item = transaction.items?.[0];
  return associationMatches(row, transaction)
    && transaction.currency_code === (row.currency_code ?? 'INR')
    && transaction.collection_mode === 'automatic'
    && !transaction.subscription_id
    && transaction.items?.length === 1
    && item?.quantity === 1 && item.price?.id === row.price_id
    && item.price?.billing_cycle === null;
}

export function completedPaymentMatches(row, transaction) {
  const expected = row.zero_cost_test ? 0 : row.discount_id ? (row.discounted_total ?? 300000) : row.catalog_amount;
  const totals = transaction.details?.totals;
  return transactionMatches(row, transaction)
    && transaction.status === 'completed'
    && (row.zero_cost_test ? discountPattern.test(transaction.discount_id ?? '') : (transaction.discount_id ?? null) === (row.discount_id ?? null))
    && totals?.currency_code === (row.currency_code ?? 'INR')
    && minorAmount(totals.total) === expected
    && minorAmount(totals.grand_total) === expected
    && minorAmount(totals.balance) === 0
    && (row.zero_cost_test || transaction.payments?.some(attempt => attempt.status === 'captured'));
}

async function observeTransaction(ledger, row, transaction, event = null) {
  if (!transactionMatches(row, transaction)) {
    // Only the reserved transaction is allowed to affect the payment record.
    // An unexpected ID or metadata cannot replace an existing association.
    if (associationMatches(row, transaction) && transaction.status === 'completed') {
      return ledger.observe(row, transaction, 'review', event, 'transaction_mismatch');
    }
    throw new Error('Paddle transaction did not match its reserved checkout');
  }
  if (transaction.status === 'completed') {
    return completedPaymentMatches(row, transaction)
      ? ledger.observe(row, transaction, 'completed', event)
      : ledger.observe(row, transaction, 'review', event, 'payment_details_mismatch');
  }
  if (!row.zero_cost_test && transaction.status !== 'canceled'
    && ((transaction.discount_id ?? null) !== (row.discount_id ?? null) || minorAmount(transaction.details?.totals?.grand_total) !== (row.discount_id ? (row.discounted_total ?? 300000) : row.catalog_amount))) {
    return ledger.observe(row, transaction, 'review', event, 'discount_mismatch');
  }
  if (transaction.status === 'canceled') return ledger.observe(row, transaction, 'canceled', event);
  if (transaction.status === 'paid') return ledger.observe(row, transaction, 'processing', event);
  if (['draft','ready','past_due'].includes(transaction.status)) return ledger.observe(row, transaction, 'open', event);
  return ledger.observe(row, transaction, 'review', event, 'unexpected_transaction_state');
}

function viewPayment(row, wedding, purpose, config, adjustments) {
  const eligible = isEligible(wedding, purpose);
  if (!row || ['failed','canceled'].includes(row.state)) {
    if (!eligible) return null;
    const catalog = purpose === 'upgrade' ? 'upgrade' : wedding.package_type;
    return { purpose, state: 'available', amount: (config.amounts ?? catalogAmounts)[catalog],
      currency: config.currency ?? 'INR', plan: wedding.package_type, zeroCost: config.zeroCost,
      discountAvailable: !config.zeroCost && (purpose === 'upgrade' ? Boolean(config.upgradePromo)
        : config.currency && config.currency !== 'INR'
          ? Boolean(config.promo || config.usdCardTest) && wedding.package_type === 'rsvp' : true) };
  }
  const history = adjustments.filter(adjustment => adjustment.transaction_id === row.transaction_id);
  const common = {
    purpose, amount: row.catalog_amount, currency: row.currency_code ?? 'INR', plan: row.original_plan, zeroCost: row.zero_cost_test,
    discountAmount: row.discount_id ? row.catalog_amount - (row.discounted_total ?? 300000) : undefined,
    transactionId: row.transaction_id ?? undefined, paidAmount: row.paid_amount ?? undefined,
    invoiceNumber: row.invoice_number ?? undefined, completedAt: row.completed_at ?? undefined,
    adjustments: history,
  };
  if (row.state === 'completed') return { ...common, state: 'verified' };
  if (row.state === 'review' || !rowStillEligible(row, wedding)) return { ...common, state: 'review' };
  if (row.state === 'open' && row.transaction_id) return { ...common, state: 'open',
    canRestart: true };
  return { ...common, state: 'pending' };
}

function dashboardPath(access) {
  return access.operatorId === access.wedding.owner_id ? '/dashboard' : '/admin/weddings/' + access.wedding.id;
}

function controls(wedding) {
  return {
    packageType: wedding.package_type,
    paymentStatus: wedding.payment_status,
    status: wedding.status,
    publishedAt: wedding.published_at ?? null,
    slug: wedding.slug,
  };
}

async function reconcile(ledger, config, paddle, row) {
  if (!row?.transaction_id) return row;
  if (row.state === 'review' && row.review_reason === 'closed_payment_completed' && !row.invoice_number && !row.completed_at) {
    const transaction = await paddle(config, '/transactions/' + row.transaction_id);
    if (transactionMatches(row, transaction) && transaction.status === 'canceled'
      && Array.isArray(transaction.payments) && transaction.payments.length === 0 && !transaction.invoice_number) {
      return ledger.observe(row, transaction, 'confirmed_unpaid_canceled');
    }
    return row;
  }
  if (!recoverableStates.includes(row.state)) return row;
  return observeTransaction(ledger, row, await paddle(config, '/transactions/' + row.transaction_id));
}

async function createOrResume(ledger, config, paddle, wedding, purpose, previous, discount) {
  if (previous && currentStates.includes(previous.state)) return previous;
  if (!isEligible(wedding, purpose)) return previous;
  const choice = purpose === 'upgrade' ? 'upgrade' : wedding.package_type;
  const priceId = config.prices[choice];
  const amount = (config.amounts ?? catalogAmounts)[choice];
  const currency = config.currency ?? 'INR';
  // Check the exact catalog item and tax treatment before the user sees checkout.
  const price = await paddle(config, '/prices/' + priceId);
  if (!validCatalogPrice(price, priceId, amount, currency)) {
    throw new CatalogPriceError(amount, currency);
  }
  const requestId = randomUUID();
  const row = await ledger.reserve(wedding, purpose, priceId, amount, config.zeroCost, requestId, discount?.id ?? null, discount ? (discount.total ?? 300000) : null, discount ? (discount.limit ?? 20) : null, currency);
  if (row.request_id !== requestId) return row;
  let transaction;
  try {
    transaction = await paddle(config, '/transactions', {
      collection_mode: 'automatic',
      currency_code: currency,
      items: [{ price_id: priceId, quantity: 1 }],
      custom_data: { source, wedding_id: wedding.id, request_id: requestId, purpose,
        ...(purpose === 'purchase' && config.billingCountry ? { billing_country: config.billingCountry } : {}) },
      checkout: { url: checkoutUrl },
      // A non-catalog discount belongs to this one authorized test transaction.
      ...(config.zeroCost ? { discount: { description: 'Shaadi Nyota restricted live checkout test', type: 'percentage', amount: '100', recur: false } } : discount ? { discount_id: discount.id } : {}),
    });
  } catch (error) {
    // A network timeout or server error is ambiguous. A signed transaction.created
    // notification can recover the reservation; creating another could double-charge.
    if (error instanceof PaddleRequestError && [400,401,403,404,422,429].includes(error.status)) {
      await ledger.reject(requestId);
      if (discount && [400,422].includes(error.status)) {
        throw new InvalidDiscountError();
      }
    }
    throw error;
  }
  if (discount && transactionMatches(row, transaction) && ['draft','ready'].includes(transaction.status)
    && Array.isArray(transaction.payments) && transaction.payments.length === 0
    && (transaction.discount_id !== row.discount_id
      || minorAmount(transaction.details?.totals?.grand_total) !== (row.discounted_total ?? 300000))) {
    // A newly created, unpaid checkout with an incorrect coupon must never be presented.
    // Cancel it first so the customer can safely retry at the regular price.
    const canceled = await paddle(config, '/transactions/' + transaction.id, { status: 'canceled' }, 'PATCH');
    const closed = await observeTransaction(ledger, row, canceled);
    if (closed.state === 'canceled') throw new InvalidDiscountError();
    return closed;
  }
  return observeTransaction(ledger, row, transaction);
}

export function makeLiveCheckoutHandler({
  getConfig = () => readLiveCheckoutConfig(process.env),
  getLedger = connectLiveLedger,
  getAccess = getWeddingAccess,
  paddle = paddleRequest,
} = {}) {
  return async request => {
    let config = getConfig();
    if (!config) return json({ error: 'Online checkout is unavailable.' }, 404);
    if (!['GET','POST'].includes(request.method)) return json({ error: 'Method not allowed.' }, 405);
    const query = new URL(request.url).searchParams;
    const requestedWedding = query.get('weddingId')?.toLowerCase();
    const transactionId = query.get('transactionId');
    if ((requestedWedding && transactionId) || (!requestedWedding && !transactionId)
      || (requestedWedding && (!uuidPattern.test(requestedWedding) || (!config.publicEnabled && !config.weddingIds.has(requestedWedding))))
      || (transactionId && (!transactionPattern.test(transactionId) || request.method !== 'GET'))
      || !request.headers.get('authorization')?.match(/^Bearer \S+$/i)) {
      return json({ error: 'Online checkout is unavailable.' }, 404);
    }
    try {
      const ledger = getLedger(config);
      const linked = transactionId ? await ledger.findTransaction(transactionId) : null;
      if (transactionId && !linked) return json({ error: 'Checkout link unavailable.' }, 404);
      const weddingId = requestedWedding || linked.wedding_id;
      if (!config.publicEnabled && !config.weddingIds.has(weddingId)) return json({ error: 'Online checkout is unavailable.' }, 404);
      const dedicatedPromo = config.promoTest?.weddingIds.has(weddingId);
      const restrictedTest = config.weddingIds.has(weddingId);
      if (!restrictedTest) config = { ...config, zeroCost: false, promo: config.publicPromo };
      if (dedicatedPromo) config = { ...config, zeroCost: false, promo: config.promoTest.code ? config.promoTest : null };
      const upiTest = config.upiTest?.weddingId === weddingId && restrictedTest ? config.upiTest : null;
      if (upiTest) config = { ...config, zeroCost: false };
      const requestedCountry = query.get('billingCountry');
      if (requestedCountry != null && !/^[A-Z]{2}$/.test(requestedCountry)) {
        return json({ error: 'Choose a valid billing country.' }, 400);
      }
      const canLocalize = config.publicEnabled && !restrictedTest && config.internationalPrices;
      const billingCountry = canLocalize ? requestedCountry || request.headers.get('x-vercel-ip-country') : null;
      if (!linked && canLocalize && !/^[A-Z]{2}$/.test(billingCountry ?? '')) {
        return json({ error: 'Choose a billing country to see your price.', code: 'billing_country_required' }, 409);
      }
      const market = marketForRequest(request, canLocalize, billingCountry);
      if (market.currency !== 'INR') {
        config = { ...config, ...market, indiaPrices: config.prices, prices: config.internationalPrices[market.currency],
          promo: config.promo && config.promoPercent ? {
            ...config.promo, total: market.amounts.rsvp * (100 - config.promoPercent) / 100,
          } : null };
      }
      const usdCardTest = market.currency === 'USD' && config.usdCardTest?.weddingId === weddingId
        ? config.usdCardTest : null;
      config = { ...config, usdCardTest, billingCountry };
      const upgradePromo = config.upgradePromo?.testWeddingId === weddingId || (config.publicEnabled && !config.zeroCost)
        ? config.upgradePromo : null;
      let upgradeConfig = { ...config, upgradePromo, zeroCost: upgradePromo ? false : config.zeroCost };
      let access = await getAccess(request, config, weddingId);
      if (!access) return json({ error: 'Wedding dashboard access is required.' }, 403);
      if (linked) {
        const row = await reconcile(ledger, config, paddle, linked);
        // A payment may have completed while the user was redirected by their bank.
        access = await getAccess(request, config, weddingId);
        if (!access) return json({ error: 'Wedding dashboard access is required.' }, 403);
        const payment = viewPayment(row, access.wedding, row.purpose, config, await ledger.adjustments(weddingId));
        if (!payment) return json({ error: 'Checkout link unavailable.' }, 404);
        return json({
          payment, dashboardPath: dashboardPath(access), wedding: controls(access.wedding),
          ...(payment.state === 'open' ? { clientToken: config.clientToken } : {}),
        });
      }

      const rows = await ledger.list(weddingId);
      let purchase = await reconcile(ledger, config, paddle, currentPayment(rows, 'purchase'));
      let upgrade = await reconcile(ledger, config, paddle, currentPayment(rows, 'upgrade'));
      if (config.internationalPrices && !restrictedTest && purchase?.state === 'completed' && purchase.original_plan === 'basic') {
        const currency = purchase.currency_code ?? 'INR';
        upgradeConfig = { ...upgradeConfig, currency, amounts: marketPrices[currency],
          prices: currency === 'INR' ? (config.indiaPrices ?? config.prices) : config.internationalPrices[currency] };
      }
      if (upgradePromo && upgradeConfig.currency && upgradeConfig.currency !== 'INR') {
        upgradeConfig.upgradePromo = { ...upgradePromo,
          total: upgradeConfig.amounts.upgrade * (100 - config.promoPercent) / 100 };
      }
      if (purchase?.state === 'completed' || upgrade?.state === 'completed') {
        access = await getAccess(request, config, weddingId);
        if (!access) return json({ error: 'Wedding dashboard access is required.' }, 403);
      }
      let checkoutPath;
      if (request.method === 'POST') {
        const body = await request.json().catch(() => null);
        if (body?.action === 'change_plan') {
          if (!['basic', 'rsvp'].includes(body.packageType)) return json({ error: 'Choose Basic or Pro.' }, 400);
          if (!isEligible(access.wedding, 'purchase') || access.wedding.published_at
            || [purchase, upgrade].some(row => row && currentStates.includes(row.state))) {
            return json({ error: 'Close any unpaid checkout first. Paid plans require support review.' }, 409);
          }
          if (!(await ledger.changePlan(access.wedding, body.packageType))) {
            return json({ error: 'The wedding or payment status changed. Refresh before trying again.' }, 409);
          }
          access = await getAccess(request, config, weddingId);
          if (!access) return json({ error: 'Wedding dashboard access is required.' }, 403);
        } else {
          if (!purposes.includes(body?.purpose)) return json({ error: 'Select a valid payment option.' }, 400);
          const kind = body.purpose;
          const paymentConfig = kind === 'upgrade' ? upgradeConfig : config;
          const applyingDiscount = body.action === 'apply_discount';
          if (kind === 'upgrade' && purchase?.state === 'review') {
            return json({ error: 'The original payment needs review before an upgrade.' }, 409);
          }
          const previous = kind === 'purchase' ? purchase : upgrade;
          if (!isEligible(access.wedding, kind) && !(body.restartTransactionId && previous?.state === 'completed')) return json({ error: 'This wedding is no longer eligible for checkout.' }, 409);
          if (kind === 'purchase' && canLocalize && requestedCountry && previous?.state === 'open'
            && previous.currency_code !== market.currency && !body.restartTransactionId) {
            return json({ error: 'Close the unpaid checkout before continuing with the new billing currency.', code: 'quote_changed' }, 409);
          }
          const code = typeof body.discountCode === 'string' ? body.discountCode.trim().toUpperCase() : '';
          if (body.discountCode != null && typeof body.discountCode !== 'string') return json({ error: 'Enter a valid discount code.', code: 'invalid_discount' }, 400);
          const discounts = kind === 'upgrade' ? [upgradeConfig.upgradePromo]
            : access.wedding.package_type === 'rsvp' ? [config.promo, upiTest, usdCardTest] : [];
          const discount = discounts.find(candidate => candidate?.code === code);
          if (body.expectedCurrency != null && body.expectedCurrency !== (previous && currentStates.includes(previous.state)
            ? (previous.currency_code ?? 'INR') : (paymentConfig.currency ?? 'INR'))) {
            return json({ error: 'The checkout currency changed. Refresh payment status to see the current price.' }, 409);
          }
          const existingQuote = previous && currentStates.includes(previous.state) ? previous : null;
          const expectedAmount = existingQuote?.catalog_amount
            ?? (paymentConfig.amounts ?? catalogAmounts)[kind === 'upgrade' ? 'upgrade' : access.wedding.package_type];
          if (body.expectedAmount != null && body.expectedAmount !== expectedAmount) {
            return json({ error: 'The checkout price changed. Refresh payment status and review the updated price.', code: 'quote_changed' }, 409);
          }
          if (applyingDiscount && (!code || body.restartTransactionId != null)) return json({ error: 'Enter a discount code to apply.', code: 'invalid_discount' }, 400);
          if (code && (paymentConfig.zeroCost || !discount)) {
            return json({ error: 'This discount code is invalid or unavailable for this plan.', code: 'invalid_discount' }, 400);
          }
          if (applyingDiscount && previous && currentStates.includes(previous.state) && (previous.state !== 'open' || previous.discount_id !== discount.id)) {
            return json({ error: 'Close the existing unpaid checkout before changing its discount.' }, 409);
          }
          let next;
          if (body.restartTransactionId != null) {
            if (!previous || previous.transaction_id !== body.restartTransactionId
              || !transactionPattern.test(body.restartTransactionId ?? '')) {
              return json({ error: 'This checkout changed. Refresh its status before starting again.' }, 409);
            }
            if (['canceled', 'completed', 'processing', 'review'].includes(previous.state)) {
              next = previous;
            } else {
              if (previous.state !== 'open') return json({ error: 'This payment is being processed. Refresh its status before starting again.' }, 409);
              const path = '/transactions/' + previous.transaction_id;
              const transaction = await paddle(config, path);
              if (!transactionMatches(previous, transaction)) {
                return json({ error: 'The checkout details changed. Refresh its status before trying again.' }, 409);
              }
              if (['canceled', 'paid', 'completed'].includes(transaction.status)) {
                next = await observeTransaction(ledger, previous, transaction);
              } else {
                // Abandoned customer-action attempts can remain in Paddle's history.
                // Paddle is the authority for whether an unpaid transaction can be canceled.
                // Never request cancellation for an authorized, captured or unknown attempt.
                if (!['draft', 'ready'].includes(transaction.status)
                  || !Array.isArray(transaction.payments)
                  || transaction.payments.some(attempt => !['error', 'canceled', 'dropped', 'created', 'action_required', 'pending_no_action_required'].includes(attempt.status))) {
                  return json({ error: 'Paddle cannot safely close this checkout yet. Refresh its payment status or contact support if it remains unchanged.', code: 'checkout_not_cancelable' }, 409);
                }
                let canceled;
                try {
                  canceled = await paddle(config, path, { status: 'canceled' }, 'PATCH');
                } catch {
                  // A refusal or lost response may coincide with a successful payment
                  // or cancellation. Look up the original transaction before deciding.
                  try { canceled = await paddle(config, path); }
                  catch { return json({ error: 'Could not confirm whether Paddle closed the checkout. Refresh its status before trying again.', code: 'checkout_close_unconfirmed' }, 409); }
                }
                if (!transactionMatches(previous, canceled)) {
                  return json({ error: 'Could not confirm the original checkout. Refresh its payment status.', code: 'checkout_close_unconfirmed' }, 409);
                }
                next = await observeTransaction(ledger, previous, canceled);
              }
              if (!['canceled', 'processing', 'completed', 'review'].includes(next.state)) {
                return json({ error: 'Paddle has not confirmed cancellation. The original checkout is still open. Refresh its status or contact support if this continues.', code: 'checkout_close_unconfirmed' }, 409);
              }
            }
          } else {
            next = await createOrResume(ledger, paymentConfig, paddle, access.wedding, kind, previous, code ? discount : null);
          }
          if (kind === 'purchase') purchase = next; else upgrade = next;
          if (next?.state === 'completed') {
            access = await getAccess(request, config, weddingId);
            if (!access) return json({ error: 'Wedding dashboard access is required.' }, 403);
          }
          if (applyingDiscount && next?.state === 'open' && next.discount_id !== discount.id) {
            return json({ error: 'The checkout changed. Refresh its status before applying a discount.' }, 409);
          }
          if (!applyingDiscount && !body.restartTransactionId && next?.state === 'open' && next.transaction_id && rowStillEligible(next, access.wedding)) {
            checkoutPath = '/checkout?' + new URLSearchParams({ _ptxn: next.transaction_id });
          }
        }
      }
      const adjustments = await ledger.adjustments(weddingId);
      return json({
        purchase: viewPayment(purchase, access.wedding, 'purchase', config, adjustments),
        upgrade: purchase?.state === 'review' && !upgrade ? null : viewPayment(upgrade, access.wedding, 'upgrade', upgradeConfig, adjustments),
        wedding: controls(access.wedding), dashboardPath: dashboardPath(access), checkoutPath, restrictedTest,
        quote: { ...market, country: billingCountry },
        canChangePlan: isEligible(access.wedding, 'purchase') && !access.wedding.published_at
          && ![purchase, upgrade].some(row => row && currentStates.includes(row.state)),
      });
    } catch (error) {
      console.error('Paddle live checkout action failed:', error instanceof Error ? error.name : 'unknown');
      if (error instanceof CatalogPriceError) return json({ error: error.message }, 409);
      if (error?.code === 'P0003') return json({ error: 'This discount code has reached its redemption limit.', code: 'invalid_discount' }, 409);
      if (error instanceof InvalidDiscountError) return json({ error: 'This discount code could not be applied. Try another code or continue without one.', code: 'invalid_discount' }, 409);
      return json({ error: 'Could not verify the online payment. Check the payment status before retrying.' }, 503);
    }
  };
}

export function hasValidPaddleSignature(raw, header, secret, now = Date.now()) {
  const parts = (header ?? '').split(';').map(part => part.trim());
  const ts = parts.find(part => part.startsWith('ts='))?.slice(3);
  if (!/^\d{1,12}$/.test(ts ?? '') || Math.abs(now / 1000 - Number(ts)) > 60 || !secret) return false;
  const hmac = createHmac('sha256', secret).update(ts + ':').update(raw).digest();
  return parts.some(part => /^h1=[a-f0-9]{64}$/i.test(part)
    && timingSafeEqual(hmac, Buffer.from(part.slice(3), 'hex')));
}

export function makeLiveWebhook({
  getConfig = () => readLiveWebhookConfig(process.env),
  getLedger = connectLiveLedger,
  paddle = paddleRequest,
  now = Date.now,
} = {}) {
  return async request => {
    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    const config = getConfig();
    if (!config) return json({ error: 'Webhook is unavailable.' }, 503);
    const raw = Buffer.from(await request.arrayBuffer());
    if (raw.length > 1024 * 1024) return json({ error: 'Payload too large.' }, 413);
    if (!hasValidPaddleSignature(raw, request.headers.get('paddle-signature'), config.webhookSecret, now())) {
      return json({ error: 'Invalid signature.' }, 403);
    }
    let event;
    try { event = JSON.parse(raw.toString('utf8')); }
    catch { return json({ error: 'Invalid request.' }, 400); }
    if (!eventPattern.test(event?.event_id ?? '') || !Number.isFinite(Date.parse(event?.occurred_at))) {
      return json({ error: 'Invalid event.' }, 400);
    }

    try {
      if (paymentEvents.has(event.event_type)) {
        const transaction = event.data;
        if (transaction?.custom_data?.source !== source) return json({ received: true });
        const requestId = transaction.custom_data.request_id;
        if (!uuidPattern.test(requestId ?? '') || !transactionPattern.test(transaction.id ?? '')) return json({ error: 'Invalid transaction.' }, 400);
        const ledger = getLedger(config);
        const row = await ledger.findRequest(requestId);
        if (!row) return json({ error: 'Payment reservation not available.' }, 503);
        await observeTransaction(ledger, row, transaction, event);
      } else if (adjustmentEvents.has(event.event_type)) {
        const data = event.data;
        if (!adjustmentPattern.test(data?.id ?? '') || !transactionPattern.test(data?.transaction_id ?? '')
          || typeof data.action !== 'string' || typeof data.status !== 'string') return json({ error: 'Invalid adjustment.' }, 400);
        const ledger = getLedger(config);
        let row = await ledger.findTransaction(data.transaction_id);
        if (!row && config.apiKey) {
          const transaction = await paddle(config, '/transactions/' + data.transaction_id);
          if (transaction.custom_data?.source === source) {
            row = await ledger.findRequest(transaction.custom_data.request_id);
            if (!row) return json({ error: 'Payment reservation not available.' }, 503);
            row = await observeTransaction(ledger, row, transaction);
          }
        }
        if (row) await ledger.adjustment(event);
      }
      return json({ received: true });
    } catch (error) {
      console.error('Paddle live webhook processing failed:', error instanceof Error ? error.name : 'unknown');
      return json({ error: 'Unable to record event. Retry delivery.' }, 503);
    }
  };
}
