import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import {
  makeLiveCheckoutHandler, makeLiveWebhook, readLiveCheckoutConfig, readLiveWebhookConfig,
  createLiveLedger, hasValidPaddleSignature, validCatalogPrice, completedPaymentMatches,
} from '../server/paddle-live.js';
import { currencyForCountry, marketForRequest } from '../server/paddle-market.js';
import marketPrices from '../src/data/paddleMarketPrices.json' with { type: 'json' };

const port = Number(process.env.PADDLE_LIVE_TEST_PG_PORT);
const sql = name => readFile(new URL('../supabase/' + name, import.meta.url), 'utf8');
const id = prefix => prefix + randomUUID().replaceAll('-', '').slice(0, 26);
const basicPrice = id('pri_'), proPrice = id('pri_'), upgradePrice = id('pri_');
const secret = 'test-signing-secret';
const env = {
  VERCEL_ENV: 'production', PADDLE_LIVE_ENABLED: 'true',
  PADDLE_LIVE_TEST_WEDDING_IDS: randomUUID(),
  PADDLE_LIVE_API_KEY: 'pdl_live_apikey_test',
  PADDLE_LIVE_CLIENT_TOKEN: 'live_test',
  PADDLE_LIVE_BASIC_PRICE_ID: basicPrice, PADDLE_LIVE_PRO_PRICE_ID: proPrice,
  PADDLE_LIVE_UPGRADE_PRICE_ID: upgradePrice, PADDLE_LIVE_WEBHOOK_SECRET: secret,
  PADDLE_LIVE_DB_PASSWORD: 'test', PADDLE_LIVE_DB_CA_PEM: 'test',
  PADDLE_LIVE_DB_POOLER_HOST: 'aws-1-ap-south-1.pooler.supabase.com',
  VITE_SUPABASE_URL: 'https://testproject.supabase.co', VITE_SUPABASE_ANON_KEY: 'test',
};
const sign = (payload, time = Date.now()) => {
  const ts = String(Math.floor(time / 1000));
  const raw = JSON.stringify(payload);
  const signature = 'ts=' + ts + ';h1=' + createHmac('sha256', secret).update(ts + ':' + raw).digest('hex');
  return { raw, signature };
};
const makeEvent = (event_type, data, date = new Date()) => ({ event_id: id('evt_'), event_type, occurred_at: date.toISOString(), data });
const price = (priceId, amount, currency = 'INR') => ({
  id: priceId, status: 'active', billing_cycle: null, tax_mode: 'internal',
  unit_price: { currency_code: currency, amount: String(amount) }, unit_price_overrides: [], quantity: { minimum:1, maximum:1 },
});

test('international checkout selects India, the UK, the eurozone or USD fallback', () => {
  const markets = { IN:'INR', GB:'GBP', US:'USD', DE:'EUR', IE:'EUR', CH:'USD', AE:'USD', JP:'USD' };
  for (const [country,currency] of Object.entries(markets)) assert.equal(currencyForCountry(country),currency);
  assert.equal(currencyForCountry(null),'USD');
  const oldLink = 'https://test.invalid/api/paddle-market?billingCountry=IN';
  assert.equal(marketForRequest(new Request(oldLink), true).currency, 'USD');
  assert.equal(marketForRequest(new Request(oldLink, { headers: { 'x-vercel-ip-country': 'GB' } }), true).currency, 'GBP');
  assert.equal(readLiveCheckoutConfig({...env,PADDLE_LIVE_INTERNATIONAL_ENABLED:'true'}).internationalPrices,null);
});

test('live checkout requires production, separate live secrets and explicit test wedding IDs; webhook remains available if checkout is stopped', () => {
  assert.equal(readLiveCheckoutConfig(env).zeroCost, true);
  assert.equal(readLiveCheckoutConfig({ ...env, PADDLE_LIVE_TEST_ZERO_COST: 'false' }).zeroCost, false);
  const promoWedding=randomUUID();
  const nextPromoWedding=randomUUID();
  const promoConfig=readLiveCheckoutConfig({...env,PADDLE_LIVE_PROMO_CODE:'SHAADI2000',PADDLE_LIVE_PROMO_DISCOUNT_ID:id('dsc_'),PADDLE_LIVE_PROMO_TEST_WEDDING_ID:promoWedding,PADDLE_LIVE_PROMO_TEST_WEDDING_IDS:nextPromoWedding});
  assert.equal(promoConfig.zeroCost,true);
  assert.ok(promoConfig.weddingIds.has(promoWedding));
  assert.equal(promoConfig.promo,null);
  assert.ok(promoConfig.promoTest.weddingIds.has(promoWedding));
  assert.ok(promoConfig.promoTest.weddingIds.has(nextPromoWedding));
  assert.ok(promoConfig.weddingIds.has(nextPromoWedding));
  for (const overrides of [
    { VERCEL_ENV: 'preview' }, { PADDLE_LIVE_ENABLED: 'false' }, { PADDLE_LIVE_TEST_WEDDING_IDS: '' },
    { PADDLE_LIVE_TEST_WEDDING_IDS: 'all' }, { PADDLE_LIVE_API_KEY: 'pdl_sdbx_apikey_example' },
    { PADDLE_LIVE_CLIENT_TOKEN: 'test_example' }, { PADDLE_LIVE_WEBHOOK_SECRET: '' },
    { PADDLE_LIVE_DB_CA_PEM: '' }, { PADDLE_LIVE_UPGRADE_PRICE_ID: proPrice },
  ]) assert.equal(readLiveCheckoutConfig({ ...env, ...overrides }), null);
  assert.ok(readLiveWebhookConfig({ ...env, PADDLE_LIVE_ENABLED: 'false', PADDLE_LIVE_TEST_WEDDING_IDS: '', PADDLE_LIVE_API_KEY: '' }));
  assert.equal(readLiveWebhookConfig({ ...env, VERCEL_ENV: 'preview' }), null);
  assert.equal(validCatalogPrice(price(basicPrice,100000),basicPrice,100000),true);
  assert.equal(validCatalogPrice({...price(basicPrice,100000),quantity:{minimum:1,maximum:100}},basicPrice,100000),false);
  assert.equal(validCatalogPrice({...price(basicPrice,100000),tax_mode:'external'},basicPrice,100000),false);
  assert.equal(validCatalogPrice(price(basicPrice,500000),basicPrice,100000),false);
  const event = makeEvent('transaction.completed', { id: id('txn_') });
  const {raw,signature} = sign(event);
  assert.equal(hasValidPaddleSignature(Buffer.from(raw),signature,secret),true);
  assert.equal(hasValidPaddleSignature(Buffer.from(raw+' '),signature,secret),false);
  assert.equal(hasValidPaddleSignature(Buffer.from(raw),signature,secret,Date.now()+120000),false);
});

