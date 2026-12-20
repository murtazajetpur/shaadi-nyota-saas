import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Copy, MessageCircle } from 'lucide-react';
import { dashboardWhatsAppLabel, isDashboardWhatsAppSent, type DashboardWhatsAppInviteStatus } from '../lib/dashboardWhatsApp';
import type { GuestMessageHistoryEntry, GuestMessageType } from '../lib/guestMessageHistory';

const statusHelp: Record<string, string> = {
  accepted: "WhatsApp accepted the message and is processing it.",
  sent: "WhatsApp reported the message as sent.",
  delivered: "WhatsApp confirmed delivery to the recipient.",
  read: "WhatsApp reported that the recipient read the message.",
  failed: "WhatsApp reported a delivery failure.",
  submitting: "Awaiting a delivery update.",
  unconfirmed: "Delivery could not be confirmed.",
  cancelled: "This message was cancelled before it could be sent.",
};

type SendHistoryItem = {
  id: string;
  kind: GuestMessageType;
  at: string;
  status: string;
};

const sendTimeFormatter = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function SendTime({ at }: { at: string }) {
  const timestamp = Date.parse(at);
  return Number.isFinite(timestamp) ? (
    <time className="guest-send-time" dateTime={at} title={new Date(timestamp).toLocaleString()}>{sendTimeFormatter.format(timestamp)}</time>
  ) : <span className="guest-send-time">Time unavailable</span>;
}

function MessageStatus({ label, records, fallback }: {
  label: string;
  records: SendHistoryItem[];
  fallback: string;
}) {
  const sent = records.filter(({ status }) => status === 'manual' || isDashboardWhatsAppSent(status));
  const latest = sent[0] ?? records[0];
  const status = latest?.status;
  const summary = sent.length > 1 ? `${sent.length} sent`
    : status === 'manual' ? 'Marked sent'
    : status ? dashboardWhatsAppLabel(status) : fallback;

  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <span className="guest-invitation-status" data-status={status} title={status ? statusHelp[status] : undefined}>
          {summary}
        </span>
        {latest && <SendTime at={latest.at} />}
      </dd>
    </div>
  );
}

