import { sandboxPaymentVerifiedLabel, type usePaddleSandboxPayment } from '../lib/paddleSandbox';

export default function PaddleSandboxPayment({
    payment, busy, error, openCheckout, refresh,
}: ReturnType<typeof usePaddleSandboxPayment>) {
    if (payment?.state === 'ineligible') return null;
    const canOpen = payment?.state === 'available' || payment?.state === 'open';
    return (
        <section className="manual-payment-card" aria-labelledby="paddle-sandbox-title">
            <div className="manual-payment-header">
                <div>
                    <span className="manual-payment-eyebrow">Paddle sandbox</span>
                    <h3 id="paddle-sandbox-title">₹10,000 UPI test</h3>
                </div>
                {payment?.state === 'verified' && <strong role="status">{sandboxPaymentVerifiedLabel}</strong>}
            </div>
            {payment?.state === 'verified' ? (
                <p>Paddle confirmed the ₹10,000 UPI test payment for this draft.</p>
            ) : (
                <>
                    <p>{!payment && !error ? 'Checking sandbox payment status…' : payment?.state === 'pending'
                        ? 'Waiting for Paddle to confirm the sandbox payment.'
                        : 'Use this test checkout to verify UPI for this draft wedding.'}</p>
                    {error && <p role="alert">{error}</p>}
                    <div className="manual-payment-actions">
                        {canOpen && <button className="dashboard-primary-btn" type="button" onClick={() => void openCheckout()} disabled={busy}>
                            {busy ? 'Opening checkout…' : payment?.state === 'open' ? 'Resume UPI test' : 'Test UPI payment'}
                        </button>}
                        <button className="dashboard-primary-btn secondary" type="button" disabled={busy}
                            onClick={() => void refresh()}>Refresh test status</button>
                    </div>
                </>
            )}
        </section>
    );
}
