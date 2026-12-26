import { useCallback, useEffect, useRef, useState } from 'react';
import type { PackageType, PaymentStatus, WeddingStatus } from '../data/sampleWeddingData';
import { formatRegionalPrice, type MarketQuote, type PaddleCurrency } from './paddleMarket';

export type PaddlePurpose = 'purchase' | 'upgrade';
export type PaddlePayment = {
  purpose: PaddlePurpose;
  state: 'available' | 'open' | 'pending' | 'verified' | 'review';
  amount: number;
  currency?: PaddleCurrency;
  plan?: PackageType;
  zeroCost: boolean;
  discountAvailable?: boolean;
  canRestart?: boolean;
  discountAmount?: number;
  transactionId?: string;
  paidAmount?: number;
  invoiceNumber?: string;
  completedAt?: string;
  adjustments?: Array<{
    action: string;
    status: string;
    total_minor: number | null;
    currency_code: string | null;
    occurred_at: string;
  }>;
};

export type WeddingControls = { packageType: PackageType; paymentStatus: PaymentStatus; status: WeddingStatus; publishedAt: string | null; slug: string };
export type PaddleDashboardState = {
  purchase: PaddlePayment | null;
  upgrade: PaddlePayment | null;
  wedding: WeddingControls;
  dashboardPath: string;
  checkoutPath?: string;
  canChangePlan?: boolean;
  restrictedTest?: boolean;
  quote: MarketQuote;
};
export type PaddleCheckoutState = {
  payment: PaddlePayment;
  dashboardPath: string;
  wedding: WeddingControls;
  clientToken?: string;
};

export const paddleLiveEnabled = import.meta.env.VITE_PADDLE_LIVE_ENABLED === 'true';

export const formatPaddleAmount = (amount: number, currency: PaddleCurrency = 'INR') =>
  formatRegionalPrice(amount, currency, true);

type PaymentAction = { action?: 'apply_discount'; purpose: PaddlePurpose; discountCode?: string; restartTransactionId?: string; expectedCurrency?: PaddleCurrency; expectedAmount?: number } | { action: 'change_plan'; packageType: 'basic' | 'rsvp' };

class PaymentRequestError extends Error {
  readonly code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

async function requestPayment<T>(query: URLSearchParams, token: string, action?: PaymentAction, signal?: AbortSignal): Promise<T | null> {
  const response = await fetch('/api/paddle-live?' + query, {
    method: action ? 'POST' : 'GET',
    cache: 'no-store',
    signal,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(action ? { body: JSON.stringify(action) } : {}),
  });
  if (!action && response.status === 404) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new PaymentRequestError(typeof data?.error === 'string' ? data.error : 'Could not verify the payment. Try refreshing its status.', data?.code);
  }
  return data as T;
}

export function getCheckoutState(transactionId: string, token: string, signal?: AbortSignal) {
  return requestPayment<PaddleCheckoutState>(new URLSearchParams({ transactionId }), token, undefined, signal);
}

