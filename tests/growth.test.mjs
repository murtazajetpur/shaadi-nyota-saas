import growthCampaigns from '../src/data/growthCampaigns.json' with { type: 'json' };
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import robots from '../api/robots.js';
import missingGuide from '../api/guide-not-found.js';
import { normalizeGrowthEvent, ingestGrowth } from '../server/growth.js';
import { growthCsv } from '../src/lib/growthReports.ts';
import { catalogueDemo } from '../src/lib/publicGrowthPages.ts';

const migration = name => readFile(new URL('../supabase/' + name, import.meta.url),'utf8');

test('robots files have the right MIME, canonical site, and preview crawl policy', async () => {
  const before=process.env.VERCEL_ENV;
  try {
    process.env.VERCEL_ENV='production';
    const prod=robots.fetch();
    assert.match(prod.headers.get('content-type'), /^text\/plain/);
    assert.match(await prod.text(), /Sitemap: https:\/\/www\.shaadinyota\.com\/sitemap\.xml/);
    process.env.VERCEL_ENV='preview';
    assert.match(await robots.fetch().text(), /Disallow: \/\n/);
    assert.equal(missingGuide.fetch().status,404);
    assert.match(missingGuide.fetch().headers.get('x-robots-tag'), /noindex/);
  } finally { if (before === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV=before; }
});

test('only approved demo keys and growth dimensions can enter marketing reporting', async () => {
  assert.equal(catalogueDemo('/templates/classic-envelope').theme,'envelope-opening');
  assert.equal(catalogueDemo('/templates/scroll-opening').theme,'scroll-opening');
  assert.equal(catalogueDemo('/templates/palace-door-opening').theme,'palace-door-opening');
  assert.equal(catalogueDemo('/couple/invite/token'),undefined);
  const raw = {event:'demo_open',journey:randomUUID(),session:randomUUID(),category:'demo',style:'palace-door-opening',
    email:'private@example.test',url:'https://example.test/private-token',plan:'whatsapp',placement:'arbitrary',
    first:{source:'instagram',medium:'organic_social',campaign:'sn30',content:'palace_story'},
    latest:{source:'example@example.test',campaign:'name of customer'}};
  const normalized=normalizeGrowthEvent(raw);
  const out=JSON.stringify(normalized);
  assert.match(out,/palace_story/);
  assert.doesNotMatch(out,/private|whatsapp|arbitrary|example@example/);
  assert.equal(normalizeGrowthEvent({...raw,event:'payment_verified'}),null);
  assert.equal(normalizeGrowthEvent({...raw,category:'dashboard'}),null);
  assert.equal(normalizeGrowthEvent({event:'checkout_start',wedding:randomUUID(),transaction:'fake'}),null);
  const request=new Request('https://preview.shaadinyota.com/api/growth-event',{method:'POST'});
  assert.equal((await ingestGrowth(request,{VERCEL_ENV:'preview'})).status,404);
});

test('CSV follows the two tracker ranges and escapes formula text', () => {
  const fixture={daily:[{day:'2026-12-27',visits:1,demos:1,creates:1,signups:1,checkouts:1,new_paid:1,refunded:0}],sources:[
    {day:'2026-12-27',source:'=unsafe',content_code:'',currency_code:'USD',sessions:0,new_paid:1,net:-2599},
    {day:'2026-12-27',source:'social',content_code:'bio',currency_code:'',sessions:1,new_paid:0,net:null},
  ]};
  const daily=growthCsv(fixture,'daily');
  assert.equal(daily.split('\r\n')[0],'"Date","Buyer visits","Demo opens","Create clicks","Signups","Checkouts","New paid","Refunded"');
  const sources=growthCsv(fixture,'sources');
  assert.match(sources,/"'=unsafe"/);
  assert.match(sources,/,-25\.99,/);
  assert.match(sources,/"bio",1,0,"",,""/);
});

const port=Number(process.env.GROWTH_TEST_PG_PORT);
test('growth ledger uses verified receipts, refunds, original currencies and owner/admin access', {skip: !port && 'Set GROWTH_TEST_PG_PORT to an empty disposable PostgreSQL cluster'}, async () => {
  const pool=new Pool({host:'127.0.0.1',port,user:'postgres',database:'postgres'});
  const db=await pool.connect();
  try {
    await db.query(`create role anon; create role authenticated; create role service_role;
      create schema auth; create schema shaadi_paddle_live;
      create table auth.users(id uuid primary key, created_at timestamptz default now(),email_confirmed_at timestamptz default now());
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.who',true),'')::uuid $$;
      create table public.weddings(id uuid primary key,owner_id uuid,slug text,created_at timestamptz default now(),published_at timestamptz,package_type text);
      create function public.is_admin() returns boolean language sql stable as $$ select current_setting('test.admin',true)='yes' $$;
      create table shaadi_paddle_live.payments(transaction_id text primary key,wedding_id uuid,owner_id uuid,state text,paid_amount integer,zero_cost_test boolean,completed_at timestamptz,purpose text,original_plan text,currency_code text,discount_id text);
      create table shaadi_paddle_live.adjustments(adjustment_id text primary key,transaction_id text,action text,status text,total_minor integer,currency_code text,occurred_at timestamptz);`);
    for(const name of ['add_growth_attribution.sql','add_growth_reports.sql','add_growth_content_codes.sql']) {
      const sql=await migration(name);
      await db.query(sql);
      await db.query(sql);
    }
    const approved = await db.query('select bool_and(shaadi_growth.is_approved_content_code(code)) approved from unnest($1::text[]) codes(code)', [growthCampaigns.contentCodes]);
    assert.equal(approved.rows[0].approved, true);
    const alice=randomUUID(), other=randomUUID(), wedding=randomUUID(), internal=randomUUID(), rupee=randomUUID();
    const journey=randomUUID(), session=randomUUID();
    await db.query('insert into auth.users(id) values($1),($2)',[alice,other]);
    await db.query("insert into public.weddings(id,owner_id,slug,published_at,package_type) values($1,$2,'fixture-one',now(),'rsvp'),($3,$2,'fixture-test',null,'rsvp'),($4,$5,'fixture-inr',null,'basic')",[wedding,alice,internal,rupee,other]);
    await assert.rejects(db.query("insert into public.weddings(id,slug) values($1,'guides')",[randomUUID()]),{code:'22023'});
    const record=(payload,actor=null)=>db.query("select shaadi_growth.record_event($1,$2,$3,'USD') ok",[payload,actor,'a'.repeat(64)]);
    const publicVisit={event:'marketing_visit',journey,session,category:'demo',first:{source:'instagram',campaign:'sn30',content:'r01'}};
    await record(publicVisit);
    await assert.rejects(db.query("update shaadi_growth.journeys set latest_content='secret-value' where id=$1",[journey]),{code:'23514'});
    assert.equal(normalizeGrowthEvent({...publicVisit, first:{source:'CHAT.OPENAI.COM',content:'c02'}}).first.source,'chatgpt');
    assert.equal(normalizeGrowthEvent({...publicVisit, first:{source:'CLAUDE.AI',content:'s01'}}).first.content,'s01');
    // Returning from demo to homepage keeps the same buyer session.
    await record({...publicVisit,category:'home',first:{source:'direct'},latest:{source:'chatgpt',medium:'ai',campaign:'sn30',content:'c01'}});
    await record({...publicVisit,category:'home',first:{source:'direct'}});
    await record({...publicVisit,event:'demo_open'});
    await record({...publicVisit,event:'demo_open'});
    await record({...publicVisit,event:'demo_reveal'});
    await record({event:'create_click',journey,session,category:'demo',style:'palace-door-opening'});
    assert.equal((await record({event:'draft_saved',journey,wedding},other)).rows[0].ok,false);
    await record({event:'signup_complete',journey,session},alice);
    await record({event:'signup_complete',journey,session},alice);
    await record({event:'draft_saved',journey,session,wedding},alice);
    await record({event:'draft_saved',journey,session,wedding:rupee},other);
    const attribution = await db.query('select first_source,latest_source,campaign,content_code,latest_content from shaadi_growth.weddings where wedding_id=$1',[wedding]);
    assert.deepEqual(attribution.rows[0],{first_source:'instagram',latest_source:'chatgpt',campaign:'sn30',content_code:'r01',latest_content:'c01'});
    const otherAttribution = await db.query('select first_source,campaign,content_code from shaadi_growth.weddings where wedding_id=$1',[rupee]);
    assert.deepEqual(otherAttribution.rows[0],{first_source:'unknown',campaign:null,content_code:null});
    await db.query("select set_config('test.who',$1,false)",[alice]);
    assert.equal((await db.query("select public.growth_discovery($1,'chatgpt') answer",[wedding])).rows[0].answer,'chatgpt');
    assert.equal((await db.query("select public.growth_discovery($1,'skipped') answer",[wedding])).rows[0].answer,'chatgpt');
    await assert.rejects(db.query("select public.growth_discovery($1,'instagram')",[rupee]),{code:'42501'});
    await assert.rejects(db.query("select public.growth_report(current_date,current_date,'{}','{}')"),{code:'42501'});
    await db.query("select set_config('test.admin','yes',false)");
    await db.query(`insert into shaadi_paddle_live.payments values
      ('txn_usd',$1,$2,'completed',5900,false,now(),'purchase','basic','USD',null),
      ('txn_upgrade',$1,$2,'completed',8000,false,now(),'upgrade','basic','USD',null),
      ('txn_test',$3,$2,'completed',70,false,now(),'purchase','rsvp','USD','test-only'),
      ('txn_inr',$4,$5,'completed',100000,false,now(),'purchase','basic','INR',null)`,[wedding,alice,internal,rupee,other]);
    await record({event:'checkout_start',journey,session,wedding,transaction:'txn_usd'},alice);
    await record({event:'checkout_start',journey,session,wedding,transaction:'txn_usd'},alice);
    const report=async()=> (await db.query(`select public.growth_report((now() at time zone 'Asia/Kolkata')::date,(now() at time zone 'Asia/Kolkata')::date,'{}','{test-only}') as data`)).rows[0].data;
    await db.query("insert into shaadi_paddle_live.adjustments values('adj_part','txn_usd','refund','approved',1900,'USD',now())");
    const partial=await report();
    assert.equal(partial.daily[0].visits,1);
    assert.equal(partial.daily[0].demos,1);
    assert.equal(partial.daily[0].creates,1);
    assert.equal(partial.daily[0].signups,1);
    assert.equal(partial.daily[0].checkouts,1);
    assert.equal(partial.daily[0].new_paid,2);
    assert.equal(partial.daily[0].refunded,0);
    assert.equal(partial.sources.find(row=>row.currency_code==='USD').net,12000);
    assert.equal(partial.sources.find(row=>row.currency_code==='USD').source,'instagram');
    assert.equal(partial.sources.find(row=>row.currency_code==='USD').content_code,'r01');
    assert.match(growthCsv(partial,'sources'),/"instagram","r01"/);
    assert.equal(partial.sources.find(row=>row.currency_code==='INR').net,100000);
    assert.equal(partial.discovery.find(row=>row.answer==='chatgpt').paid,1);
    assert.equal(partial.sources.reduce((count,row)=>count+row.sessions,0),1);
    await db.query("insert into shaadi_paddle_live.adjustments values('adj_rest','txn_usd','refund','approved',4000,'USD',now()),('adj_upgrade','txn_upgrade','refund','approved',8000,'USD',now())");
    const refunded=await report();
    assert.equal(refunded.daily[0].refunded,1);
    assert.equal(refunded.sources.find(row=>row.currency_code==='USD').net,0);
    assert.equal(refunded.weekly.filter(row=>row.event==='retained_paid').reduce((sum,row)=>sum+row.count,0),1);
    const access=(await db.query("select has_table_privilege('authenticated','shaadi_growth.events','SELECT') as access")).rows[0].access;
    assert.equal(access,false);
  } finally { db.release(); await pool.end(); }
});
