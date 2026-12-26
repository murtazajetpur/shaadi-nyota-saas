import { indiaPaddlePrices, internationalPaddlePrices, marketForRequest } from '../server/paddle-market.js';

export default {
  fetch(request) {
    if (request.method !== 'GET') return new Response(null, { status: 405 });
    const env = process.env;
    const internationalPrices = env.VERCEL_ENV === 'production' && env.PADDLE_LIVE_ENABLED === 'true'
      && env.PADDLE_LIVE_PUBLIC_ENABLED === 'true' && internationalPaddlePrices(env, indiaPaddlePrices(env));
    const headers = { 'Cache-Control': 'private, no-store', 'Vercel-CDN-Cache-Control': 'no-store', Vary: 'X-Vercel-IP-Country' };
    if (!internationalPrices || !/^[A-Z]{2}$/.test(request.headers.get('x-vercel-ip-country') ?? '')) {
      return Response.json({ error: 'Pricing is currently unavailable.' }, { status: 503, headers });
    }
    return Response.json(marketForRequest(request, internationalPrices), { headers });
  },
};