test('explicit public rollout always uses normal prices for weddings outside the test allowlist', async () => {
  const pilot = randomUUID();
  const ordinary = randomUUID();
  const owner = randomUUID();
  const config = readLiveCheckoutConfig({...env, PADDLE_LIVE_PUBLIC_ENABLED:'true', PADDLE_LIVE_TEST_WEDDING_IDS:pilot});
  const handler = makeLiveCheckoutHandler({
    getConfig:()=>config, getLedger:()=>({list:async()=>[],adjustments:async()=>[]}),
    getAccess:async(request,_,weddingId)=>request.headers.get('authorization')==='Bearer '+owner
      ? { wedding:{ id:weddingId,owner_id:owner,package_type:'basic',status:'draft',payment_status:'unpaid' },operatorId:owner } : null,
  });
  const get = (weddingId, token=owner) => handler(new Request('https://test.invalid/api/paddle-live?weddingId='+weddingId,
    {headers:{Authorization:'Bearer '+token}}));
  assert.equal((await (await get(pilot)).json()).purchase.zeroCost,true);
  const real = await (await get(ordinary)).json();
  assert.equal(real.purchase.zeroCost,false);
  assert.equal(real.restrictedTest,false);
  assert.equal(real.purchase.amount,100000);
  assert.equal((await get(ordinary,'wrong')).status,403);
  assert.equal((await get('invalid')).status,404);
});

test('paid Pro pilot allows blank or valid discount codes and can safely restart an unpaid checkout', async () => {
  const wedding = { id: randomUUID(), owner_id: randomUUID(), package_type: 'rsvp', status: 'draft', payment_status: 'unpaid' };
  const discountId = id('dsc_');
  const upiDiscountId = id('dsc_');
  const otherWedding = randomUUID();
  const testEnv = { ...env, PADDLE_LIVE_PROMO_CODE: 'SHAADI2000', PADDLE_LIVE_PROMO_DISCOUNT_ID: discountId,
    PADDLE_LIVE_PROMO_TEST_WEDDING_ID: wedding.id, PADDLE_LIVE_PROMO_TEST_WEDDING_IDS: otherWedding,
    PADDLE_LIVE_UPI_TEST_WEDDING_ID: wedding.id, PADDLE_LIVE_UPI_TEST_DISCOUNT_ID: upiDiscountId };
  const config = readLiveCheckoutConfig(testEnv);
  assert.equal(config.upiTest.total,6000);
  assert.equal(readLiveCheckoutConfig({...testEnv,PADDLE_LIVE_UPI_TEST_WEDDING_ID:randomUUID()}).upiTest,null);
  assert.equal(readLiveCheckoutConfig({...testEnv,PADDLE_LIVE_UPI_TEST_DISCOUNT_ID:discountId}).upiTest,null);
  const receipts = [];
  const transactions = new Map();
  let cancellations = 0;
  let loseCancellationResponse = false;
  const ledger = {
    list: async weddingId => receipts.filter(row=>row.wedding_id===weddingId).reverse(), adjustments: async () => [],
    reserve: async (w, purpose, priceId, amount, zeroCost, requestId, discount, total, limit) => {
      if (discount===upiDiscountId) { assert.equal(total,6000); assert.equal(limit,1); assert.equal(w.id,wedding.id); }
      const receipt = { request_id: requestId, wedding_id: w.id, owner_id: w.owner_id, original_plan: w.package_type,
        purpose, price_id: priceId, catalog_amount: amount, zero_cost_test: zeroCost, discount_id: discount, discounted_total:total, state: 'reserved' };
      receipts.push(receipt); return receipt;
    },
    observe: async (receipt, txn, state) => Object.assign(receipt, { transaction_id: txn.id, state }),
  };
  const paddle = async (_config, path, body, method) => {
    if (path.startsWith('/prices/')) return price(proPrice, 500000);
    if (path.startsWith('/transactions/')) {
      const txn = transactions.get(path.split('/').pop());
      if (method === 'PATCH') {
        assert.deepEqual(body, { status: 'canceled' });
        if (txn.payments.some(attempt => attempt.status === 'pending_no_action_required')) throw new Error('Paddle refuses while processing');
        cancellations++;
        txn.status = 'canceled';
        if (loseCancellationResponse) throw new Error('Lost cancellation response');
      }
      return txn;
    }
    const amount = body.discount_id===upiDiscountId ? '6000' : body.discount_id ? '300000' : '500000';
    assert.equal(body.discount, undefined);
    const txn = { id: id('txn_'), status: 'draft', currency_code: 'INR', collection_mode: 'automatic',
      custom_data: body.custom_data, items: [{ price: price(proPrice,500000), quantity: 1 }], discount_id: body.discount_id ?? null,
      details: { totals: { grand_total: amount, total: amount, currency_code: 'INR' } }, payments: [] };
    transactions.set(txn.id,txn); return txn;
  };
  const handler = makeLiveCheckoutHandler({ getConfig: () => config, getLedger: () => ledger, paddle,
    getAccess: async (_, _config, weddingId) => ({ wedding:{ ...wedding, id:weddingId }, operatorId: wedding.owner_id }) });
  const request = (body,weddingId=wedding.id) => handler(new Request('https://test.invalid/api/paddle-live?weddingId='+weddingId, {
    method: 'POST', headers: { Authorization: 'Bearer test', 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose:'purchase', ...body }) }));
  assert.equal((await request({discountCode:'WRONG'})).status,400);
  const fullResponse = await request({discountCode:''});
  assert.equal(fullResponse.status,200);
  const full = await fullResponse.json();
  const fullId = full.purchase.transactionId;
  assert.equal(full.purchase.amount,500000);
  assert.equal(full.purchase.discountAmount,undefined);
  assert.equal(full.purchase.canRestart,true);
  assert.equal(transactions.get(fullId).details.totals.grand_total,'500000');
  assert.equal((await request({restartTransactionId:id('txn_')})).status,409);
  transactions.get(fullId).payments = [{status:'pending_no_action_required'}];
  const refused = await request({restartTransactionId:fullId});
  assert.equal(refused.status,409);
  assert.equal((await refused.json()).code, 'checkout_close_unconfirmed');
  assert.equal(cancellations,0);
  assert.equal(receipts.find(row=>row.transaction_id===fullId).state,'open');
  for (const state of ['authorized', 'captured', 'authorized_flagged', 'unknown']) {
    transactions.get(fullId).payments = [{status:state}];
    assert.equal((await request({restartTransactionId:fullId})).status,409);
    assert.equal(cancellations,0);
  }
  // An old customer-action attempt should not trap an unpaid reservation.
  transactions.get(fullId).payments = [{status:'created'}, {status:'action_required'}];
  const canceled = await request({restartTransactionId:fullId});
  assert.equal(canceled.status,200);
  const available = await canceled.json();
  assert.equal(available.purchase.state,'available');
  assert.equal(available.purchase.discountAvailable,true);
  assert.equal(available.checkoutPath,undefined);
  assert.equal((await request({action:'apply_discount',discountCode:''})).status,400);
  assert.equal((await request({action:'apply_discount',discountCode:'WRONG'})).status,400);
  const discounted = await request({action:'apply_discount',discountCode:'SHAADI2000'});
  assert.equal(discounted.status,200);
  const promo = await discounted.json();
  assert.equal(promo.purchase.discountAmount,200000);
  assert.equal(promo.checkoutPath,undefined);
  const resumePromo = await (await request({})).json();
  assert.equal(resumePromo.purchase.transactionId,promo.purchase.transactionId);
  assert.ok(resumePromo.checkoutPath);
  assert.equal((await request({action:'apply_discount',discountCode:'UPITEST60'})).status,409);
  assert.equal(transactions.get(promo.purchase.transactionId).details.totals.grand_total,'300000');
  assert.equal((await request({restartTransactionId:fullId})).status,409);
  assert.equal(cancellations,1);
  assert.equal((await request({discountCode:'UPITEST60'},otherWedding)).status,400);
  transactions.get(promo.purchase.transactionId).payments = [{status:'action_required'}];
  loseCancellationResponse = true;
  const removed = await request({restartTransactionId:promo.purchase.transactionId});
  assert.equal(removed.status,200);
  assert.equal((await removed.json()).purchase.state,'available');
  loseCancellationResponse = false;
  assert.equal(receipts.find(row=>row.transaction_id===promo.purchase.transactionId).state,'canceled');
  const regular = await (await request({discountCode:''})).json();
  assert.equal(regular.purchase.discountAmount,undefined);
  assert.equal(transactions.get(regular.purchase.transactionId).details.totals.grand_total,'500000');
  assert.notEqual(regular.purchase.transactionId,promo.purchase.transactionId);
  assert.equal((await request({restartTransactionId:regular.purchase.transactionId})).status,200);
  const lowValue = await (await request({action:'apply_discount',discountCode:'UPITEST60'})).json();
  assert.equal(lowValue.checkoutPath,undefined);
  const resumeLowValue = await (await request({})).json();
  assert.ok(resumeLowValue.checkoutPath);
  assert.equal(resumeLowValue.purchase.transactionId,lowValue.purchase.transactionId);
  assert.equal(lowValue.purchase.discountAmount,494000);
  const lowValueTxn=transactions.get(lowValue.purchase.transactionId);
  assert.equal(lowValueTxn.details.totals.grand_total,'6000');
  const lowValueReceipt=receipts.find(row=>row.transaction_id===lowValue.purchase.transactionId);
  lowValueTxn.status='completed';
  lowValueTxn.details.totals.balance='0';
  lowValueTxn.payments=[{status:'captured',method_details:{type:'upi'}}];
  assert.equal(completedPaymentMatches(lowValueReceipt,lowValueTxn),true);
  assert.equal(completedPaymentMatches({...lowValueReceipt,discounted_total:5999},lowValueTxn),false);
});

