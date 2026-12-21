import { useId, useState } from 'react';
import { packageDetails } from '../data/paymentConfig';
import { getPackageDisplayLabel } from '../data/sampleWeddingData';
import { formatPaddleAmount, type PaddlePayment, type PaddlePurpose } from '../lib/paddleLive';

export default function PaddleLivePayment({
  payment, busy, error, errorCode, clearError, restrictedTest, hasUnsavedChanges, openCheckout, refresh, changePlan, planChangeError,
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
  changePlan?: (packageType: 'basic' | 'rsvp') => Promise<void>;
  planChangeError?: string;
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
  const planKey = upgrade || payment.amount === 500000 ? 'rsvp' : 'basic';
  const plan = getPackageDisplayLabel(planKey);
  const [comparing, setComparing] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<'basic' | 'rsvp'>(planKey);
  const comparisonId = useId();
  const canChangePlan = Boolean(changePlan && !upgrade && payment.state === 'available');
  const showComparison = canChangePlan && comparing;
  const handleComparisonToggle = () => {
    setSelectedPlan(planKey);
    clearError();
    setComparing(value => !value);
  };
  return (
    <section className="manual-payment-card paddle-payment-card" aria-label={upgrade ? 'Pro upgrade' : 'Online payment'}>
      <div className="manual-payment-header">
        <div>
          <span className="manual-payment-eyebrow">{canChangePlan ? 'Selected plan' : 'Online payment'}{restrictedTest ? ' · restricted test' : ''}</span>
          <h3>{upgrade ? 'Upgrade to Pro' : plan + ' wedding website'}</h3>
          {canChangePlan && <p className="paddle-current-plan-summary">{packageDetails[planKey].summary}</p>}
        </div>
        <strong role="status">{verified ? 'Payment verified' : review ? 'Payment review required' : pending ? 'Confirmation pending' : canOpen ? 'Payment pending' : formatPaddleAmount(total)}</strong>
      </div>
      <div className="manual-payment-plan paddle-payment-price">
        <div>
          <span>{upgrade ? 'One-time upgrade' : verified ? 'Amount paid' : 'One-time payment'}</span>
          <strong>{formatPaddleAmount(total)}</strong>
        </div>
        {canChangePlan && <button type="button" className="dashboard-primary-btn secondary"
          aria-expanded={showComparison} aria-controls={showComparison ? comparisonId : undefined} disabled={busy}
          onClick={handleComparisonToggle}>{showComparison ? 'Close comparison' : 'Compare & change plan'}</button>}
      </div>
      {showComparison ? (
        <section className="paddle-plan-comparison" id={comparisonId} aria-label="Compare wedding plans">
          <div className="paddle-plan-comparison-heading">
            <h4>Compare your options</h4>
            <p>Choose the plan you prefer, then confirm the change. Payment is a separate step.</p>
          </div>
          <fieldset className="paddle-plan-options">
            <legend className="paddle-plan-sr-only">Select your wedding plan</legend>
            {(['basic', 'rsvp'] as const).map(option => {
              const details = packageDetails[option];
              const title = getPackageDisplayLabel(option);
              const current = option === planKey;
              return (
                <article key={option} className={'paddle-plan-option' + (option === selectedPlan ? ' selected' : '')}>
                  <label className="paddle-plan-option-label">
                    <input type="radio" name={comparisonId} value={option} checked={option === selectedPlan} disabled={busy}
                      onChange={() => { setSelectedPlan(option); clearError(); }} />
                    <span className="paddle-plan-option-name">
                      <strong>{title}</strong>
                      {current && <span className="paddle-plan-current">Current plan</span>}
                    </span>
                    <span className="paddle-plan-option-price">{details.priceLabel}<small>one time</small></span>
                  </label>
                  <ul className="paddle-plan-features">
                    {details.features.map(feature => <li key={feature}>{feature}</li>)}
                  </ul>
                </article>
              );
            })}
          </fieldset>
          {selectedPlan !== planKey && (
            <div className="paddle-plan-change-summary" role="status">
              <strong>Switch to {getPackageDisplayLabel(selectedPlan)} · {packageDetails[selectedPlan].priceLabel}</strong>
              <p>{selectedPlan === 'basic'
                ? 'Guest management, personalized invitations and RSVP reporting will be unavailable on Basic. Your saved wedding details and guest data will be retained.'
                : 'Pro includes guest management, personalized invitations and RSVP reporting. Your saved wedding details will be retained.'}</p>
            </div>
          )}
          {planChangeError && <p className="paddle-plan-error" role="alert">{planChangeError}</p>}
          {hasUnsavedChanges && <p>Save your wedding changes before confirming a different plan.</p>}
          <div className="paddle-plan-comparison-actions">
            <button type="button" className="dashboard-primary-btn secondary" disabled={busy} onClick={handleComparisonToggle}>Keep current plan</button>
            <button type="button" className="dashboard-primary-btn" disabled={busy || hasUnsavedChanges || selectedPlan === planKey}
              onClick={() => void changePlan?.(selectedPlan)}>
              {busy ? 'Changing plan…' : selectedPlan === planKey ? 'Confirm plan change' : 'Confirm change to ' + getPackageDisplayLabel(selectedPlan)}
            </button>
          </div>
        </section>
      ) : <>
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
      </>}
    </section>
  );
}
