import { useEffect, useRef, useState } from 'react';
import AuthPage from './AuthPage';
import PaymentProgress from './PaymentProgress';
import { useAuth } from '../context/authContextState';
import { closeLiveCheckout, getCheckoutState, loadLiveCheckout, onLiveCheckoutEvent, paddleLiveEnabled, type PaddleCheckoutState } from '../lib/paddleLive';

type CheckoutPhase = 'loading' | 'opening' | 'open' | 'pending' | 'delayed' | 'verified' | 'review' | 'closed' | 'billing_changed' | 'unavailable' | 'error';
const copy: Record<CheckoutPhase, string> = {
  loading: 'Checking your payment link…',
  opening: 'Opening secure checkout…',
  open: 'Complete your payment in the secure checkout.',
  pending: 'Confirming your payment with Paddle…',
  delayed: 'Payment confirmation is taking longer than expected. Check the status before trying to pay again.',
  verified: 'Payment verified. Your wedding dashboard is ready.',
  review: 'Your payment requires review. Contact Shaadi Nyota before paying again.',
  closed: 'Checkout closed. You can reopen it whenever you are ready.',
  billing_changed: 'Your billing country changed. Return to Plan & billing to review your new quote and close this unpaid checkout before continuing.',
  unavailable: 'This payment link is no longer available. Return to your wedding dashboard.',
  error: 'Could not check your payment. Refresh its status before trying again.',
};

