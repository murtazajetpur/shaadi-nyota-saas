import { useState } from 'react';
import { formatPaddleAmount, type PaddlePayment, type PaddlePurpose } from '../lib/paddleLive';

export default function PaddleLivePayment({
  payment, busy, error, errorCode, clearError, restrictedTest, hasUnsavedChanges, openCheckout, refresh,
}: {
  payment: PaddlePayment;
  busy: boolean;
  error: string;
  errorCode?: string;
  restrictedTest?: boolean;
  clearError: () => void;
  hasUnsavedChanges: boolean;
  openCheckout: (purpose: PaddlePurpose, discountCode?: string, restartTransactionId?: string) => Promise<void>;
  refresh: () => void;
}) {
  const [discountCode, setDiscountCode] = useState('');
  const invalidDiscount = errorCode === 'invalid_discount';
  const upgrade = payment.purpose === 'upgrade';
  const verified = payment.state === 'verified';
  const review = payment.state === 'review';
  const pending = payment.state === 'pending';
  const canOpen = payment.state === 'available' || payment.state === 'open';
  const adjusted = Boolean(payment.adjustments?.length);
  const total = verified && payment.paidAmount != null ? payment.paidAmount : payment.zeroCost ? 0 : payment.amount - (payment.discountAmount ?? 0);
  const plan = upgrade || payment.amount === 500000 ? 'Pro' : 'Basic';
  return (
    <section className="manual-payment-card" aria-label={upgrade ? 'Pro upgrade' : 'Online payment'}>
      <div className="manual-payment-header">
        <div>
          <span className="manual-payment-eyebrow">Online payment{restrictedTest ? ' · restricted test' : ''}</span>
          <h3>{upgrade ? 'Upgrade to Pro' : plan + ' wedding website'}</h3>
        </div>
        <strong role="status">{verified ? 'Payment verified' : review ? 'Payment review required' : pending ? 'Confirmation pending' : formatPaddleAmount(total)}</strong>
      </div>
      <div className="manual-payment-plan">
        <span>{upgrade ? 'One-time upgrade' : 'One-time payment'}</span>
        <strong>{formatPaddleAmount(total)}</strong>
      </div>
      {payment.discountAmount && <p>Discount applied: {formatPaddleAmount(payment.discountAmount)} off.</p>}
      {payment.discountAvailable && payment.state === 'available' && (
        <label className="paddle-discount-field">
          Discount code (optional)
          <input type="text" value={discountCode} onChange={event => { setDiscountCode(event.target.value); if (invalidDiscount) clearError(); }}
            aria-invalid={invalidDiscount || undefined} placeholder="Enter discount code" maxLength={32} disabled={busy} autoComplete="off" />
          <small>Leave this blank to pay the regular price.</small>
          {invalidDiscount && <span role="alert">{error}</span>}
        </label>
      )}
      {payment.zeroCost && <p>A test discount reduces the checkout total to ₹0.</p>}
      {verified && <p>{upgrade ? 'Paddle verified the upgrade payment.' : 'Paddle verified the wedding payment.'} {payment.invoiceNumber && <span>Invoice {payment.invoiceNumber}.</span>}</p>}
      {review && <p>Contact Shaadi Nyota to review this payment before making another payment.</p>}
      {pending && <p>Waiting for payment confirmation. Refresh the status before trying again.</p>}
      {canOpen && <p>{upgrade ? 'Pro features are enabled after the payment is verified.' : 'Your wedding website will go live after payment is verified.'}</p>}
      {adjusted && <div className="manual-payment-instructions">
        <strong>Payment adjustments</strong>
        <ul>{payment.adjustments!.map((adjustment, index) => (
          <li key={adjustment.occurred_at + index}>{adjustment.action.replaceAll('_', ' ')} · {adjustment.status.replaceAll('_', ' ')}</li>
        ))}</ul>
        <p>Contact support for questions about a refund or adjustment.</p>
      </div>}
      {payment.canRestart && <p>Close an unpaid checkout to change your payment selection.</p>}
      {error && !invalidDiscount && <p role="alert">{error}</p>}
      {canOpen && hasUnsavedChanges && <p>Save your wedding changes before opening checkout.</p>}
      <div className="manual-payment-actions">
        {canOpen && (
          <button className="dashboard-primary-btn" type="button" disabled={busy || hasUnsavedChanges} onClick={() => void openCheckout(payment.purpose, payment.state === 'available' ? discountCode.trim() : undefined)}>
            {busy ? 'Opening checkout…' : payment.state === 'open' ? 'Resume checkout' : upgrade ? 'Pay for Pro upgrade' : 'Pay securely'}
          </button>
        )}
        {invalidDiscount && payment.state === 'available' && (
          <button className="dashboard-primary-btn secondary" type="button" disabled={busy || hasUnsavedChanges}
            onClick={() => { setDiscountCode(''); clearError(); void openCheckout(payment.purpose, ''); }}>
            Continue without discount code
          </button>
        )}
        {payment.canRestart && payment.transactionId && (
          <button className="dashboard-primary-btn secondary" type="button" disabled={busy}
            onClick={() => { setDiscountCode(''); void openCheckout(payment.purpose, undefined, payment.transactionId); }}>
            Close unpaid checkout
          </button>
        )}
        <button className="dashboard-primary-btn secondary" type="button" disabled={busy} onClick={refresh}>Refresh payment status</button>
      </div>
    </section>
  );
}
