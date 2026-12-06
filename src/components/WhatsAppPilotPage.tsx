import { useEffect, useState } from 'react';
import './AuthPage.css';
import './WhatsAppPilot.css';

interface PilotMessage {
  id: string;
  kind: 'invite' | 'reply';
  state: string;
  errorCode: number | null;
  createdAt: string;
  blocksRetry: boolean;
}

interface PilotState {
  webhookConfirmed: boolean;
  optedOut: boolean;
  recipientLastFour: string;
  inviteUrl: string;
  messages: PilotMessage[];
}

const labels: Record<string, string> = {
  submitting: 'Submitting',
  accepted: 'Accepted by Meta',
  unconfirmed: 'Outcome unconfirmed',
  cancelled: 'Cancelled',
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
  failed: 'Failed',
};

async function requestStatus(accessToken: string, send = false, signal?: AbortSignal): Promise<PilotState> {
  const result = await fetch('/api/whatsapp-pilot', {
    method: send ? 'POST' : 'GET',
    cache: 'no-store',
    signal,
    headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
    body: send ? JSON.stringify({ consentConfirmed: true, requestId: crypto.randomUUID() }) : undefined,
  });
  const data = await result.json().catch(() => null);
  if (!result.ok || !data || !Array.isArray(data.messages)) {
    throw new Error(data?.error ?? 'The WhatsApp pilot is unavailable.');
  }
  return data;
}

export default function WhatsAppPilotPage({ accessToken }: { accessToken: string }) {
  const [data, setData] = useState<PilotState | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void requestStatus(accessToken, false, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [accessToken]);

  async function update(send = false) {
    setBusy(true);
    setError('');
    if (send) setConsent(false);
    try {
      setData(await requestStatus(accessToken, send));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to check the pilot status.');
      if (send) {
        setData(null);
        try {
          setData(await requestStatus(accessToken));
        } catch {
          // Keep sending unavailable until the operator can refresh the status.
        }
      }
    } finally {
      setBusy(false);
    }
  }

  const inviteReserved = data?.messages.some((message) => message.kind === 'invite' && message.blocksRetry);
  return (
    <main className="auth-page">
      <section className="auth-card whatsapp-pilot">
        <p className="auth-eyebrow">Shaadi Nyota Admin</p>
        <h1>WhatsApp pilot</h1>
        {error && <p role="alert">{error}</p>}
        {data ? (
          <>
            <p className="auth-copy" role="status">
              Recipient ending in {data.recipientLastFour}. {data.optedOut
                ? 'Opted out. Sending is blocked.'
                : data.webhookConfirmed ? 'Production webhook confirmed.'
                  : 'Send Hi from the pilot phone to the Shaadi Nyota number, then refresh status.'}
            </p>
            <a href={data.inviteUrl} target="_blank" rel="noreferrer">Open the pilot invitation</a>
            {!data.optedOut && !inviteReserved && (
              <label className="whatsapp-pilot-consent">
                <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                This recipient agreed to receive this invitation on WhatsApp.
              </label>
            )}
            <div className="whatsapp-pilot-actions">
              <button className="auth-link-button" type="button"
                disabled={busy || !consent || data.optedOut || !data.webhookConfirmed || inviteReserved}
                onClick={() => void update(true)}>Send pilot invitation</button>
              <button className="auth-link-button" type="button" disabled={busy}
                onClick={() => void update()}>Refresh status</button>
            </div>
            <h2>Message history</h2>
            {data.messages.length === 0 ? <p>No pilot messages yet.</p> : (
              <ul className="whatsapp-pilot-history">
                {data.messages.map((message) => (
                  <li key={message.id}>
                    {message.kind === 'invite' ? 'Invitation' : 'Automatic reply'} · {labels[message.state] ?? message.state}
                    {message.errorCode ? ' (Meta code ' + message.errorCode + ')' : ''}
                    {' · '}<time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time>
                  </li>
                ))}
              </ul>
            )}
            {inviteReserved && !data.optedOut && (
              <p>Open the invitation on the pilot phone, send a reply, then send <strong>STOP</strong> to verify opt-out.</p>
            )}
          </>
        ) : busy ? <p role="status">Loading pilot status…</p> : (
          <button className="auth-link-button" type="button" onClick={() => void update()}>Refresh status</button>
        )}
        <a href="/admin">Back to Admin</a>
      </section>
    </main>
  );
}