type DashboardResult = { scope: string; data: PaddleDashboardState | null; error: string; errorCode?: string; errorPurpose?: PaddlePurpose };
export function useLivePaddlePayment(weddingId?: string, token?: string) {
  const [billingCountry, setBillingCountry] = useState(() => {
    const selected = new URLSearchParams(window.location.search).get('billingCountry');
    return selected && /^[A-Z]{2}$/.test(selected) ? selected : '';
  });
  const scope = paddleLiveEnabled && weddingId && token ? weddingId + ':' + token + ':' + billingCountry : '';
  const [result, setResult] = useState<DashboardResult | null>(null);
  const [activeMessage, setActiveMessage] = useState('');
  const busy = Boolean(activeMessage);
  const [refreshing, setRefreshing] = useState(0);
  const requestLock = useRef(false);
  const revision = useRef(0);
  const current = result?.scope === scope ? result : null;
  const refresh = useCallback(() => setRefreshing(version => version + 1), []);

  useEffect(() => {
    if (!scope || !weddingId || !token || requestLock.current) return;
    const controller = new AbortController();
    const version = ++revision.current;
    const query = new URLSearchParams(billingCountry ? { weddingId, billingCountry } : { weddingId });
    void requestPayment<PaddleDashboardState>(query, token, undefined, controller.signal)
      .then(data => {
        if (!controller.signal.aborted && version === revision.current) setResult({ scope, data, error: '' });
      })
      .catch(error => {
        if (!controller.signal.aborted && version === revision.current) {
          setResult(previous => ({
            scope, data: previous?.scope === scope ? previous.data : null, error: error instanceof Error ? error.message : 'Payment status unavailable.',
            errorCode: error instanceof PaymentRequestError ? error.code : undefined,
          }));
        }
      });
    return () => controller.abort();
  }, [scope, weddingId, token, refreshing, billingCountry]);

  const pending = current?.data?.purchase?.state === 'pending' || current?.data?.upgrade?.state === 'pending';
  useEffect(() => {
    if (!scope || !pending) return;
    const timer = window.setInterval(refresh, 7000);
    const stop = window.setTimeout(() => window.clearInterval(timer), 60000);
    return () => { window.clearInterval(timer); window.clearTimeout(stop); };
  }, [scope, pending, refresh]);

  async function submitAction(action: PaymentAction) {
    if (!scope || !weddingId || !token || requestLock.current) return;
    requestLock.current = true;
    setActiveMessage(action.action === 'apply_discount' ? 'Applying your discount…'
      : action.action === 'change_plan' ? 'Updating your plan…'
        : action.restartTransactionId ? 'Closing the unpaid checkout…' : 'Preparing secure checkout…');
    const version = ++revision.current;
    try {
      const query = new URLSearchParams(billingCountry ? { weddingId, billingCountry } : { weddingId });
      const data = await requestPayment<PaddleDashboardState>(query, token, action);
      if (version !== revision.current) return;
      setResult({ scope, data, error: '' });
      if (data?.checkoutPath && /^\/checkout\?_ptxn=txn_[a-z0-9]{26}$/.test(data.checkoutPath)) {
        window.location.assign(data.checkoutPath);
      }
    } catch (error) {
      if (version === revision.current) {
        setResult(previous => ({ scope, data: previous?.scope === scope ? previous.data : null, error: error instanceof Error ? error.message : 'Could not open checkout.',
          errorCode: error instanceof PaymentRequestError ? error.code : undefined, errorPurpose: 'purpose' in action ? action.purpose : undefined }));
      }
    } finally {
      requestLock.current = false;
      setActiveMessage('');
    }
  }

  const openCheckout = (purpose: PaddlePurpose, discountCode?: string, restartTransactionId?: string, expectedCurrency?: PaddleCurrency, expectedAmount?: number) =>
    submitAction({ purpose, discountCode, restartTransactionId, expectedCurrency, expectedAmount });
  const applyDiscount = (purpose: PaddlePurpose, discountCode: string, expectedCurrency?: PaddleCurrency, expectedAmount?: number) =>
    submitAction({ action: 'apply_discount', purpose, discountCode, expectedCurrency, expectedAmount });
  const changePlan = (packageType: 'basic' | 'rsvp') => submitAction({ action: 'change_plan', packageType });
  const clearError = () => setResult(previous => previous?.scope === scope ? { ...previous, error: '', errorCode: undefined, errorPurpose: undefined } : previous);

  return { data: scope ? current?.data ?? null : null, checking: Boolean(scope && !current), error: scope ? current?.error ?? '' : '',
    errorCode: current?.errorCode, errorPurpose: current?.errorPurpose, clearError, busy, activeMessage, openCheckout, applyDiscount, changePlan, refresh,
    setBillingCountry };
}

type LiveCheckoutEvent = {
  name: string;
  data?: {
    transaction_id?: string;
    custom_data?: { billing_country?: string } | null;
    customer?: { address?: { id?: string; country_code?: string } | null };
  };
};
type LivePaddle = {
  Checkout: { close: () => void };
  Initialize: (options: {
    token: string;
    checkout: { settings: { showAddDiscounts: boolean; allowDiscountRemoval: boolean } };
    eventCallback: (event: LiveCheckoutEvent) => void;
  }) => void;
};
let paddleLoader: Promise<void> | undefined;
const paddleEvents = new EventTarget();

export function closeLiveCheckout() {
  (window as Window & { Paddle?: LivePaddle }).Paddle?.Checkout.close();
}

export function onLiveCheckoutEvent(listener: (name: string, data: LiveCheckoutEvent['data']) => void) {
  const handler = (event: Event) => {
    const { name, data } = (event as CustomEvent<LiveCheckoutEvent>).detail;
    listener(name, data);
  };
  paddleEvents.addEventListener('checkout', handler);
  return () => paddleEvents.removeEventListener('checkout', handler);
}

// Paddle.js automatically opens the transaction in the _ptxn parameter.
// Load and initialize it only once the server authorizes that transaction.
export function loadLiveCheckout(token: string) {
  if (!token.startsWith('live_')) return Promise.reject(new Error('Invalid live checkout token.'));
  paddleLoader ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      script.remove();
      reject(new Error('Checkout could not load. Try again.'));
    };
    script.src = 'https://cdn.paddle.com/paddle/v2/paddle.js';
    script.async = true;
    script.onerror = fail;
    script.onload = () => {
      try {
        const paddle = (window as Window & { Paddle?: LivePaddle }).Paddle;
        if (!paddle) { fail(); return; }
        paddle.Initialize({
          token,
          checkout: { settings: { showAddDiscounts: false, allowDiscountRemoval: false } },
          eventCallback: event => {
            paddleEvents.dispatchEvent(new CustomEvent('checkout', { detail: event }));
          },
        });
        resolve();
      } catch { fail(); }
    };
    document.head.append(script);
  }).catch((error: unknown) => {
    paddleLoader = undefined;
    throw error;
  });
  return paddleLoader;
}