test('unpaid plan changes and coupon validation are independent of the checkout code', async () => {
  const wedding = { id: randomUUID(), owner_id: randomUUID(), package_type: 'rsvp', status: 'draft', payment_status: 'unpaid' };
  const discountId = id('dsc_');
  const config = readLiveCheckoutConfig({ ...env, PADDLE_LIVE_PROMO_CODE: 'CELEBRATE1500',
    PADDLE_LIVE_PROMO_DISCOUNT_ID: discountId, PADDLE_LIVE_PROMO_AMOUNT_MINOR: '150000',
    PADDLE_LIVE_PROMO_MAX_USES: '7', PADDLE_LIVE_PROMO_TEST_WEDDING_ID: wedding.id });
  let receipt;
  let transaction;
  const ledger = {
    list: async () => receipt ? [receipt] : [],
    adjustments: async () => [],
    changePlan: async (_, plan) => { wedding.package_type = plan; return true; },
    reserve: async (w, purpose, priceId, amount, zeroCost, requestId, discount, total, limit) => {
      if (discount) { assert.equal(total,350000); assert.equal(limit,7); }
      receipt = { request_id:requestId, wedding_id:w.id, owner_id:w.owner_id, original_plan:w.package_type,
        purpose, price_id:priceId, catalog_amount:amount, zero_cost_test:zeroCost, discount_id:discount, discounted_total:total, state:'reserved' };
      return receipt;
    },
    observe: async (row, txn, state) => Object.assign(row,{ transaction_id:txn.id,state }),
  };
  const paddle = async (_, path, body, method) => {
    if (path.startsWith('/prices/')) return wedding.package_type === 'rsvp' ? price(proPrice,500000) : price(basicPrice,100000);
    if (path.startsWith('/transactions/')) {
      if (method === 'PATCH') transaction.status = body.status;
      return transaction;
    }
    const amount = body.discount_id ? '350000' : wedding.package_type === 'rsvp' ? '500000' : '100000';
    transaction = { id:id('txn_'), status:'draft', currency_code:'INR', collection_mode:'automatic', custom_data:body.custom_data,
      items:[{price:price(wedding.package_type === 'rsvp' ? proPrice : basicPrice, wedding.package_type === 'rsvp' ? 500000 : 100000),quantity:1}],
      discount_id:body.discount_id ?? null,details:{totals:{grand_total:amount,total:amount,currency_code:'INR'}},payments:[] };
    return transaction;
  };
  const handler = makeLiveCheckoutHandler({ getConfig:()=>config,getLedger:()=>ledger,paddle,getAccess:async()=>({wedding,operatorId:wedding.owner_id}) });
  const post = body => handler(new Request('https://test.invalid/api/paddle-live?weddingId='+wedding.id,{
    method:'POST',headers:{Authorization:'Bearer test','Content-Type':'application/json'},body:JSON.stringify(body) }));
  const switchPlan = packageType => post({action:'change_plan',packageType});
  const purchase = discountCode => post({purpose:'purchase',discountCode});
  const basic = await (await switchPlan('basic')).json();
  assert.equal(basic.wedding.packageType,'basic');
  assert.equal(basic.purchase.amount,100000);
  assert.equal(basic.purchase.discountAvailable,true);
  const rejected = await purchase('CELEBRATE1500');
  assert.equal(rejected.status,400);
  assert.equal((await rejected.json()).code,'invalid_discount');
  assert.equal(receipt,undefined);
  const basicCheckout = await (await purchase('')).json();
  assert.ok(basicCheckout.checkoutPath);
  assert.equal(transaction.details.totals.grand_total,'100000');
  assert.equal((await switchPlan('rsvp')).status,409);
  await post({purpose:'purchase',restartTransactionId:transaction.id});
  assert.equal((await (await switchPlan('rsvp')).json()).purchase.amount,500000);
  assert.equal((await purchase('SHAADI2000')).status,400);
  const pro = await (await purchase('celebrate1500')).json();
  assert.ok(pro.checkoutPath);
  assert.equal(pro.purchase.discountAmount,150000);
  assert.equal(transaction.details.totals.grand_total,'350000');
  transaction.status='completed';
  transaction.payments=[{status:'captured'}];
  transaction.details.totals.balance='0';
  assert.equal(completedPaymentMatches(receipt,transaction),true);
  assert.equal(completedPaymentMatches({...receipt,discounted_total:300000},transaction),false);
  wedding.status='published'; wedding.payment_status='paid';
  assert.equal((await switchPlan('basic')).status,409);
});

