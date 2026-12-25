import { indiaPaddlePrices, internationalPaddlePrices, marketForRequest } from '../server/paddle-market.js';

export default {
  fetch(request) {
    if (request.method !== 'GET') return new Response(null, { status: 405 });
    const env = process.env;
    const internationalPrices = env.VERCEL_ENV === 'production' && env.PADDLE_LIVE_ENABLED === 'true'
      && env.PADDLE_LIVE_PUBLIC_ENABLED === 'true' && internationalPaddlePrices(env, indiaPaddlePrices(env));
    return Response.json(marketForRequest(request, internationalPrices),
      { headers: { 'Cache-Control': 'private, no-store' } });
  },
};
