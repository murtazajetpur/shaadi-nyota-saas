import { useEffect, useState } from 'react';

type InviteStatus = {
  guestId: string;
  state: string;
  errorCode: number | null;
  createdAt: string;
  blocksRetry: boolean;
};

export type DashboardWhatsAppState = {
  sendingEnabled: boolean;
  invites: InviteStatus[];
  reminders?: InviteStatus[];
};

export type DashboardWhatsAppMessageType = 'invitation' | 'reminder';

export type DashboardWhatsAppGuest = { id: string; name: string; phone: string };

export type DashboardWhatsAppBatchResult =
  | { kind: 'recorded'; invitation?: InviteStatus }
  | { kind: 'skipped'; reason: string };

class DashboardWhatsAppRequestError extends Error {
  readonly resolution: 'skip' | 'pause' | 'unknown';

  constructor(message: string, resolution: 'skip' | 'pause' | 'unknown') {
    super(message);
    this.resolution = resolution;
  }
}

const labels: Record<string, string> = {
  submitting: 'Submitting',
  accepted: 'Accepted by Meta',
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
  failed: 'Failed',
  cancelled: 'Cancelled',
  unconfirmed: 'Outcome unconfirmed',
};

export function dashboardWhatsAppLabel(state: string) {
  return labels[state] ?? state;
}

export function isDashboardWhatsAppSent(state: string | undefined) {
  return state === 'sent' || state === 'delivered' || state === 'read';
}

export async function requestDashboardWhatsApp(
  weddingId: string,
  token: string,
  options: { signal?: AbortSignal; invite?: { guestId: string; phone: string; messageType?: DashboardWhatsAppMessageType } } = {},
): Promise<DashboardWhatsAppState | null> {
  const query = new URLSearchParams({ weddingId });
  const response = await fetch('/api/whatsapp-dashboard?' + query, {
    method: options.invite ? 'POST' : 'GET',
    cache: 'no-store',
    signal: options.signal,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: options.invite ? JSON.stringify({ ...options.invite, consentConfirmed: true, requestId: crypto.randomUUID() }) : undefined,
  });
  if (!options.invite && response.status === 404) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || !Array.isArray(data.invites)) {
    const reason = typeof data?.error === 'string' ? data.error : 'Could not check WhatsApp delivery status.';
    if (response.status === 409 && typeof data?.error === 'string') {
      throw new DashboardWhatsAppRequestError(reason, data.stopBatch ? 'pause' : 'skip');
    }
    throw new DashboardWhatsAppRequestError(reason, [400, 403, 404, 405].includes(response.status) ? 'pause' : 'unknown');
  }
  return data;
}

export async function sendDashboardWhatsAppBatch({ weddingId, token, guests, messageType = 'invitation', signal, onResult }: {
  weddingId: string;
  token: string;
  guests: DashboardWhatsAppGuest[];
  messageType?: DashboardWhatsAppMessageType;
  signal: AbortSignal;
  onResult: (guestId: string, result: DashboardWhatsAppBatchResult, state?: DashboardWhatsAppState) => void;
}): Promise<string> {
  for (const guest of guests) {
    if (signal.aborted) return 'Sending stopped. The remaining guests were not attempted.';

    try {
      const state = await requestDashboardWhatsApp(weddingId, token, {
        invite: { guestId: guest.id, phone: guest.phone, messageType },
        signal: AbortSignal.timeout(45_000),
      });
      const statuses = messageType === 'reminder' ? state?.reminders : state?.invites;
      const invitation = statuses?.find(({ guestId }) => guestId === guest.id);
      onResult(guest.id, { kind: 'recorded', invitation }, state ?? undefined);
      if (!invitation || invitation.state === 'unconfirmed' || invitation.state === 'submitting') {
        return 'Sending paused because the last message outcome could not be confirmed. Refresh status before retrying.';
      }
      if (!state?.sendingEnabled) return 'WhatsApp sending is unavailable for this wedding.';
    } catch (error) {
      if (error instanceof DashboardWhatsAppRequestError) {
        if (error.resolution === 'pause') return error.message;
        if (error.resolution === 'skip') {
          onResult(guest.id, { kind: 'skipped', reason: error.message });
          continue;
        }
      }
      onResult(guest.id, { kind: 'recorded' });
      return 'Sending paused because the last message outcome could not be confirmed. Refresh status before retrying.';
    }
  }
  return '';
}

export function useDashboardWhatsApp(weddingId: string | undefined, token: string | undefined) {
  const [entry, setEntry] = useState<{ weddingId: string; state: DashboardWhatsAppState | null } | null>(null);
  useEffect(() => {
    if (!weddingId || !token) return;
    const controller = new AbortController();
    void requestDashboardWhatsApp(weddingId, token, { signal: controller.signal })
      .then((state) => {
        if (!controller.signal.aborted) setEntry({ weddingId, state });
      })
      .catch(() => {
        if (!controller.signal.aborted) setEntry({ weddingId, state: null });
      });
    return () => controller.abort();
  }, [weddingId, token]);

  return {
    state: entry?.weddingId === weddingId ? entry?.state : null,
    setState: (state: DashboardWhatsAppState) => {
      if (weddingId) setEntry({ weddingId, state });
    },
  };
}
