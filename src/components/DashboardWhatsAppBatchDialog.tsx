import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  dashboardWhatsAppLabel,
  requestDashboardWhatsApp,
  sendDashboardWhatsAppBatch,
  type DashboardWhatsAppBatchResult,
  type DashboardWhatsAppGuest,
  type DashboardWhatsAppMessageType,
  type DashboardWhatsAppState,
} from '../lib/dashboardWhatsApp';

export type WhatsAppBatchGuest = DashboardWhatsAppGuest & { excludedReason?: string };

export default function DashboardWhatsAppBatchDialog({ weddingId, token, guests, state, messageType, onChange, onClose }: {
  weddingId: string;
  token: string;
  guests: WhatsAppBatchGuest[];
  state: DashboardWhatsAppState;
  messageType: DashboardWhatsAppMessageType;
  onChange: (state: DashboardWhatsAppState) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const batch = useRef<AbortController | null>(null);
  const heading = useId();
  const [consent, setConsent] = useState(false);
  const [started, setStarted] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [results, setResults] = useState(new Map<string, DashboardWhatsAppBatchResult>());
  const statuses = messageType === 'reminder' ? state.reminders ?? [] : state.invites;
  const [initialAttempts] = useState(() => new Map(statuses.map(({ guestId, createdAt }) => [guestId, createdAt])));
  const eligible = guests.filter((guest) => !guest.excludedReason);
  const liveMessages = new Map(statuses.map((status) => [status.guestId, status]));

  useEffect(() => {
    dialog.current?.showModal();
    return () => batch.current?.abort();
  }, []);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (started || batch.current || !consent || !state.sendingEnabled || !eligible.length) return;

    const controller = new AbortController();
    batch.current = controller;
    setStarted(true);
    setIsSending(true);
    const message = await sendDashboardWhatsAppBatch({
      weddingId, token, guests: eligible, messageType, signal: controller.signal,
      onResult: (guestId, result, nextState) => {
        setResults((current) => new Map(current).set(guestId, result));
        if (nextState) onChange(nextState);
      },
    });
    batch.current = null;
    setIsSending(false);
    setNotice(message || 'Batch complete. Refresh status for delivery updates.');
  }

  async function refresh() {
    setRefreshError('');
    setRefreshing(true);
    try {
      const result = await requestDashboardWhatsApp(weddingId, token);
      if (!result) throw new Error('WhatsApp status is unavailable for this wedding.');
      onChange(result);
    } catch (error) {
      setRefreshError(error instanceof Error ? error.message : 'Could not refresh WhatsApp status.');
    } finally {
      setRefreshing(false);
    }
  }

  function statusFor(guest: WhatsAppBatchGuest) {
    if (guest.excludedReason) return guest.excludedReason;
    const result = results.get(guest.id);
    if (result?.kind === 'skipped') return result.reason;
    if (result?.kind === 'recorded') {
      const latest = liveMessages.get(guest.id);
      const invitation = latest && latest.createdAt !== initialAttempts.get(guest.id) ? latest : result.invitation;
      if (!invitation) return 'Outcome unconfirmed';
      const status = dashboardWhatsAppLabel(invitation.state);
      return invitation.errorCode ? status + ' (Meta code ' + invitation.errorCode + ')' : status;
    }
    return started && !isSending ? 'Not attempted' : 'Ready to send';
  }

  return (
    <dialog ref={dialog} aria-labelledby={heading} className="dashboard-whatsapp-dialog dashboard-whatsapp-batch"
      onClose={onClose} onCancel={(event) => { if (isSending) event.preventDefault(); }}>
      <form onSubmit={(event) => void send(event)}>
        <h2 id={heading}>{messageType === 'reminder' ? 'Send WhatsApp reminders' : 'Send WhatsApp invitations'}</h2>
        <p role="status">
          {isSending
            ? stopping ? 'Stopping after the current message…' : `${results.size} of ${eligible.length} processed. Keep this page open.`
            : started
              ? notice
              : `${eligible.length} ready to send · ${guests.length - eligible.length} skipped`}
        </p>
        <ul className="dashboard-whatsapp-recipient-list" aria-label="Selected guests" tabIndex={0}>
          {guests.map((guest) => (
            <li key={guest.id}>
              <strong>{guest.name}</strong>
              {guest.phone && <span>{guest.phone}</span>}
              <span>{statusFor(guest)}</span>
            </li>
          ))}
        </ul>
        {refreshError && <p role="alert">{refreshError}</p>}
        {!started && eligible.length > 0 && (
          <label className="dashboard-whatsapp-consent">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            <span>{messageType === 'reminder'
              ? 'Every guest marked ready agreed to receive an RSVP reminder from Shaadi Nyota on WhatsApp.'
              : 'Every guest marked ready agreed to receive this wedding invitation from Shaadi Nyota on WhatsApp.'}</span>
          </label>
        )}
        <div className="dashboard-whatsapp-dialog-actions">
          {isSending ? (
            <button type="button" className="dashboard-primary-btn secondary" disabled={stopping} onClick={() => {
              setStopping(true);
              batch.current?.abort();
            }}>Stop after current message</button>
          ) : (
            <>
              <button type="button" className="dashboard-primary-btn secondary" onClick={() => dialog.current?.close()}>
                Close
              </button>
              {started ? (
                <button type="button" className="dashboard-primary-btn secondary" disabled={refreshing}
                  onClick={() => void refresh()}>{refreshing ? 'Refreshing…' : 'Refresh status'}</button>
              ) : (
                <button type="submit" className="dashboard-primary-btn" disabled={!state.sendingEnabled || !consent || !eligible.length}>
                  Send {eligible.length} {messageType}{eligible.length === 1 ? '' : 's'}
                </button>
              )}
            </>
          )}
        </div>
      </form>
    </dialog>
  );
}
