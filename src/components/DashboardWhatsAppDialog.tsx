import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  dashboardWhatsAppLabel,
  requestDashboardWhatsApp,
  type DashboardWhatsAppGuest,
  type DashboardWhatsAppMessageType,
  type DashboardWhatsAppState,
} from '../lib/dashboardWhatsApp';

export default function DashboardWhatsAppDialog({
  weddingId, token, guest, state, messageType = 'invitation', allowSending = true, onChange, onClose,
}: {
  weddingId: string;
  token: string;
  guest: DashboardWhatsAppGuest;
  messageType?: DashboardWhatsAppMessageType;
  allowSending?: boolean;
  state: DashboardWhatsAppState;
  onChange: (state: DashboardWhatsAppState) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mustRefresh, setMustRefresh] = useState(false);
  const [error, setError] = useState('');
  const isReminder = messageType === 'reminder';
  const messages = isReminder ? state.reminders : state.invites;
  const message = messages?.find(({ guestId }) => guestId === guest.id);
  const canSend = allowSending && state.sendingEnabled && !message?.blocksRetry;

  useEffect(() => { dialog.current?.showModal(); }, []);

  async function update(invite?: { guestId: string; phone: string }) {
    setBusy(true);
    setError('');
    if (invite) setConsent(false);
    try {
      const result = await requestDashboardWhatsApp(weddingId, token, { invite: invite && { ...invite, messageType } });
      if (!result) throw new Error('WhatsApp sending is unavailable for this wedding.');
      onChange(result);
      setMustRefresh(false);
    } catch (failure) {
      setMustRefresh(true);
      setError(failure instanceof Error ? failure.message : 'Unable to check the WhatsApp status.');
    } finally {
      setBusy(false);
    }
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || mustRefresh || !consent || !canSend) return;
    void update({ guestId: guest.id, phone: guest.phone });
  }

  return (
    <dialog ref={dialog} aria-labelledby={heading} className="dashboard-whatsapp-dialog"
      onClose={onClose} onCancel={(event) => { if (busy) event.preventDefault(); }}>
      <form onSubmit={send}>
        <h2 id={heading}>{isReminder ? 'Send RSVP reminder' : 'Send with Shaadi Nyota'}</h2>
        <p>{guest.name} · {guest.phone}</p>
        {message && (
          <p role="status">
            {dashboardWhatsAppLabel(message.state)}
            {message.errorCode ? ' (Meta code ' + message.errorCode + ')' : ''}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {canSend && (
          <label className="dashboard-whatsapp-consent">
            <input type="checkbox" checked={consent} disabled={busy || mustRefresh}
              onChange={(event) => setConsent(event.target.checked)} />
            <span>{isReminder
              ? 'This guest agreed to receive RSVP reminders from Shaadi Nyota on WhatsApp.'
              : 'This guest agreed to receive this wedding invitation from Shaadi Nyota on WhatsApp.'}</span>
          </label>
        )}
        <div className="dashboard-whatsapp-dialog-actions">
          <button type="button" className="dashboard-primary-btn secondary" disabled={busy}
            onClick={() => dialog.current?.close()}>Close</button>
          <button type="button" className="dashboard-primary-btn secondary" disabled={busy}
            onClick={() => void update()}>Refresh status</button>
          {canSend && (
            <button type="submit" className="dashboard-primary-btn" disabled={busy || mustRefresh || !consent}>
              {isReminder ? 'Send reminder' : 'Send invitation'}
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
