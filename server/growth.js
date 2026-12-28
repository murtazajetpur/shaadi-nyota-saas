import { createHmac } from 'node:crypto';
import { Pool } from 'pg';
import growthCampaigns from '../src/data/growthCampaigns.json' with { type: 'json' };

const uu = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const tx = /^txn_[a-z0-9]{26}$/;
const publicEvents = new Set(['marketing_visit','demo_open','demo_reveal','use_style','create_click','plan_select','support_click']);
const signedEvents = new Set(['signup_complete','draft_saved','checkout_start']);
const allowed = {
  source: growthCampaigns.sources,
  medium: ['organic_social','organic','referral','ai','ai_search','social'],
  campaign: ['sn30'],
  content: growthCampaigns.contentCodes,
  category: ['home','demo','guide'],
  style: ['envelope-opening','scroll-opening','palace-door-opening'],
  plan: ['basic','rsvp'],
  placement: ['home','demo','guide','demo_reveal','demo_closing'],
};
const value = (key, input) => allowed[key].includes(input) ? input : undefined;
function evidence(input) {
  const inputSource = typeof input?.source === 'string' ? input.source.trim().toLowerCase() : '';
  const aliases = growthCampaigns.sourceAliases;
  const source = value('source', Object.hasOwn(aliases, inputSource) ? aliases[inputSource] : inputSource);
  if (!source) return undefined;
  return { source, medium: value('medium',input.medium), campaign: value('campaign',input.campaign), content: value('content',input.content) };
}
export function normalizeGrowthEvent(input) {
  const event = input?.event;
  const session = uu.test(input?.session ?? '') ? input.session : undefined;
  if (publicEvents.has(event) || event === 'signup_start') {
    if (!uu.test(input.journey ?? '')) return null;
    const category = value('category', input.category);
    if (event !== 'signup_start' && !category) return null;
    return {
      event, journey: input.journey, session, category, first: evidence(input.first), latest: evidence(input.latest),
      style: value('style',input.style), plan: value('plan',input.plan), placement: value('placement',input.placement),
    };
  }
  if (!signedEvents.has(event)) return null;
  const journey = uu.test(input.journey ?? '') ? input.journey : undefined;
  if (event === 'signup_complete') return { event, journey, session: journey ? session : undefined };
  if (!uu.test(input.wedding ?? '') || (event === 'checkout_start' && !tx.test(input.transaction ?? ''))) return null;
  return { event, journey, session: journey ? session : undefined, wedding: input.wedding, transaction: event === 'checkout_start' ? input.transaction : undefined,
    consent: input.consent === 'denied' ? 'denied' : 'unknown' };
}

let pool;
function connect(env) {
  const host = env.GROWTH_DB_POOLER_HOST ?? env.PADDLE_LIVE_DB_POOLER_HOST ?? env.WHATSAPP_PILOT_DB_POOLER_HOST;
  const ca = env.GROWTH_DB_CA_PEM ?? env.PADDLE_LIVE_DB_CA_PEM ?? env.WHATSAPP_PILOT_DB_CA_PEM;
  const project = env.VITE_SUPABASE_URL?.match(/^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/)?.[1];
  if (!project || !env.GROWTH_DATABASE_PASSWORD || !ca || !/^[a-z0-9.-]+\.pooler\.supabase\.com$/.test(host ?? '')) return null;
  pool ??= new Pool({ host, port:6543, user:'shaadi_growth_ingest.' + project, database:'postgres',
    password:env.GROWTH_DATABASE_PASSWORD, ssl:{ca, rejectUnauthorized:true}, max:2, allowExitOnIdle:true,
    connectionTimeoutMillis:1700, query_timeout:1700 });
  return pool;
}
export async function ingestGrowth(request, env = process.env) {
  const response = status => new Response(null, {status, headers:{'Cache-Control':'private, no-store'}});
  if (request.method !== 'POST') return response(405);
  if (env.VERCEL_ENV !== 'production' || new URL(request.url).origin !== 'https://www.shaadinyota.com'
    || request.headers.get('origin') !== 'https://www.shaadinyota.com') return response(404);
  const secret = env.GROWTH_RATE_SECRET;
  const conn = secret?.length >= 32 ? connect(env) : null;
  if (!conn) return response(503);
  try {
    if (Number(request.headers.get('content-length')) > 2048) return response(413);
    const body = await request.text();
    if (body.length > 2048) return response(413);
    const event = normalizeGrowthEvent(JSON.parse(body));
    if (!event) return response(400);
    let actor = null;
    if (signedEvents.has(event.event)) {
      const token = request.headers.get('authorization');
      if (!token?.startsWith('Bearer ') || !env.VITE_SUPABASE_ANON_KEY) return response(401);
      const session = await fetch(env.VITE_SUPABASE_URL + '/auth/v1/user', { headers:{ authorization:token, apikey:env.VITE_SUPABASE_ANON_KEY },
        signal:AbortSignal.timeout(1700) });
      if (!session.ok) return response(401);
      actor = (await session.json()).id;
      if (!uu.test(actor ?? '')) return response(401);
    }
    const country = request.headers.get('x-vercel-ip-country');
    const address = request.headers.get('x-vercel-forwarded-for') ?? '';
    const key = createHmac('sha256', secret).update(new Date().toISOString().slice(0,10) + ':' + (address || 'unavailable')).digest('hex');
    const result = await conn.query('select shaadi_growth.record_event($1,$2,$3,$4) as recorded', [event,actor,key,country === 'IN' ? 'INR' : 'USD']);
    return response(result.rows[0]?.recorded ? 204 : 429);
  } catch (error) {
    if (error instanceof SyntaxError) return response(400);
    return response(503);
  }
}
