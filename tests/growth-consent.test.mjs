import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as publicPages from '../src/lib/publicGrowthPages.ts';
import growthCampaigns from '../src/data/growthCampaigns.json' with { type: 'json' };

const source = await readFile(new URL('../src/lib/growthTracking.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source.replaceAll('import.meta.env', 'testEnv'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function harness({
  pathname = '/', origin = publicPages.siteOrigin, ready = 'true',
  search = '?utm_source=instagram&utm_medium=organic_social&utm_campaign=sn30&utm_content=palace_story&secret=private-token',
  referrer = 'https://chatgpt.com/private-conversation?secret=private-token',
} = {}) {
  const storage = new Map();
  const requests = [];
  const scripts = [];
  const window = { localStorage: {
    getItem: key => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  } };
  const location = { origin, pathname, search };
  const exports = {};
  runInNewContext(code, {
    exports, window, location, URL, URLSearchParams,
    require: name => name.endsWith('.json') ? { default: growthCampaigns } : publicPages,
    crypto: { randomUUID },
    testEnv: { PROD: true, VITE_GROWTH_PRODUCTION: 'true', VITE_GA4_MANUAL_EVENTS_READY: ready, VITE_GA4_MEASUREMENT_ID: 'G-9HDEC69BWC' },
    document: {
      referrer,
      head: { append: script => scripts.push(script) },
      createElement: () => ({}),
      cookie: '_ga=abc',
    },
    fetch: (url, request) => {
      requests.push({ url, body: JSON.parse(request.body) });
      return Promise.resolve();
    },
  });
  return { tracking: exports, requests, scripts, window, location, storage };
}

test('GA4 and attribution honour consent, safe dimensions and public document boundaries', () => {
  const h = harness();
  const page = { path: '/', title: publicPages.homeMetadata.title, category: 'home' };
  h.tracking.activateGrowthPage(page);
  h.tracking.setGrowthConsent('denied');
  h.tracking.activateGrowthPage(page);
  assert.equal(h.requests.length, 0);
  assert.equal(h.scripts.length, 0);

  h.tracking.setGrowthConsent('granted');
  h.tracking.activateGrowthPage(page);
  h.tracking.activateGrowthPage(page);
  h.tracking.trackGrowth('create_click', { plan: 'rsvp' });
  assert.equal(h.scripts.length, 1);
  assert.equal(h.scripts[0].src, 'https://www.googletagmanager.com/gtag/js?id=G-9HDEC69BWC');
  const queue = h.window.dataLayer;
  const boot = queue.slice(0, 4).map(args => args[0]);
  assert.equal(boot.join(','), 'consent,set,config,js');
  const config = queue.find(args => args[0] === 'config')[2];
  assert.equal(config.send_page_view, false);
  assert.equal(config.campaign_source, 'instagram');
  assert.equal(config.campaign_medium, 'organic_social');
  assert.equal(config.campaign_name, 'sn30');
  assert.equal(queue.filter(args => args[1] === 'page_view').length, 1);
  assert.equal(queue.find(args => args[1] === 'page_view')[2].page_referrer, 'https://chatgpt.com/');
  assert.doesNotMatch(JSON.stringify({ queue, requests: h.requests }), /private-token|private-conversation/);
  assert.equal(h.requests[0].body.first.source, 'instagram');

  h.tracking.activateGrowthPage(page, true);
  assert.equal(queue.filter(args => args[1] === 'page_view').length, 2);
  h.tracking.setGrowthConsent('denied');
  assert.equal(h.window['ga-disable-G-9HDEC69BWC'], true);
  assert.equal(h.storage.has('sn-growth-journey'), false);
  const denied = queue.length;
  h.tracking.trackGrowth('create_click');
  assert.equal(queue.length, denied);
  h.tracking.setGrowthConsent('granted');
  h.tracking.activateGrowthPage(page);
  h.tracking.trackGrowth('create_click');
  assert.equal(h.window['ga-disable-G-9HDEC69BWC'], false);
  assert.equal(queue.filter(args => args[1] === 'page_view').length, 2);
  const beforePrivate = h.requests.length;
  h.location.pathname = '/wedding/invite/private-code';
  h.tracking.activateGrowthPage(page);
  h.tracking.trackGrowth('create_click');
  assert.equal(h.requests.length, beforePrivate);
});

