import { useEffect, useRef, useState } from 'react';
import AuthPage from './AuthPage';
import { useAuth } from '../context/authContextState';
import { getCheckoutState, loadLiveCheckout, onLiveCheckoutEvent, paddleLiveEnabled, type PaddleCheckoutState } from '../lib/paddleLive';

type CheckoutPhase = 'loading' | 'open' | 'pending' | 'verified' | 'review' | 'closed' | 'unavailable' | 'error';
const copy: Record<CheckoutPhase, string> = {
  loading: 'Checking your payment linkâ€¦',
  open: 'Complete your payment in the secure checkout.',
  pending: 'Waiting for Paddle to verify your payment.',
  verified: 'Payment verified. Your wedding dashboard is ready.',
  review: 'Your payment requires review. Contact Shaadi Nyota before paying again.',
  closed: 'Checkout closed. You can reopen it whenever you are ready.',
  unavailable: 'This payment link is no longer available. Return to your wedding dashboard.',
  error: 'Could not check your payment. Refresh its status before trying again.',
};

function CheckoutTransaction({ transactionId, token }: { transactionId: string; token: string }) {
  const [phase, setPhase] = useState<CheckoutPhase>('loading');
  const [checkout, setCheckout] = useState<PaddleCheckoutState | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const opened = useRef(false);
  const awaitingConfirmation = useRef(false);
  const refresh = () => setRefreshVersion(version => version + 1);

  useEffect(() => {
    const stop = onLiveCheckoutEvent(event => {
      if (event === 'checkout.loaded' && !awaitingConfirmation.current) setPhase('open');
      if (event === 'checkout.completed') {
        awaitingConfirmation.current = true;
        setPhase('pending');
        refresh();
      }
      if (event === 'checkout.closed' && !awaitingConfirmation.current) setPhase(previous => previous === 'verified' ? previous : 'closed');
      if (event === 'checkout.error' && !awaitingConfirmation.current) setPhase('error');
    });
    return stop;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const state = await getCheckoutState(transactionId, token, controller.signal);
        if (controller.signal.aborted) return;
        if (!state) { setPhase('unavailable'); return; }
        setCheckout(state);
        if (state.payment.state === 'verified') { setPhase('verified'); return; }
        if (state.payment.state === 'review') { setPhase('review'); return; }
        if (state.payment.state === 'available') { setPhase('unavailable'); return; }
        if (state.payment.state === 'pending' || awaitingConfirmation.current) { setPhase('pending'); return; }
        if (!opened.current) {
          if (!state.clientToken) throw new Error('Checkout token is missing.');
          opened.current = true;
          try { await loadLiveCheckout(state.clientToken); }
          catch (error) { opened.current = false; throw error; }
          if (!controller.signal.aborted && !awaitingConfirmation.current) {
            setPhase(previous => previous === 'closed' ? previous : 'open');
          }
        }
      } catch { if (!controller.signal.aborted) setPhase('error'); }
    })();
    return () => controller.abort();
  }, [transactionId, token, refreshVersion]);

  useEffect(() => {
    if (phase !== 'pending') return;
    const timer = window.setInterval(refresh, 4500);
    const stop = window.setTimeout(() => window.clearInterval(timer), 90000);
    return () => { window.clearInterval(timer); window.clearTimeout(stop); };
  }, [phase]);

  useEffect(() => {
    if (phase !== 'verified' || !checkout?.dashboardPath) return;
    const destination = checkout.dashboardPath;
    const timer = window.setTimeout(() => window.location.replace(destination), 1600);
    return () => window.clearTimeout(timer);
  }, [phase, checkout?.dashboardPath]);

  return (
    <>
      <p className="auth-copy" role={phase === 'error' || phase === 'review' ? 'alert' : 'status'}>{copy[phase]}</p>
      {(phase === 'closed' || phase === 'error') && <button className="dashboard-primary-btn secondary" type="button" onClick={() => window.location.reload()}>Reopen checkout</button>}
      {(phase === 'error' || phase === 'pending') && <button className="dashboard-primary-btn secondary" type="button" onClick={refresh}>Refresh payment status</button>}
      <p className="auth-switch"><a href={checkout?.dashboardPath ?? '/dashboard'}>Back to wedding dashboard</a></p>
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
            <p className="auth-copy" role="status">
              {!paddleLiveEnabled ? 'Online checkout is available only to selected test accounts.'
                : transactionId ? 'Checking your sign-inâ€¦' : 'Open a payment link from your wedding dashboard.'}
            </p>
            <p className="auth-switch"><a href="/dashboard">Back to wedding dashboard</a></p>
          </>
        )}
      </section>
    </main>
  );
}
