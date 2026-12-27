import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import handler from '../api/invite-preview.js';

test('share cards use the correct public, personalized and group routes without exposing private event data', async () => {
  const oldCwd=process.cwd();
  const tempRoot=await realpath(tmpdir());
  const directory=await mkdtemp(join(tempRoot,'shaadi-preview-'));
  const oldEnv={...process.env};
  const originalFetch=globalThis.fetch;
  const requests=[];
  const wedding={id:'fake-wedding',display_name:'Example & Couple'};
  const settings={whatsapp_preview_title:'<Example> Invitation',whatsapp_preview_description:'Wedding details',whatsapp_preview_image_src:'/assets/example.png'};
  try {
    await mkdir(join(directory,'dist'));
    await writeFile(join(directory,'dist','app-shell.html'),'<html><head><title>Shaadi Nyota</title></head><body>App</body></html>');
    process.chdir(directory);
    process.env.VITE_SUPABASE_URL='https://test.invalid';
    process.env.VITE_SUPABASE_ANON_KEY='test-key';
    process.env.VERCEL_PROJECT_PRODUCTION_URL='www.shaadinyota.com';
    globalThis.fetch=async (input,options)=>{
      const url=new URL(input);
      requests.push({path:url.pathname,params:url.searchParams,body:options.body&&JSON.parse(options.body)});
      if(url.pathname.endsWith('/weddings'))return Response.json(url.searchParams.get('slug')==='eq.example'?[wedding]:[]);
      if(url.pathname.endsWith('/wedding_settings'))return Response.json([settings]);
      return Response.json({wedding,settings,events:[{event_name:'Private event'}]});
    };
    async function render(query){
      let output;
      const headers={};
      const response={
        setHeader(key,value){headers[key]=value;},
        status(status){this.code=status;return this;},
        send(html){output=html;return this;},
      };
      await handler({query,headers:{}},response);
      assert.equal(response.code,200);
      assert.equal(headers['X-Robots-Tag'],'noindex, nofollow');
      assert.equal(headers['Cache-Control'],'private, no-store');
      assert.equal(headers['Referrer-Policy'],'no-referrer');
      return output;
    }
    const publicPage=await render({slug:'example'});
    assert.match(publicPage,/og:title" content="&lt;Example&gt; Invitation/);
    assert.match(publicPage,/og:url" content="https:\/\/www\.shaadinyota\.com\/example"/);
    assert.match(publicPage,/og:image" content="https:\/\/www\.shaadinyota\.com\/assets\/example\.png"/);
    assert.equal(requests[0].params.get('status'),'eq.published');
    assert.equal(requests[0].params.get('payment_status'),'eq.paid');
    assert.ok(!requests.some(request=>request.path.endsWith('/events')));
    const personalized=await render({slug:'example',guestCode:'personal-code'});
    assert.match(personalized,/example\/invite\/personal-code/);
    assert.deepEqual(requests.at(-1).body,{wedding_slug:'example',invite_code:'personal-code'});
    const group=await render({slug:'example',groupCode:'group-code'});
    assert.match(group,/example\/open\/group-code/);
    assert.equal(requests.at(-1).path,'/rest/v1/rpc/get_public_open_invitation_by_code');
    assert.deepEqual(requests.at(-1).body,{wedding_slug:'example',open_invite_code:'group-code'});
    assert.doesNotMatch(group,/Private event/);
    assert.match(group,/name="robots" content="noindex, nofollow"/);
    const oldRequests=requests.length;
    assert.doesNotMatch(await render({slug:'dashboard'}),/og:title/);
    assert.equal(requests.length,oldRequests);
    assert.doesNotMatch(await render({slug:'missing'}),/&lt;Example&gt;/);
  } finally {
    process.chdir(oldCwd);
    globalThis.fetch=originalFetch;
    for(const key of ['VITE_SUPABASE_URL','VITE_SUPABASE_ANON_KEY','VERCEL_PROJECT_PRODUCTION_URL']){
      if(oldEnv[key]===undefined)delete process.env[key];else process.env[key]=oldEnv[key];
    }
    const resolved=await realpath(directory);
    if(dirname(resolved)===tempRoot)await rm(resolved,{recursive:true,force:true});
  }
});
