import { useEffect, useState } from 'react';
import './AuthPage.css';
import './WhatsAppTestPage.css';

interface TestMessage {
  id: string;
  kind: 'welcome' | 'invite' | 'reply';
  state: string;
  errorCode: number | null;
  createdAt: string;
}

interface TestState {
  optedOut: boolean;
  chatOpen: boolean;
  recipientLastFour: string;
  inviteUrl: string;
  messages: TestMessage[];
}

const messageLabels: Record<TestMessage['kind'], string> = {
  welcome: 'Welcome message',
  invite: 'Sample invitation',
  reply: 'Automatic reply',
};

const stateLabels: Record<string, string> = {
  submitting: 'Submitting',
  accepted: 'Accepted by Meta',
  unconfirmed: 'Outcome unconfirmed',
  cancelled: 'Cancelled',
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
  failed: 'Failed',
};

async function requestTestState(
  accessToken: string,
  action?: { kind: 'welcome' | 'invite'; requestId: string },
  signal?: AbortSignal,
): Promise<TestState> {
  const result = await fetch('/api/whatsapp-test', {
    method: action ? 'POST' : 'GET',
    cache: 'no-store',
    signal,
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: action ? JSON.stringify(action) : undefined,
  });
  const data = await result.json().catch(() => null);
  if (!result.ok || !data || !Array.isArray(data.messages)) {
    throw new Error(data?.error ?? 'The test connection is unavailable. Check the preview settings.');
  }
  return data;
}

export default function WhatsAppTestPage({ accessToken }: { accessToken: string }) {
  const [data, setData] = useState<TestState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void requestTestState(accessToken, undefined, controller.signal).then(
      (result) => { if (!controller.signal.aborted) setData(result); },
      (failure: Error) => { if (!controller.signal.aborted) setError(failure.message); },
    );
    return () => controller.abort();
  }, [accessToken]);

  const update = async (kind?: 'welcome' | 'invite') => {
    setBusy(true);
    setError('');
    try {
      setData(await requestTestState(accessToken, kind ? { kind, requestId: crypto.randomUUID() } : undefined));
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Unable to check the outcome.';
      setError(kind ? `${message} Refresh status before sending again.` : message);
      if (kind) {
        try {
          setData(await requestTestState(accessToken));
        } catch {
          // Keep the error visible so the operator can refresh manually.
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-card whatsapp-test-card">
        <p className="auth-eyebrow">Shaadi Nyota Admin</p>
        <h1>WhatsApp test</h1>
        <p className="auth-copy">Send a sample invitation through Meta’s test sender.</p>
        {error && <p role="alert">{error}</p>}
        {data ? (
          <>
            <p className="auth-copy" role="status">
              Test recipient ending in {data.recipientLastFour}. {data.optedOut
                ? 'Opted out. Test sends are blocked.'
                : data.chatOpen ? 'The test chat is ready.' : 'Reply to the welcome message to open the test chat.'}
            </p>
            <ol className="whatsapp-test-steps">
              <li><button className="auth-link-button" type="button" disabled={busy || data.optedOut}
                onClick={() => void update('welcome')}>Send welcome message</button></li>
              <li>Reply on your phone, then refresh status.</li>
              <li><button className="auth-link-button" type="button" disabled={busy || data.optedOut || !data.chatOpen}
                onClick={() => void update('invite')}>Send test invite</button></li>
              <li>Open the sample link, reply to try the automatic response, then reply <strong>STOP</strong> to test opt-out.</li>
            </ol>
            <p><a href={data.inviteUrl} target="_blank" rel="noreferrer">Open sample invitation</a></p>
            <h2>Message history</h2>
            {data.messages.length === 0 ? <p>No test messages yet.</p> : (
              <ul className="whatsapp-test-history">
                {data.messages.map((message) => (
                  <li key={message.id}>
                    {messageLabels[message.kind]} · {stateLabels[message.state] ?? message.state}
                    {message.errorCode ? ` (Meta code ${message.errorCode})` : ''}
                    {' · '}<time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : !error && <p role="status">Loading test status…</p>}
        <div className="whatsapp-test-actions">
          <button className="auth-link-button" type="button" disabled={busy} onClick={() => void update()}>Refresh status</button>
          <a className="auth-link-button" href="/admin">Back to Admin</a>
        </div>
      </section>
    </main>
  );
}
