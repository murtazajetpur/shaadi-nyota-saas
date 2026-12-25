import { useEffect, useState } from 'react';
import marketPrices from '../data/paddleMarketPrices.json';

export type PaddleCurrency = keyof typeof marketPrices;
export const regionalPrices = marketPrices;

export function formatRegionalPrice(amount: number, currency: PaddleCurrency, showDecimals = false) {
  const locale = { INR: 'en-IN', USD: 'en-US', GBP: 'en-GB', EUR: 'en-IE' }[currency];
  return new Intl.NumberFormat(locale, { style: 'currency', currency,
    minimumFractionDigits: showDecimals ? 2 : 0, maximumFractionDigits: 2 }).format(amount / 100);
}

export function usePaddleMarket() {
  const [currency, setCurrency] = useState<PaddleCurrency>('INR');
  useEffect(() => {
    let preview: string | null = null;
    if (import.meta.env.DEV) {
      const requested = new URLSearchParams(window.location.search).get('currency');
      if (requested && Object.hasOwn(marketPrices, requested)) sessionStorage.setItem('paddle-price-preview', requested);
      preview = sessionStorage.getItem('paddle-price-preview');
    }
    const controller = new AbortController();
    void fetch('/api/paddle-market' + (preview ? '?' + new URLSearchParams({ currency: preview }) : ''), { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(market => {
        const chosen = market?.currency;
        if (!controller.signal.aborted && typeof chosen === 'string' && Object.hasOwn(marketPrices, chosen)) {
          setCurrency(chosen as PaddleCurrency);
        }
      })
      .catch(() => { /* Retain the India price when localization is unavailable. */ });
    return () => controller.abort();
  }, []);
  return { currency, amounts: marketPrices[currency] };
}
