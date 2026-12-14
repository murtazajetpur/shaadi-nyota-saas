import { useEffect, useState } from 'react';
import AuthPage from './AuthPage';
import { useAuth } from '../context/AuthContext';
import { loadSandboxCheckout, onSandboxCheckoutEvent, paddleSandboxEnabled } from '../lib/paddleSandbox';

type CheckoutLinkResponse = {
    state: 'open' | 'pending' | 'verified' | 'ineligible';
    dashboardPath: string;
    clientToken?: string;
};
type CheckoutStatus = 'loading' | 'open' | 'pending' | 'verified' | 'closed' | 'ineligible' | 'error';

const statusCopy: Record<CheckoutStatus, string> = {
    loading: 'Opening Paddle Checkout…',
    open: 'Follow the instructions in Paddle Checkout to complete the UPI test.',
    pending: 'Payment submitted. Your dashboard will update after confirmation.',
    verified: 'This sandbox payment has been verified.',
    closed: 'Checkout closed. Reopen it to continue the test.',
    ineligible: 'This link is unavailable. Open a new sandbox checkout from your dashboard.',
    error: 'The sandbox checkout could not open. Try again or return to your dashboard.',
};

function CheckoutTransaction({ transactionId, accessToken }: { transactionId: string; accessToken: string }) {
    const [status, setStatus] = useState<CheckoutStatus>('loading');
    const [dashboardPath, setDashboardPath] = useState('/dashboard');

    useEffect(() => {
        const controller = new AbortController();
        const stopListening = onSandboxCheckoutEvent((name) => {
            if (name === 'checkout.loaded') setStatus('open');
            if (name === 'checkout.completed') setStatus('pending');
            if (name === 'checkout.closed') setStatus((previous) => previous === 'pending' ? previous : 'closed');
            if (name === 'checkout.error') setStatus('error');
        });

        async function openPaymentLink() {
            const params = new URLSearchParams({ transactionId });
            const response = await fetch('/api/paddle-sandbox?' + params, {
                headers: { Authorization: 'Bearer ' + accessToken },
                cache: 'no-store',
                signal: controller.signal,
            });
            if (!response.ok) {
                if (response.status === 404) {
                    setStatus('ineligible');
                    return;
                }
                throw new Error('Sandbox checkout lookup failed');
            }
            const checkout = await response.json() as CheckoutLinkResponse;
            if (controller.signal.aborted) return;
            setDashboardPath(checkout.dashboardPath);
            setStatus(checkout.state);
            if (checkout.state === 'open') {
                if (!checkout.clientToken) throw new Error('Sandbox client token missing');
                // Paddle.js reads _ptxn from the current page when it initializes.
                await loadSandboxCheckout(checkout.clientToken);
            }
        }

        void openPaymentLink().catch(() => {
            if (!controller.signal.aborted) setStatus('error');
        });
        return () => {
            controller.abort();
            stopListening();
        };
    }, [transactionId, accessToken]);

    return (
        <>
            <p className="auth-copy" role={status === 'error' ? 'alert' : 'status'}>{statusCopy[status]}</p>
            {(status === 'error' || status === 'closed') && (
                <p className="auth-switch">
                    <button type="button" className="auth-link-button" onClick={() => window.location.reload()}>
                        Reopen checkout
                    </button>
                </p>
            )}
            <p className="auth-switch"><a href={dashboardPath}>Back to wedding dashboard</a></p>
        </>
    );
}

export default function CheckoutPage() {
    const { loading, session } = useAuth();
    const transactionIds = new URLSearchParams(window.location.search).getAll('_ptxn');
    const transactionId = transactionIds.length === 1 && /^txn_[a-z0-9]{26}$/.test(transactionIds[0])
        ? transactionIds[0]
        : null;

    useEffect(() => {
        document.title = 'Sandbox Checkout | Shaadi Nyota';
    }, []);

    if (paddleSandboxEnabled && transactionId && !loading && !session?.access_token) {
        return <AuthPage mode="login" onSignedIn={() => window.location.reload()} />;
    }

    return (
        <main className="auth-page">
            <section className="auth-card" aria-labelledby="checkout-title">
                <p className="auth-eyebrow">Shaadi Nyota</p>
                <h1 id="checkout-title">Sandbox checkout</h1>
                {paddleSandboxEnabled && transactionId && session?.access_token ? (
                    <CheckoutTransaction transactionId={transactionId} accessToken={session.access_token} />
                ) : (
                    <>
                        <p className="auth-copy" role="status">
                            {!paddleSandboxEnabled ? 'Sandbox checkout is disabled on this preview.'
                                : transactionId ? 'Checking your sign-in…'
                                : 'Open a test payment link from your wedding dashboard.'}
                        </p>
                        <p className="auth-switch"><a href="/dashboard">Back to wedding dashboard</a></p>
                    </>
                )}
            </section>
        </main>
    );
}