test('preview and unverified Google stream settings cannot load the production tag', () => {
  const page = { path: '/', title: publicPages.homeMetadata.title, category: 'home' };
  for (const options of [{ origin: 'https://preview.example.test' }, { ready: 'false' }]) {
    const h = harness(options);
    h.tracking.setGrowthConsent('granted');
    h.tracking.activateGrowthPage(page);
    assert.equal(h.scripts.length, 0);
    if (options.origin) assert.equal(h.requests.length, 0);
  }
});

test('campaign and referrer evidence use allowlisted source, medium and context', () => {
  for (const [input, source, medium, safeReferrer] of [
    [{search:'?utm_source=Instagram&utm_campaign=sn30&experiment=private-token',referrer:''},'instagram','organic_social',publicPages.siteOrigin+'/'],
    [{search:'',referrer:'https://www.google.co.uk/search?q=private-token'},'google','organic','https://www.google.com/'],
    [{search:'',referrer:'https://chat.openai.com/private-token'},'chatgpt','referral','https://chatgpt.com/'],
    [{search:'?utm_source=claude&utm_medium=ai',referrer:'https://claude.ai/private-token'},'claude','ai','https://claude.ai/'],
    [{search:'?utm_source=CHATGPT.COM',referrer:''},'chatgpt','ai',publicPages.siteOrigin+'/'],
    [{search:'?utm_source=CHAT.OPENAI.COM',referrer:''},'chatgpt','ai',publicPages.siteOrigin+'/'],
    [{search:'?utm_source=CLAUDE.AI',referrer:''},'claude','ai',publicPages.siteOrigin+'/'],
    [{search:'?utm_source=other&utm_medium=referral',referrer:''},'other','referral',publicPages.siteOrigin+'/'],
    [{search:'?utm_source=private-token',referrer:'https://chatgpt.com.evil.test/private-token'},'direct',undefined,publicPages.siteOrigin+'/'],
    [{search:'',referrer:publicPages.siteOrigin+'/couple/invite/private-token'},'direct',undefined,publicPages.siteOrigin+'/'],
  ]) {
    const h = harness(input);
    h.tracking.setGrowthConsent('granted');
    h.tracking.activateGrowthPage({path:'/',title:'private-token',category:'home'});
    const config = h.window.dataLayer.find(args=>args[0]==='config')[2];
    assert.equal(h.requests[0].body.first.source,source);
    assert.equal(h.requests[0].body.first.medium,medium);
    assert.equal(config.page_referrer,safeReferrer);
    assert.equal(config.page_title,publicPages.homeMetadata.title);
    assert.doesNotMatch(JSON.stringify([h.requests,h.window.dataLayer]),/private-token/);
  }
});


test('individual Instagram content stays in both the acquisition event and GA4 campaign', () => {
  const h = harness({ search: '?utm_source=instagram&utm_medium=organic_social&utm_campaign=sn30&utm_content=r01&qa_marker=private-token', referrer: '' });
  h.tracking.setGrowthConsent('granted');
  h.tracking.activateGrowthPage({ path:'/', title:publicPages.homeMetadata.title, category:'home' });
  const first=h.requests[0].body.first;
  assert.deepEqual(first,{source:'instagram',medium:'organic_social',campaign:'sn30',content:'r01'});
  const params=h.window.dataLayer.find(args=>args[1]==='page_view')[2];
  assert.equal(params.campaign_content,'r01');
  assert.equal(params.safe_content,'r01');
  assert.doesNotMatch(JSON.stringify([h.requests,h.window.dataLayer]),/private-token/);
});
