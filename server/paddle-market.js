import marketPrices from '../src/data/paddleMarketPrices.json' with { type: 'json' };

export function currencyForCountry(country) {
  return country === 'IN' ? 'INR' : 'USD';
}

export function internationalPaddlePrices(env, indiaPrices) {
  if (env.PADDLE_LIVE_INTERNATIONAL_ENABLED !== 'true') return null;
  const readPriceId = (currency, plan) => env[`PADDLE_LIVE_${currency}_${plan}_PRICE_ID`];
  const usd = { basic: readPriceId('USD', 'BASIC'), rsvp: readPriceId('USD', 'PRO'), upgrade: readPriceId('USD', 'UPGRADE') };
  const ids = [...Object.values(indiaPrices), ...Object.values(usd)];
  const validId = id => /^pri_[a-z0-9]{26}$/.test(id ?? '');
  if (!ids.every(validId) || new Set(ids).size !== ids.length) return null;
  const catalog = { USD: usd };
  // Keep known historical upgrade prices usable without requiring them for new sales.
  for (const currency of ['GBP', 'EUR']) {
    const upgrade = readPriceId(currency, 'UPGRADE');
    if (validId(upgrade) && !ids.includes(upgrade)) {
      catalog[currency] = { upgrade };
      ids.push(upgrade);
    }
  }
  return catalog;
}

export function indiaPaddlePrices(env) {
  return { basic: env.PADDLE_LIVE_BASIC_PRICE_ID, rsvp: env.PADDLE_LIVE_PRO_PRICE_ID, upgrade: env.PADDLE_LIVE_UPGRADE_PRICE_ID };
}

export function marketForRequest(request, internationalPrices) {
  const country = request.headers.get('x-vercel-ip-country');
  const currency = internationalPrices ? currencyForCountry(country) : 'INR';
  return { currency, amounts: marketPrices[currency] };
}
