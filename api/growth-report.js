const id = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const discount = /^dsc_[a-z0-9]{26}$/;
const date = /^\d{4}-\d{2}-\d{2}$/;
const weddingEnvNames = [
  'PADDLE_LIVE_TEST_WEDDING_IDS','PADDLE_LIVE_PROMO_TEST_WEDDING_ID','PADDLE_LIVE_PROMO_TEST_WEDDING_IDS',
  'PADDLE_LIVE_UPGRADE_PROMO_TEST_WEDDING_ID','PADDLE_LIVE_UPI_TEST_WEDDING_ID','PADDLE_LIVE_USD_TEST_WEDDING_ID',
  'GROWTH_EXCLUDED_WEDDING_IDS',
];

export default {
  async fetch(request) {
    const env = process.env;
    const url = new URL(request.url);
    const response = (status, body) => Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'}});
    if (request.method !== 'GET') return response(405, {error:'Method not allowed.'});
    if (env.VERCEL_ENV !== 'production' || url.origin !== 'https://www.shaadinyota.com') return response(404,{error:'Reports are available on the production admin dashboard.'});
    const auth = request.headers.get('authorization');
    if (!auth?.startsWith('Bearer ')) return response(401,{error:'Sign in to view the report.'});
    const start = url.searchParams.get('start');
    const end = url.searchParams.get('end');
    if (!date.test(start ?? '') || !date.test(end ?? '')) return response(400,{error:'Choose a valid date range.'});
    if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) return response(503,{error:'Reporting is unavailable.'});
    const excludedWeddings = [...new Set(weddingEnvNames.flatMap(key=>(env[key] ?? '').split(',').map(value=>value.trim().toLowerCase())).filter(value=>id.test(value)))];
    const excludedDiscounts = [env.PADDLE_LIVE_UPI_TEST_DISCOUNT_ID,env.PADDLE_LIVE_USD_TEST_DISCOUNT_ID].filter(value=>discount.test(value ?? ''));
    try {
      const result = await fetch(env.VITE_SUPABASE_URL + '/rest/v1/rpc/growth_report', {
        method:'POST', headers:{authorization:auth,apikey:env.VITE_SUPABASE_ANON_KEY,'content-type':'application/json'},
        signal:AbortSignal.timeout(4500),
        body:JSON.stringify({start_day:start,end_day:end,excluded_weddings:excludedWeddings,excluded_discounts:excludedDiscounts}),
      });
      if (result.ok) return response(200,await result.json());
      if ([401,403].includes(result.status)) return response(result.status,{error:'Admin access is required.'});
      if (result.status===400) return response(400,{error:'Choose a valid range of up to 367 days.'});
      return response(503,{error:'Reporting is unavailable. Check the reporting migration.'});
    } catch { return response(503,{error:'Could not load the report. Try again.'}); }
  },
};
