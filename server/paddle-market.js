import marketPrices from '../src/data/paddleMarketPrices.json' with { type: 'json' };

const eurozone = new Set([
  'AT', 'BE', 'BG', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR',
  'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK',
]);
const internationalCurrencies = ['USD', 'GBP', 'EUR'];

export function currencyForCountry(country) {
  if (country === 'IN') return 'INR';
  if (country === 'GB') return 'GBP';
  return eurozone.has(country) ? 'EUR' : 'USD';
}

export function internationalPaddlePrices(env, indiaPrices) {
  if (env.PADDLE_LIVE_INTERNATIONAL_ENABLED !== 'true') return null;
  const catalog = Object.fromEntries(internationalCurrencies.map(currency => [currency, {
    basic: env[`PADDLE_LIVE_${currency}_BASIC_PRICE_ID`],
    rsvp: env[`PADDLE_LIVE_${currency}_PRO_PRICE_ID`],
    upgrade: env[`PADDLE_LIVE_${currency}_UPGRADE_PRICE_ID`],
  }]));
  const ids = [...Object.values(indiaPrices), ...Object.values(catalog).flatMap(Object.values)];
  return ids.every(id => /^pri_[a-z0-9]{26}$/.test(id ?? '')) && new Set(ids).size === ids.length ? catalog : null;
}

export function indiaPaddlePrices(env) {
  return { basic: env.PADDLE_LIVE_BASIC_PRICE_ID, rsvp: env.PADDLE_LIVE_PRO_PRICE_ID, upgrade: env.PADDLE_LIVE_UPGRADE_PRICE_ID };
}

export function marketForRequest(request, internationalPrices, billingCountry) {
  const country = billingCountry || request.headers.get('x-vercel-ip-country');
  const currency = internationalPrices ? currencyForCountry(country) : 'INR';
  return { currency, amounts: marketPrices[currency] };
}