function CheckoutTransaction({ transactionId, token }: { transactionId: string; token: string }) {
  const [phase, setPhase] = useState<CheckoutPhase>('loading');
  const [checkout, setCheckout] = useState<PaddleCheckoutState | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [revisedCountry, setRevisedCountry] = useState('');
  const opened = useRef(false);
  const checking = useRef(false);
  const awaitingConfirmation = useRef(false);
  const billingChanged = useRef(false);
  const refresh = () => setRefreshVersion(version => version + 1);

  useEffect(() => {
    const stop = onLiveCheckoutEvent((event, data) => {
      const quotedCountry = data?.custom_data?.billing_country;
      const address = data?.customer?.address;
      if (event === 'checkout.updated' && data?.transaction_id === transactionId
        && quotedCountry && address?.id && address.country_code && address.country_code !== quotedCountry
        && !billingChanged.current && !awaitingConfirmation.current) {
        billingChanged.current = true;
        setRevisedCountry(address.country_code);
        setPhase('billing_changed');
        closeLiveCheckout();
      }
      if (billingChanged.current && event !== 'checkout.completed') return;
      if (event === 'checkout.loaded' && !awaitingConfirmation.current) setPhase('open');
      if (event === 'checkout.completed' && !awaitingConfirmation.current) {
        awaitingConfirmation.current = true;
        setPhase('pending');
        refresh();
        closeLiveCheckout();
      }
      if (event === 'checkout.closed' && !awaitingConfirmation.current) setPhase(previous => previous === 'verified' ? previous : 'closed');
      if (event === 'checkout.error' && !awaitingConfirmation.current) setPhase('error');
    });
    return stop;
  }, [transactionId]);

  useEffect(() => {
    const controller = new AbortController();
    checking.current = true;
    void (async () => {
      try {
        const state = await getCheckoutState(transactionId, token, controller.signal);
        if (controller.signal.aborted) return;
        if (!state) { setPhase('unavailable'); return; }
        setCheckout(state);
        if (state.payment.state === 'verified') { setPhase('verified'); return; }
        if (state.payment.state === 'review') { setPhase('review'); return; }
        if (state.payment.state === 'pending' || awaitingConfirmation.current) {
          setPhase(previous => previous === 'delayed' ? previous : 'pending');
          return;
        }
        if (state.payment.state === 'available') { setPhase('unavailable'); return; }
        if (!opened.current) {
          if (!state.clientToken) throw new Error('Checkout token is missing.');
          opened.current = true;
          setPhase('opening');
          try { await loadLiveCheckout(state.clientToken); }
          catch (error) { opened.current = false; throw error; }
        }
      } catch {
        if (!controller.signal.aborted) setPhase(awaitingConfirmation.current ? 'delayed' : 'error');
      }
      finally { if (!controller.signal.aborted) checking.current = false; }
    })();
    return () => controller.abort();
  }, [transactionId, token, refreshVersion]);

  useEffect(() => {
    if (phase !== 'opening') return;
    const timer = window.setTimeout(() => setPhase(previous => previous === 'opening' ? 'error' : previous), 20000);
    return () => window.clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'pending') return;
    const timer = window.setInterval(() => { if (!checking.current) refresh(); }, 4500);
    const stop = window.setTimeout(() => setPhase(previous => previous === 'pending' ? 'delayed' : previous), 90000);
    return () => { window.clearInterval(timer); window.clearTimeout(stop); };
  }, [phase]);

  useEffect(() => {
    if (phase !== 'verified' || !checkout?.dashboardPath) return;
    const destination = checkout.dashboardPath;
    const timer = window.setTimeout(() => window.location.replace(destination), 1600);
    return () => window.clearTimeout(timer);
  }, [phase, checkout?.dashboardPath]);

  const progress = phase === 'loading' || phase === 'opening' || phase === 'pending';
  const dashboard = new URL(checkout?.dashboardPath ?? '/dashboard', window.location.origin);
  if (phase === 'billing_changed' && revisedCountry) {
    dashboard.searchParams.set('billingCountry', revisedCountry);
    dashboard.hash = 'workspace-billing';
  }

  return (
    <>
      {progress ? <PaymentProgress className="auth-copy">{copy[phase]}</PaymentProgress>
        : phase === 'verified' && checkout?.dashboardPath ? (
          <PaymentProgress className="auth-copy">Payment verified. Returning to your wedding dashboard…</PaymentProgress>
        ) : <p className="auth-copy" role={phase === 'error' || phase === 'review' ? 'alert' : 'status'}>{copy[phase]}</p>}
      {(phase === 'pending' || (phase === 'verified' && checkout?.dashboardPath)) && (
        <p className="auth-copy">Keep this page open. We’ll take you back to your wedding dashboard automatically.</p>
      )}
      {(phase === 'closed' || phase === 'error') && <button className="dashboard-primary-btn secondary" type="button" onClick={() => window.location.reload()}>Reopen checkout</button>}
      {(phase === 'error' || phase === 'pending' || phase === 'delayed') && (
        <button className="dashboard-primary-btn secondary" type="button" onClick={() => {
          if (phase === 'delayed') setPhase('pending');
          refresh();
        }}>Refresh payment status</button>
      )}
      <p className="auth-switch"><a href={dashboard.pathname + dashboard.search + dashboard.hash}>Back to wedding dashboard</a></p>
    </>
  );
}

export default function PaddleCheckoutPage() {
  const { loading, session } = useAuth();
  const transactionIds = new URLSearchParams(window.location.search).getAll('_ptxn');
  const transactionId = transactionIds.length === 1 && /^txn_[a-z0-9]{26}$/.test(transactionIds[0]) ? transactionIds[0] : null;
  useEffect(() => { document.title = 'Secure Checkout | Shaadi Nyota'; }, []);

  if (paddleLiveEnabled && transactionId && !loading && !session?.access_token) {
    return <AuthPage mode="login" onSignedIn={() => window.location.reload()} />;
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="checkout-title">
        <p className="auth-eyebrow">Shaadi Nyota</p>
        <h1 id="checkout-title">Secure checkout</h1>
        {paddleLiveEnabled && transactionId && session?.access_token ? (
          <CheckoutTransaction key={transactionId} transactionId={transactionId} token={session.access_token} />
        ) : (
          <>
            {paddleLiveEnabled && transactionId ? <PaymentProgress className="auth-copy">Checking your sign-in…</PaymentProgress>
              : <p className="auth-copy" role="status">{paddleLiveEnabled ? 'Open a payment link from your wedding dashboard.'
                : 'Online checkout is available only to selected test accounts.'}</p>}
            <p className="auth-switch"><a href="/dashboard">Back to wedding dashboard</a></p>
          </>
        )}
      </section>
    </main>
  );
}