export default function DashboardGuestInvitationActions({
  invite, reminder, history, recordIssue, checkingDelivery, historyError,
  copyIssue, inviteIssue, reminderIssue, inviteUrl, reminderUrl, onCopy, onRecord, onRemove, renderLayout,
}: {
  invite?: DashboardWhatsAppInviteStatus;
  reminder?: DashboardWhatsAppInviteStatus;
  history: GuestMessageHistoryEntry[];
  recordIssue: string;
  copyIssue?: string;
  inviteIssue: string;
  reminderIssue: string;
  inviteUrl: string;
  reminderUrl: string;
  checkingDelivery: boolean;
  historyError: boolean;
  onCopy: () => Promise<boolean>;
  onRecord: (kind: GuestMessageType) => Promise<boolean>;
  onRemove: (id: string) => Promise<boolean>;
  renderLayout?: (sharing: ReactNode, activity: ReactNode) => ReactNode;
}) {
  const [copyFeedback, setCopyFeedback] = useState<{ message: string; succeeded: boolean } | null>(null);
  const [recording, setRecording] = useState<GuestMessageType | null>(null);
  const [recordError, setRecordError] = useState(false);
  const [removal, setRemoval] = useState<{ id: string; phase: 'confirm' | 'removing' | 'error' } | null>(null);
  const [historyNotice, setHistoryNotice] = useState('');
  const historySummary = useRef<HTMLElement>(null);
  const markInviteButton = useRef<HTMLButtonElement>(null);
  const removing = removal?.phase === 'removing';
  useEffect(() => {
    if (!copyFeedback) return;
    const timeout = window.setTimeout(() => setCopyFeedback(null), 3000);
    return () => window.clearTimeout(timeout);
  }, [copyFeedback]);

  async function copyLink() {
    const succeeded = await onCopy();
    setCopyFeedback({ succeeded, message: succeeded ? 'Link copied' : 'Could not copy link' });
  }

  async function recordShare(kind: GuestMessageType) {
    if (recordIssue || recording || removing) return;
    setHistoryNotice('');
    setRecording(kind);
    setRecordError(false);
    const recorded = await onRecord(kind);
    setRecording(null);
    setRecordError(!recorded);
  }

  const sharingActions = [
    { kind: 'invitation', label: 'Invite on WhatsApp', statusLabel: 'Invite', recordLabel: 'Mark invite sent', url: inviteUrl, issue: inviteIssue },
    { kind: 'reminder', label: 'Remind on WhatsApp', statusLabel: 'Reminder', recordLabel: 'Mark reminder sent', url: reminderUrl, issue: reminderIssue },
  ] as const;
  const sendHistory: SendHistoryItem[] = history.map((entry) => ({
    id: entry.id, kind: entry.messageType, at: entry.sentAt, status: 'manual',
  }));
  if (invite) sendHistory.push({ id: 'delivery-invite', kind: 'invitation', at: invite.createdAt, status: invite.state });
  if (reminder) sendHistory.push({ id: 'delivery-reminder', kind: 'reminder', at: reminder.createdAt, status: reminder.state });
  sendHistory.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const emptyStatus = historyError ? 'Status unavailable' : checkingDelivery ? 'Checking…' : 'Not sent';

  async function confirmRemoval(id: string) {
    if (recording || removing) return;
    setRemoval({ id, phase: 'removing' });
    if (await onRemove(id)) {
      setRemoval(null);
      setHistoryNotice('Send record removed.');
      window.requestAnimationFrame(() => (historySummary.current ?? markInviteButton.current)?.focus());
    } else {
      setRemoval({ id, phase: 'error' });
    }
  }

  const sharing = (
    <div className="guest-invitation-sharing">
      <div className="guest-link-control">
        <button type="button" className="guest-copy-button" disabled={Boolean(copyIssue)} title={copyIssue || undefined} onClick={() => void copyLink()}>
          <Copy size={14} aria-hidden="true" /> Copy guest personalized link
        </button>
      </div>
      {copyFeedback && <span className="guest-copy-feedback" role="status" data-result={copyFeedback.succeeded ? 'success' : 'error'}>{copyFeedback.message}</span>}
      <div className="guest-invitation-send-buttons">
        {sharingActions.map(({ kind, label, url, issue }) => (
          url ? (
            <a key={kind} className={kind === 'invitation' ? 'guest-invite-send' : undefined} href={url}
              target="_blank" rel="noreferrer">
              <MessageCircle size={14} aria-hidden="true" /><span>{label}</span>
            </a>
          ) : (
            <button key={kind} type="button" disabled title={issue} aria-label={`${label}. ${issue}`}>
              <MessageCircle size={14} aria-hidden="true" /><span>{label}</span>
            </button>
          )
        ))}
      </div>
    </div>
  );
  const activity = (
    <div className="guest-invitation-activity">
      <div className="guest-invitation-activity-summary">
        {sharingActions.map(({ kind, statusLabel, recordLabel }) => (
          <div className="guest-send-record" key={kind}>
            <dl className="guest-invitation-statuses">
              <MessageStatus label={statusLabel} records={sendHistory.filter((entry) => entry.kind === kind)} fallback={emptyStatus} />
            </dl>
            <div className="guest-record-actions">
              <button type="button" ref={kind === 'invitation' ? markInviteButton : undefined}
                disabled={Boolean(recordIssue || recording || removing)} title={recordIssue || 'Record a message you already sent'}
                onClick={() => void recordShare(kind)}>
                {recording === kind ? 'Recording…' : recordLabel}
              </button>
            </div>
          </div>
        ))}
        {recordError && <span className="guest-record-error" role="alert">Could not save the send record. Try again.</span>}
      </div>
      {sendHistory.length > 0 && (
        <details className="guest-send-history">
          <summary ref={historySummary}>Send history ({sendHistory.length})</summary>
          <ul>
            {sendHistory.map(({ id, kind, at, status }) => {
              const label = kind === 'invitation' ? 'invite' : 'reminder';
              return (
                <li key={id}>
                  <div className="guest-send-history-row">
                    <div>
                      <span>{kind === 'invitation' ? 'Invite' : 'Reminder'} · {status === 'manual' ? 'Marked sent' : dashboardWhatsAppLabel(status)}</span>
                      <SendTime at={at} />
                    </div>
                    {status === 'manual' && removal?.id !== id && (
                      <button type="button" aria-label={`Remove ${label} record`} disabled={Boolean(recording || removing)}
                        onClick={() => {
                          setHistoryNotice('');
                          setRemoval({ id, phase: 'confirm' });
                        }}>
                        Remove
                      </button>
                    )}
                  </div>
                  {removal?.id === id && (
                    <div className="guest-send-history-confirmation">
                      <span>Remove this {label} record?</span>
                      <div>
                        <button type="button" disabled={Boolean(recording || removing)} onClick={() => void confirmRemoval(id)}>
                          {removing ? 'Removing…' : 'Remove record'}
                        </button>
                        <button type="button" disabled={removing} onClick={() => {
                          historySummary.current?.focus();
                          setRemoval(null);
                        }}>Cancel</button>
                      </div>
                      {removal.phase === 'error' && <span role="alert">Could not remove the record. Try again.</span>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}
      {historyNotice && <span className="guest-send-time" role="status">{historyNotice}</span>}
    </div>
  );
  return renderLayout ? renderLayout(sharing, activity) : <div className="guest-invitation-actions">{sharing}{activity}</div>;
}