test('private payment ledger and signed live payment flow fulfill only the reserved wedding, once, including upgrades, retries, failures and adjustments', {
  skip: !port && 'Use a disposable PostgreSQL cluster via PADDLE_LIVE_TEST_PG_PORT',
}, async () => {
  const pool = new Pool({ host:'127.0.0.1',port,user:'postgres',database:'postgres',max:8 });
  const db = await pool.connect();
  const dedicated = { query: async (text,params) => {
    const conn=await pool.connect();
    try { await conn.query('set role shaadi_paddle_live'); return await conn.query(text,params); }
    finally { await conn.query('reset role'); conn.release(); }
  }};
  const ledger=createLiveLedger(dedicated);
  const config = {...readLiveCheckoutConfig(env),weddingIds:new Set()};
  const promoId=id('dsc_');
  const upiId=id('dsc_');
  const usdTestId=id('dsc_');
  const mockTransactions=new Map();
  const catalog=new Map([[basicPrice,price(basicPrice,100000)],[proPrice,price(proPrice,500000)],[upgradePrice,price(upgradePrice,400000)]]);
  let calls=0, interrupt=false;
  const paddle=async (_config,path,body,method) => {
    if (path.startsWith('/prices/')) return catalog.get(path.split('/').pop());
    if (path.startsWith('/transactions/')) {
      const txn = mockTransactions.get(path.split('/').pop());
      if (method === 'PATCH') {
        assert.deepEqual(body,{status:'canceled'});
        txn.status='canceled'; txn.updated_at=new Date().toISOString();
      }
      return txn;
    }
    assert.equal(path,'/transactions');
    calls++;
    const selected=catalog.get(body.items[0].price_id);
    const total=body.discount?'0':body.discount_id===upiId?'6000':body.discount_id===usdTestId?'70'
      :body.discount_id?String(Number(selected.unit_price.amount)*60/100):selected.unit_price.amount;
    const transaction={
      id:id('txn_'), status:'draft', currency_code:body.currency_code, collection_mode:'automatic', subscription_id:null,
      custom_data:body.custom_data, items:[{quantity:1,price:selected}], discount_id:body.discount ? id('dsc_') : body.discount_id ?? null,
      details:{totals:{currency_code:body.currency_code,total,grand_total:total,balance:'0'}},
      payments:[], updated_at:new Date().toISOString(),
    };
    mockTransactions.set(transaction.id,transaction);
    if (interrupt) { interrupt=false; throw new Error('Ambiguous network response'); }
    return transaction;
  };
  const getAccess=async (request,_config,weddingId)=>{
    const userId=request.headers.get('authorization')?.slice(7);
    const {rows:[wedding]}=await db.query('select * from public.weddings where id=$1',[weddingId]);
    if (!wedding || userId!==wedding.owner_id && userId!=='admin') return null;
    return { wedding, operatorId:userId };
  };
  const handler=makeLiveCheckoutHandler({getConfig:()=>config,getLedger:()=>ledger,getAccess,paddle});
  const webhook=makeLiveWebhook({getConfig:()=>({webhookSecret:secret,apiKey:'live_test'}),getLedger:()=>ledger,paddle});
  const request=(weddingId,owner,purpose,discountCode,restartTransactionId,action,country='IN',expectedCurrency,billingCountry,expectedAmount) => handler(new Request('https://test.invalid/api/paddle-live?'+new URLSearchParams(billingCountry ? {weddingId,billingCountry} : {weddingId}),{
    method:purpose?'POST':'GET',headers:{Authorization:'Bearer '+owner,'Content-Type':'application/json','x-vercel-ip-country':country},
    ...(purpose?{body:JSON.stringify({purpose,discountCode,restartTransactionId,action,expectedCurrency,expectedAmount})}:{}),
  }));
  const checkout=(transactionId,owner)=>handler(new Request('https://test.invalid/api/paddle-live?transactionId='+transactionId,{headers:{Authorization:'Bearer '+owner}}));
  const deliver=async (event,valid=true)=>{
    const {raw,signature}=sign(event);
    return webhook(new Request('https://test.invalid/api/paddle-webhook',{
      method:'POST',body:raw,headers:{'Paddle-Signature':valid?signature:'invalid'},
    }));
  };
  const complete = (txn) => {
    txn.status='completed'; txn.updated_at=new Date().toISOString();
    txn.invoice_number='test-invoice';
    if(!txn.discount_id || txn.discount_id===promoId || txn.discount_id===upiId) txn.payments=[{status:'captured',method_details:{type:'upi'}}];
    return makeEvent('transaction.completed',txn);
  };
  const weddingRow=async weddingId=>(await db.query('select * from public.weddings where id=$1',[weddingId])).rows[0];
  const createWedding=async (plan,status='draft',payment='unpaid',allowed=true)=>{
    const owner=randomUUID();
    await db.query('insert into auth.users(id) values($1)',[owner]);
    const wedding=(await db.query(
      'insert into public.weddings(owner_id,created_by,slug,package_type,status,payment_status,theme_key) values($1,$1,$2,$3,$4,$5,$6) returning id',
      [owner,'audit-'+randomUUID(),plan,status,payment,'test'])).rows[0].id;
    if(allowed) config.weddingIds.add(wedding);
    return {id:wedding,owner};
  };
  const asCouple=async(user,fn)=>{
    const conn=await pool.connect();
    try{
      await conn.query("select set_config('audit.user_id',$1,false)",[user]); await conn.query('set role authenticated');
      return await fn(conn);
    }finally{await conn.query('reset role');await conn.query("select set_config('audit.user_id','',false)");conn.release();}
  };
  try {
    await db.query("create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create schema auth; create schema extensions; create extension pgcrypto with schema extensions; create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}'::jsonb); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('audit.user_id',true),'')::uuid $$; create function auth.role() returns text language sql stable as $$ select current_user::text $$; grant usage on schema auth to anon,authenticated;");
    for(const file of ['schema.sql','rls_policies.sql','fix_guest_save_conflict_retry_storm.sql','fix_invitation_event_privacy_and_calendar.sql','fix_payment_verification_race.sql','upsert_open_invitation_rsvp.sql','fix_onboarding_plan_and_rsvp_retries.sql']) await db.query(await sql(file));
    await db.query("insert into public.themes(theme_key,display_name) values('test','Audit')");
    const manual=await createWedding('rsvp','published','paid',false);
    const manualDraft=await createWedding('basic','draft','unpaid',false);
    const basic=await createWedding('basic');
    const pro=await createWedding('rsvp');
    const wrong=await createWedding('basic');
    const interrupted=await createWedding('rsvp');
    const conflict=await createWedding('basic');
    const manualSnapshot=await weddingRow(manual.id);
    const migration=await sql('add_paddle_live_payments.sql');
    await db.query(migration);await db.query(migration);
    const discountMigration=await sql('add_paddle_live_launch_discount.sql');
    await db.query(discountMigration);await db.query(discountMigration);
    const planMigration = await sql('add_paddle_live_plan_changes.sql');
    await db.query(planMigration); await db.query(planMigration);
    assert.deepEqual(await weddingRow(manual.id),manualSnapshot);
    const changeable = await createWedding('rsvp');
    const changeableRow = await weddingRow(changeable.id);
    assert.equal(await ledger.changePlan(changeableRow,'basic'),true);
    assert.equal((await weddingRow(changeable.id)).package_type,'basic');
    assert.equal(await ledger.changePlan({...changeableRow,owner_id:randomUUID()},'rsvp'),false);
    assert.equal(await ledger.changePlan(await weddingRow(changeable.id),'rsvp'),true);
    assert.equal(await ledger.changePlan(manualSnapshot,'basic'),false);

    assert.equal((await db.query("select has_table_privilege('shaadi_paddle_live','public.weddings','UPDATE') as allowed")).rows[0].allowed,false);
    assert.equal((await db.query("select has_schema_privilege('authenticated','shaadi_paddle_live','USAGE') as allowed")).rows[0].allowed,false);
    assert.equal((await db.query("select has_function_privilege('authenticated','shaadi_paddle_live.record_transaction(uuid,text,text,integer,text,timestamptz,text,text,text)','EXECUTE') as allowed")).rows[0].allowed,false);

    assert.equal((await request(manual.id,manual.owner,'purchase')).status,404);
    assert.equal((await request(manualDraft.id,manualDraft.owner,'purchase')).status,404);
    const manualRequest=await asCouple(manualDraft.owner,conn=>conn.query('select public.request_payment_verification($1) result',[manualDraft.id]));
    assert.equal(manualRequest.rows[0].result.payment_status,'manual_pending');
    assert.equal((await ledger.list(manualDraft.id)).length,0);
    assert.equal((await request(basic.id,pro.owner,'purchase')).status,403);
    assert.equal(calls,0);
    assert.equal((await request(basic.id,basic.owner)).status,200);
    const both=await Promise.all([request(basic.id,basic.owner,'purchase'),request(basic.id,basic.owner,'purchase')]);
    assert.equal(calls,1);
    const bodies=await Promise.all(both.map(response=>response.json()));
    assert.ok(bodies.some(body=>body.checkoutPath?.startsWith('/checkout?_ptxn=txn_')));
    const [basicReceipt]=await ledger.list(basic.id);
    const basicTxn=mockTransactions.get(basicReceipt.transaction_id);
    assert.ok(basicTxn?.discount_id);
    assert.equal((await checkout(basicTxn.id,pro.owner)).status,403);
    assert.equal((await checkout(basicTxn.id,basic.owner)).status,200);
    await assert.rejects(asCouple(basic.owner,conn=>conn.query('select public.request_payment_verification($1)',[basic.id])),{code:'42501'});
    const basicDone=complete(basicTxn);
    assert.equal((await deliver(basicDone,false)).status,403);
    assert.equal((await weddingRow(basic.id)).payment_status,'unpaid');
    assert.equal((await deliver(basicDone)).status,200);
    assert.equal((await deliver(basicDone)).status,200);
    assert.equal((await weddingRow(basic.id)).status,'published');
    assert.equal((await weddingRow(basic.id)).payment_status,'paid');
    assert.equal((await ledger.list(basic.id))[0].paid_amount,0);
    assert.equal((await request(basic.id,basic.owner,'purchase')).status,409);
    const basicState=await (await request(basic.id,basic.owner)).json();
    assert.equal(basicState.purchase.state,'verified');
    assert.equal(basicState.upgrade.amount,400000);

    // Preserve existing website/event rows as Basic becomes Pro.
    const eventId=(await db.query("insert into public.events(wedding_id,event_name) values($1,'Existing wedding event') returning id",[basic.id])).rows[0].id;
    assert.equal((await request(basic.id,basic.owner,'upgrade')).status,200);
    const upgradeReceipt=(await ledger.list(basic.id)).find(row=>row.purpose==='upgrade');
    const upgradeTxn=mockTransactions.get(upgradeReceipt.transaction_id);
    assert.equal(upgradeTxn.items[0].price.id,upgradePrice);
    assert.equal((await deliver(complete(upgradeTxn))).status,200);
    assert.equal((await weddingRow(basic.id)).package_type,'rsvp');
    assert.equal((await db.query('select count(*)::int n from public.events where id=$1',[eventId])).rows[0].n,1);
    assert.equal((await request(basic.id,basic.owner,'upgrade')).status,409);

    // A normal real-charge checkout can be reconciled by polling even if the
    // completion notification arrives later. The paid amount must match exactly.
    config.zeroCost=false;
    assert.equal((await request(pro.id,pro.owner,'purchase')).status,200);
    const [proReceipt]=await ledger.list(pro.id);
    assert.equal(proReceipt.catalog_amount,500000);
    const proTxn=mockTransactions.get(proReceipt.transaction_id);
    assert.equal(proTxn.discount_id,null);
    const originalProPrice=proTxn.items[0].price.id;
    const proDone=complete(proTxn);
    assert.equal(completedPaymentMatches(proReceipt,proTxn),true);
    assert.equal(completedPaymentMatches(proReceipt,{...proTxn,discount_id:id('dsc_')}),false);
    assert.equal(completedPaymentMatches(proReceipt,{...proTxn,items:[{quantity:1,price:{...proTxn.items[0].price,id:basicPrice}}]}),false);
    assert.equal(originalProPrice,proPrice);
    assert.equal((await (await request(pro.id,pro.owner)).json()).purchase.state,'verified');
    assert.equal((await deliver(proDone)).status,200);
    assert.equal((await ledger.list(pro.id))[0].paid_amount,500000);
    assert.equal((await weddingRow(pro.id)).package_type,'rsvp');
    assert.equal((await weddingRow(pro.id)).status,'published');

    // A refund record is retained, older events cannot roll it back, and the
    // paid website is left for administrator assessment of the adjustment.
    const adjustment={id:id('adj_'),transaction_id:proTxn.id,action:'refund',status:'approved',type:'full',currency_code:'INR',totals:{total:'500000'}};
    const refund=makeEvent('adjustment.updated',adjustment);
    assert.equal((await deliver(refund)).status,200);
    assert.equal((await deliver(refund)).status,200);
    assert.equal((await deliver(makeEvent('adjustment.created',{...adjustment,status:'pending_approval'},new Date(Date.now()-60000)))).status,200);
    assert.equal((await ledger.adjustments(pro.id))[0].status,'approved');
    assert.equal((await ledger.adjustments(pro.id)).length,1);
    assert.equal((await weddingRow(pro.id)).status,'published');

    assert.equal((await request(wrong.id,wrong.owner,'purchase')).status,200);
    const wrongTxn=mockTransactions.get((await ledger.list(wrong.id))[0].transaction_id);
    wrongTxn.status='past_due';
    assert.equal((await deliver(makeEvent('transaction.payment_failed',wrongTxn))).status,200);
    const beforeRetry=calls;
    assert.equal((await request(wrong.id,wrong.owner,'purchase')).status,200);
    assert.equal(calls,beforeRetry);
    wrongTxn.status='canceled';
    assert.equal((await deliver(makeEvent('transaction.canceled',wrongTxn))).status,200);
    assert.equal((await request(wrong.id,wrong.owner,'purchase')).status,200);
    assert.equal(calls,beforeRetry+1);
    const latestWrong=(await ledger.list(wrong.id)).find(row=>row.state==='open');
    const wrongAmount=mockTransactions.get(latestWrong.transaction_id);
    wrongAmount.details.totals.total='99999';
    wrongAmount.details.totals.grand_total='99999';
    assert.equal((await deliver(complete(wrongAmount))).status,200);
    assert.equal((await weddingRow(wrong.id)).status,'draft');
    assert.equal((await weddingRow(wrong.id)).payment_status,'unpaid');
    assert.equal((await (await request(wrong.id,wrong.owner)).json()).purchase.state,'review');

    interrupt=true;
    assert.equal((await request(interrupted.id,interrupted.owner,'purchase')).status,503);
    const reserved=(await ledger.list(interrupted.id))[0];
    assert.equal(reserved.state,'reserved');
    assert.equal(reserved.transaction_id,null);
    const beforeInterruptedRetry=calls;
    assert.equal((await request(interrupted.id,interrupted.owner,'purchase')).status,200);
    assert.equal(calls,beforeInterruptedRetry);
    const interruptedTxn=[...mockTransactions.values()].find(tx=>tx.custom_data.request_id===reserved.request_id);
    assert.equal((await deliver(makeEvent('transaction.created',interruptedTxn))).status,200);
    assert.equal((await ledger.list(interrupted.id))[0].transaction_id,interruptedTxn.id);
    // Webhook completion remains valid when this account is removed from pilot.
    config.weddingIds.delete(interrupted.id);
    assert.equal((await request(interrupted.id,interrupted.owner)).status,404);
    assert.equal((await deliver(complete(interruptedTxn))).status,200);
    assert.equal((await weddingRow(interrupted.id)).status,'published');

    assert.equal((await request(conflict.id,conflict.owner,'purchase')).status,200);
    const conflictTxn=mockTransactions.get((await ledger.list(conflict.id))[0].transaction_id);
    // Independent admin verified a different plan before the online payment.
    await db.query("update public.weddings set payment_status='paid',package_type='rsvp' where id=$1",[conflict.id]);
    const independentlyPaid=await weddingRow(conflict.id);
    assert.equal((await deliver(complete(conflictTxn))).status,200);
    assert.deepEqual(await weddingRow(conflict.id),independentlyPaid);
    assert.equal((await ledger.list(conflict.id))[0].state,'review');
    const discounted=await createWedding('rsvp');
    config.zeroCost=true;
    config.promo=null;
    config.promoTest={weddingIds:new Set([discounted.id]),code:'SHAADI2000',id:promoId};
    const regular=await createWedding('rsvp');
    config.promoTest.weddingIds.add(regular.id);
    const regularResponse=await request(regular.id,regular.owner,'purchase');
    assert.equal(regularResponse.status,200);
    const [regularReceipt]=await ledger.list(regular.id);
    assert.equal(regularReceipt.discount_id,null);
    assert.equal(regularReceipt.zero_cost_test,false);
    assert.equal(mockTransactions.get(regularReceipt.transaction_id).details.totals.grand_total,'500000');
    const discountBasic=await createWedding('basic');
    assert.equal((await request(discounted.id,discounted.owner,'purchase','WRONG')).status,400);
    assert.equal((await request(discountBasic.id,discountBasic.owner,'purchase','SHAADI2000')).status,400);
    assert.equal((await ledger.list(discounted.id)).length,0);
    const promoResult=await request(discounted.id,discounted.owner,'purchase','shaadi2000');
    assert.equal(promoResult.status,200);
    assert.equal((await promoResult.json()).purchase.discountAmount,200000);
    const [promoReceipt]=await ledger.list(discounted.id);
    assert.equal(promoReceipt.discount_id,promoId);
    assert.equal(promoReceipt.catalog_amount,500000);
    const promoTxn=mockTransactions.get(promoReceipt.transaction_id);
    assert.equal(promoTxn.details.totals.grand_total,'300000');
    const promoDone=complete(promoTxn);
    assert.equal(completedPaymentMatches(promoReceipt,promoTxn),true);
    assert.equal(completedPaymentMatches(promoReceipt,{...promoTxn,discount_id:id('dsc_')}),false);
    assert.equal(completedPaymentMatches(promoReceipt,{...promoTxn,details:{totals:{...promoTxn.details.totals,total:'100'}}}),false);
    assert.equal((await deliver(promoDone)).status,200);
    assert.equal((await weddingRow(discounted.id)).status,'published');
    assert.equal((await ledger.list(discounted.id))[0].paid_amount,300000);

    const paidBasicPilot = await createWedding('basic','published','paid');
    const paidBasicCustomer = await createWedding('basic','published','paid',false);
    const paidBasicRow = await weddingRow(paidBasicPilot.id);
    await assert.rejects(ledger.reserve(paidBasicRow,'upgrade',upgradePrice,400000,false,randomUUID(),promoId,200000,20), {code:'22023'});
    const existingPromoReceipts = await ledger.list(discounted.id);
    const upgradeDiscountMigration = await sql('add_paddle_live_upgrade_discount.sql');
    await db.query(upgradeDiscountMigration); await db.query(upgradeDiscountMigration);
    assert.deepEqual(await ledger.list(discounted.id),existingPromoReceipts);
    assert.deepEqual(await weddingRow(paidBasicPilot.id),paidBasicRow);
    await assert.rejects(ledger.reserve(paidBasicRow,'upgrade',upgradePrice,400000,false,randomUUID(),promoId,240000,20), {code:'22023'});
    const percentageMigration = await sql('allow_paddle_percentage_upgrade_totals.sql');
    await db.query(percentageMigration); await db.query(percentageMigration);
    assert.deepEqual(await ledger.list(discounted.id),existingPromoReceipts);
    const upgradeTestEnv = {...env,PADDLE_LIVE_PROMO_CODE:'SHAADI2000',PADDLE_LIVE_PROMO_DISCOUNT_ID:promoId,
      PADDLE_LIVE_UPGRADE_PROMO_TEST_WEDDING_ID:paidBasicPilot.id};
    assert.equal(readLiveCheckoutConfig({...upgradeTestEnv,PADDLE_LIVE_PROMO_PERCENT:'100'}).upgradePromo,null);
    const futurePromo = readLiveCheckoutConfig({...upgradeTestEnv,PADDLE_LIVE_PROMO_CODE:'CELEBRATE25',PADDLE_LIVE_PROMO_PERCENT:'25'});
    assert.equal(futurePromo.publicPromo.total,375000);
    assert.equal(futurePromo.upgradePromo.total,300000);
    config.upgradePromo = readLiveCheckoutConfig(upgradeTestEnv).upgradePromo;
    assert.equal(config.upgradePromo.total,240000);
    assert.equal((await request(paidBasicCustomer.id,paidBasicCustomer.owner,'upgrade','SHAADI2000',undefined,'apply_discount')).status,404);
    assert.equal((await ledger.list(paidBasicCustomer.id)).length,0);
    const initialUpgrade = (await (await request(paidBasicPilot.id,paidBasicPilot.owner)).json()).upgrade;
    assert.equal(initialUpgrade.amount,400000);
    assert.equal(initialUpgrade.discountAvailable,true);
    assert.equal(initialUpgrade.zeroCost,false);
    assert.equal((await request(paidBasicPilot.id,paidBasicPilot.owner,'upgrade','UPITEST60',undefined,'apply_discount')).status,400);
    const applyUpgrade = await request(paidBasicPilot.id,paidBasicPilot.owner,'upgrade','shaadi2000',undefined,'apply_discount');
    assert.equal(applyUpgrade.status,200);
    const appliedUpgrade = await applyUpgrade.json();
    assert.equal(appliedUpgrade.checkoutPath,undefined);
    assert.equal(appliedUpgrade.upgrade.amount-appliedUpgrade.upgrade.discountAmount,240000);
    const [pilotReceipt] = await ledger.list(paidBasicPilot.id);
    const pilotTransaction = mockTransactions.get(pilotReceipt.transaction_id);
    assert.equal(pilotTransaction.items[0].price.id,upgradePrice);
    assert.equal(pilotTransaction.details.totals.grand_total,'240000');
    const resumeUpgrade = await request(paidBasicPilot.id,paidBasicPilot.owner,'upgrade');
    assert.ok((await resumeUpgrade.json()).checkoutPath.startsWith('/checkout?_ptxn='));
    const upgradeDone = complete(pilotTransaction);
    assert.equal((await deliver(upgradeDone)).status,200);
    assert.equal((await deliver(upgradeDone)).status,200);
    const upgradedPilot = await weddingRow(paidBasicPilot.id);
    assert.equal(upgradedPilot.package_type,'rsvp');
    assert.equal(upgradedPilot.payment_status,'paid');
    assert.equal(upgradedPilot.status,'published');
    const [pilotPaid] = await ledger.list(paidBasicPilot.id);
    assert.equal(pilotPaid.state,'completed');
    assert.equal(pilotPaid.paid_amount,240000);

    config.upgradePromo = readLiveCheckoutConfig({...upgradeTestEnv,PADDLE_LIVE_PUBLIC_ENABLED:'true',
      PADDLE_LIVE_UPGRADE_PROMO_TEST_WEDDING_ID:undefined}).upgradePromo;
    assert.equal(config.upgradePromo.testWeddingId,null);
    config.publicEnabled = true;
    const standardUpgrade = (await (await request(paidBasicCustomer.id,paidBasicCustomer.owner)).json()).upgrade;
    assert.equal(standardUpgrade.discountAvailable,true);
    const publicUpgrade = await request(paidBasicCustomer.id,paidBasicCustomer.owner,'upgrade','SHAADI2000',undefined,'apply_discount');
    assert.equal(publicUpgrade.status,200);
    const publicQuote = (await publicUpgrade.json()).upgrade;
    assert.equal(publicQuote.amount-publicQuote.discountAmount,240000);
    assert.equal(mockTransactions.get(publicQuote.transactionId).details.totals.grand_total,'240000');
    const canceledPublic = await request(paidBasicCustomer.id,paidBasicCustomer.owner,'upgrade',undefined,publicQuote.transactionId);
    assert.equal(canceledPublic.status,200);
    assert.equal((await weddingRow(paidBasicCustomer.id)).package_type,'basic');
    const [closedUpgrade] = await ledger.list(paidBasicCustomer.id);
    const canceledTxn = mockTransactions.get(publicQuote.transactionId);
    const staleQuote = {...canceledTxn,status:'draft',details:{totals:{...canceledTxn.details.totals,total:'220000',grand_total:'220000'}}};
    // Recreate a receipt incorrectly moved into review by the old ledger.
    await db.query('select shaadi_paddle_live.record_transaction($1,$2,$3,$4,null,now(),null,null,$5)',
      [closedUpgrade.request_id,canceledTxn.id,'review',220000,'discount_mismatch']);
    assert.equal((await ledger.list(paidBasicCustomer.id))[0].review_reason,'closed_payment_completed');
    const cancellationMigration = await sql('fix_paddle_unpaid_cancellation_review.sql');
    await db.query(cancellationMigration); await db.query(cancellationMigration);
    const refreshed = await request(paidBasicCustomer.id,paidBasicCustomer.owner);
    assert.equal((await refreshed.json()).upgrade.state,'available');
    assert.equal((await ledger.list(paidBasicCustomer.id))[0].paid_amount,null);
    assert.equal((await deliver(makeEvent('transaction.created',staleQuote))).status,200);
    assert.equal((await ledger.list(paidBasicCustomer.id))[0].state,'canceled');
    config.publicEnabled = false;

    const abandoned = await createWedding('rsvp');
    config.promoTest.weddingIds.add(abandoned.id);
    const abandonedResponse = await request(abandoned.id,abandoned.owner,'purchase','SHAADI2000');
    assert.equal(abandonedResponse.status,200);
    const [abandonedReceipt] = await ledger.list(abandoned.id);
    const abandonedTxn = mockTransactions.get(abandonedReceipt.transaction_id);
    abandonedTxn.payments = [{status:'action_required',created_at:new Date(Date.now()-3*86400000).toISOString()}];
    const canceledAbandoned = await request(abandoned.id,abandoned.owner,'purchase',undefined,abandonedReceipt.transaction_id);
    assert.equal(canceledAbandoned.status,200);
    assert.equal((await canceledAbandoned.json()).purchase.state,'available');
    assert.equal((await ledger.list(abandoned.id))[0].state,'canceled');
    const retryWithoutCoupon = await request(abandoned.id,abandoned.owner,'purchase','');
    assert.equal(retryWithoutCoupon.status,200);
    const [retryReceipt] = await ledger.list(abandoned.id);
    assert.equal(retryReceipt.discount_id,null);
    assert.equal(mockTransactions.get(retryReceipt.transaction_id).details.totals.grand_total,'500000');
    assert.equal((await weddingRow(abandoned.id)).payment_status,'unpaid');
    config.zeroCost=false;
    config.promo={code:'SHAADI2000',id:promoId};
    // The completed Pro purchase and upgrade both count toward the same cap.
    for (let n=2;n<20;n++) {
      const pendingPromo=await createWedding('rsvp');
      await ledger.reserve({id:pendingPromo.id,owner_id:pendingPromo.owner,package_type:'rsvp'},'purchase',proPrice,500000,false,randomUUID(),promoId);
    }
    const soldOut=await createWedding('rsvp');
    assert.equal((await request(soldOut.id,soldOut.owner,'purchase','SHAADI2000')).status,409);
    assert.equal((await ledger.list(soldOut.id)).length,0);

    const upiWedding=await createWedding('rsvp');
    config.upiTest={weddingId:upiWedding.id,code:'UPITEST60',id:upiId,total:6000,limit:1};
    assert.equal((await request(soldOut.id,soldOut.owner,'purchase','UPITEST60')).status,400);
    const upiResult=await request(upiWedding.id,upiWedding.owner,'purchase','UPITEST60');
    assert.equal(upiResult.status,200);
    assert.equal((await upiResult.json()).purchase.discountAmount,494000);
    const [upiReceipt]=await ledger.list(upiWedding.id);
    assert.equal(upiReceipt.discounted_total,6000);
    assert.equal(upiReceipt.zero_cost_test,false);
    const upiTxn=mockTransactions.get(upiReceipt.transaction_id);
    assert.equal(upiTxn.details.totals.grand_total,'6000');
    const upiDone=complete(upiTxn);
    assert.equal((await deliver(upiDone)).status,200);
    assert.equal((await deliver(upiDone)).status,200);
    assert.equal((await weddingRow(upiWedding.id)).status,'published');
    assert.equal((await ledger.list(upiWedding.id))[0].paid_amount,6000);
    await assert.rejects(ledger.reserve(await weddingRow(soldOut.id),'purchase',proPrice,500000,false,randomUUID(),upiId,6000,1),
      error=>error.code==='P0003');

    assert.equal((await deliver(complete({...canceledTxn}))).status,200);
    const [latePayment] = await ledger.list(paidBasicCustomer.id);
    assert.equal(latePayment.review_reason,'closed_payment_completed');
    assert.equal(latePayment.paid_amount,240000);
    config.publicEnabled = true;
    assert.equal((await (await request(paidBasicCustomer.id,paidBasicCustomer.owner)).json()).upgrade.state,'review');
    assert.equal((await weddingRow(paidBasicCustomer.id)).package_type,'basic');

    const internationalMigration = await sql('add_paddle_international_currency.sql');
    await db.query(internationalMigration); await db.query(internationalMigration);
    assert.equal((await ledger.list(basic.id)).find(row => row.purpose === 'purchase').catalog_amount, 100000);
    const internationalEnv = {...env, PADDLE_LIVE_PUBLIC_ENABLED:'true',PADDLE_LIVE_INTERNATIONAL_ENABLED:'true',
      PADDLE_LIVE_PROMO_CODE:'SHAADI2000',PADDLE_LIVE_PROMO_DISCOUNT_ID:id('dsc_')};
    for (const currency of ['USD','GBP','EUR']) {
      for (const [label,choice] of [['BASIC','basic'],['PRO','rsvp'],['UPGRADE','upgrade']]) {
        const priceId = id('pri_');
        internationalEnv[`PADDLE_LIVE_${currency}_${label}_PRICE_ID`] = priceId;
        catalog.set(priceId,price(priceId,marketPrices[currency][choice],currency));
      }
    }
    Object.assign(config,readLiveCheckoutConfig(internationalEnv),{weddingIds:config.weddingIds});
    const domesticAfterMigration = await createWedding('basic','draft','unpaid',false);
    const domestic = await request(domesticAfterMigration.id,domesticAfterMigration.owner,'purchase');
    assert.equal(domestic.status,200);
    const { purchase: domesticQuote } = await domestic.json();
    assert.equal(domesticQuote.currency,'INR');
    assert.equal(domesticQuote.amount,100000);
    assert.equal((await ledger.list(domesticAfterMigration.id))[0].catalog_amount,100000);
    const reprice = await createWedding('basic','draft','unpaid',false);
    const chooseUk = await request(reprice.id,reprice.owner,undefined,undefined,undefined,undefined,'GB',undefined,'IN');
    const ukQuote = await chooseUk.json();
    assert.equal(ukQuote.quote.currency,'GBP');
    assert.equal(ukQuote.purchase.amount,1900);
    const chooseFrance = await request(reprice.id,reprice.owner,undefined,undefined,undefined,undefined,'FR');
    const franceQuote = await chooseFrance.json();
    assert.equal(franceQuote.quote.currency,'EUR');
    assert.equal(franceQuote.purchase.amount,1900);
    assert.equal((await request(reprice.id,reprice.owner,'purchase',undefined,undefined,undefined,'FR','GBP',undefined,1900)).status,409);
    assert.equal((await request(reprice.id,reprice.owner,'purchase',undefined,undefined,undefined,'FR','EUR',undefined,1000)).status,409);
    assert.equal((await ledger.list(reprice.id)).length,0);
    const acceptFrance = await request(reprice.id,reprice.owner,'purchase',undefined,undefined,undefined,'FR','EUR',undefined,1900);
    assert.equal(acceptFrance.status,200);
    const acceptedQuote = await acceptFrance.json();
    assert.equal(mockTransactions.get(acceptedQuote.purchase.transactionId).currency_code,'EUR');
    const moved = await request(reprice.id,reprice.owner,'purchase',undefined,undefined,undefined,'GB','EUR');
    assert.equal(moved.status,409);
    assert.equal((await moved.json()).code,'quote_changed');
    const closed = await request(reprice.id,reprice.owner,'purchase',undefined,acceptedQuote.purchase.transactionId,undefined,'GB','EUR');
    assert.equal(closed.status,200);
    assert.equal((await closed.json()).purchase.currency,'GBP');
    for (const [country,currency] of [['US','USD'],['GB','GBP'],['FR','EUR'],['AE','USD']]) {
      const proBuyer = await createWedding('rsvp','draft','unpaid',false);
      const proResponse = await request(proBuyer.id,proBuyer.owner,'purchase','SHAADI2000',undefined,'apply_discount',country,currency);
      assert.equal(proResponse.status,200);
      const {purchase:proQuote} = await proResponse.json();
      assert.equal(proQuote.currency,currency);
      assert.equal(proQuote.amount,9900);
      assert.equal(proQuote.amount-proQuote.discountAmount,5940);
      const proTransaction = mockTransactions.get(proQuote.transactionId);
      assert.equal(proTransaction.details.totals.grand_total,'5940');
      assert.equal((await deliver(complete({...proTransaction,payments:[{status:'captured'}]}))).status,200);
      assert.equal((await weddingRow(proBuyer.id)).payment_status,'paid');

      const basicBuyer = await createWedding('basic','draft','unpaid',false);
      const basicResponse = await request(basicBuyer.id,basicBuyer.owner,'purchase',undefined,undefined,undefined,country,currency);
      const {purchase:basicQuote} = await basicResponse.json();
      assert.equal(basicQuote.currency,currency);
      assert.equal(basicQuote.amount,1900);
      assert.equal((await deliver(complete(mockTransactions.get(basicQuote.transactionId)))).status,200);
      const wrongCurrency = await request(basicBuyer.id,basicBuyer.owner,'upgrade','SHAADI2000',undefined,'apply_discount','IN','INR');
      assert.equal(wrongCurrency.status,409);
      const upgradeResponse = await request(basicBuyer.id,basicBuyer.owner,'upgrade','SHAADI2000',undefined,'apply_discount','IN',currency);
      assert.equal(upgradeResponse.status,200);
      const {upgrade:upgradeQuote} = await upgradeResponse.json();
      assert.equal(upgradeQuote.currency,currency);
      assert.equal(upgradeQuote.amount,8000);
      assert.equal(upgradeQuote.amount-upgradeQuote.discountAmount,4800);
      const internationalTxn = mockTransactions.get(upgradeQuote.transactionId);
      const upgradeEvent = complete({...internationalTxn,payments:[{status:'captured'}]});
      const internationalReceipt = (await ledger.list(basicBuyer.id)).find(row => row.purpose === 'upgrade');
      assert.equal(internationalReceipt.currency_code,currency);
      assert.equal(completedPaymentMatches(internationalReceipt, {...upgradeEvent.data,currency_code:'INR'}),false);
      assert.equal((await deliver(upgradeEvent)).status,200);
      assert.equal((await weddingRow(basicBuyer.id)).package_type,'rsvp');
    }

    const usdPilot = await createWedding('rsvp','draft','unpaid',false);
    const unrelatedUsdWedding = await createWedding('rsvp','draft','unpaid',false);
    config.usdCardTest = readLiveCheckoutConfig({...internationalEnv,
      PADDLE_LIVE_USD_TEST_WEDDING_ID:usdPilot.id,PADDLE_LIVE_USD_TEST_DISCOUNT_ID:usdTestId}).usdCardTest;
    assert.equal((await request(unrelatedUsdWedding.id,unrelatedUsdWedding.owner,'purchase','USDTEST70',undefined,'apply_discount','AE','USD')).status,400);
    assert.equal((await request(usdPilot.id,usdPilot.owner,'purchase','USDTEST70',undefined,'apply_discount','GB','GBP')).status,400);
    assert.equal((await request(usdPilot.id,usdPilot.owner,'purchase','USDTEST70',undefined,'apply_discount','IN','INR')).status,400);
    const usdPilotApply = await request(usdPilot.id,usdPilot.owner,'purchase','USDTEST70',undefined,'apply_discount','AE','USD');
    assert.equal(usdPilotApply.status,200);
    const {purchase:usdPilotQuote} = await usdPilotApply.json();
    assert.equal(usdPilotQuote.amount-usdPilotQuote.discountAmount,70);
    assert.equal(usdPilotQuote.currency,'USD');
    const usdPilotTxn = mockTransactions.get(usdPilotQuote.transactionId);
    assert.equal(usdPilotTxn.details.totals.grand_total,'70');
    await assert.rejects(ledger.reserve(await weddingRow(unrelatedUsdWedding.id),'purchase',
      config.internationalPrices.USD.rsvp,9900,false,randomUUID(),usdTestId,70,1,'USD'), {code:'P0003'});
    assert.equal((await deliver(complete({...usdPilotTxn,payments:[{status:'captured'}]}))).status,200);
    assert.equal((await weddingRow(usdPilot.id)).status,'published');
    assert.equal((await ledger.list(usdPilot.id))[0].paid_amount,70);

    assert.deepEqual(await weddingRow(manual.id),manualSnapshot);


  } finally {
    db.release();
    await pool.end();
  }
});
