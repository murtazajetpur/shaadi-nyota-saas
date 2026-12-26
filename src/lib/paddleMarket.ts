import { useEffect, useState } from 'react';

const locales = { INR: 'en-IN', USD: 'en-US', GBP: 'en-GB', EUR: 'en-IE' };
export type PaddleCurrency = keyof typeof locales;
export type MarketQuote = { currency: PaddleCurrency; amounts: Record<'basic' | 'rsvp' | 'upgrade', number>; country?: string | null };

export function formatRegionalPrice(amount: number, currency: PaddleCurrency, showDecimals = false) {
  return new Intl.NumberFormat(locales[currency], { style: 'currency', currency,
    minimumFractionDigits: showDecimals ? 2 : 0, maximumFractionDigits: 2 }).format(amount / 100);
}

export function usePaddleMarket(enabled = true) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; quote: MarketQuote | null }>();
  useEffect(() => {
    if (!enabled) return;
    const restore = (event: PageTransitionEvent) => { if (event.persisted) setAttempt(value => value + 1); };
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, [enabled]);
  useEffect(() => {
    if (!enabled) return;
    const preview = import.meta.env.DEV ? new URLSearchParams(window.location.search).get('currency') : null;
    const controller = new AbortController();
    const timeout = AbortSignal.timeout(10000);
    void fetch('/api/paddle-market' + (preview ? '?' + new URLSearchParams({ currency: preview }) : ''), {
      signal: AbortSignal.any([controller.signal, timeout]), cache: 'no-store',
    })
      .then(async response => {
        if (!response.ok) throw new Error('Pricing unavailable');
        const quote: MarketQuote = await response.json();
        if (!Object.hasOwn(locales, quote.currency)
          || ![quote.amounts?.basic, quote.amounts?.rsvp, quote.amounts?.upgrade].every(amount => Number.isSafeInteger(amount) && amount > 0)) {
          throw new Error('Invalid pricing');
        }
        if (!controller.signal.aborted) setResult({ attempt, quote });
      })
      .catch(() => { if (!controller.signal.aborted) setResult({ attempt, quote: null }); });
    return () => controller.abort();
  }, [enabled, attempt]);
  const current = enabled && result?.attempt === attempt ? result : undefined;
  return { quote: current?.quote, failed: current?.quote === null, retry: () => setAttempt(value => value + 1) };
}
