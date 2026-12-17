import { useCallback, useEffect, useRef, useState } from 'react';

export type DashboardWhatsAppInviteStatus = {
  guestId: string;
  state: string;
  errorCode: number | null;
  createdAt: string;
  blocksRetry: boolean;
};

export type DashboardWhatsAppState = {
  sendingEnabled: boolean;
  invites: DashboardWhatsAppInviteStatus[];
  reminders?: DashboardWhatsAppInviteStatus[];
};

export type DashboardWhatsAppMessageType = 'invitation' | 'reminder';

export type DashboardWhatsAppGuest = { id: string; name: string; phone: string };

export type DashboardWhatsAppBatchResult =
  | { kind: 'recorded'; invitation?: DashboardWhatsAppInviteStatus }
  | { kind: 'skipped'; reason: string };

class DashboardWhatsAppRequestError extends Error {
  readonly resolution: 'skip' | 'pause' | 'unknown';

  readonly localEndpointMissing: boolean;

  constructor(message: string, resolution: 'skip' | 'pause' | 'unknown', localEndpointMissing = false) {
    super(message);
    this.resolution = resolution;
    this.localEndpointMissing = localEndpointMissing;
  }
}

const labels: Record<string, string> = {
  submitting: 'Submitting',
  accepted: 'Accepted by WhatsApp',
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
  const isJson = response.headers.get('content-type')?.includes('application/json');
  if (!options.invite && import.meta.env?.DEV && !isJson && (response.ok || response.status === 404)) {
    throw new DashboardWhatsAppRequestError('The WhatsApp API is missing from this local preview.', 'pause', true);
  }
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
  const [refreshVersion, setRefreshVersion] = useState(0);
  const requestedVersion = useRef(0);
  const stateRevision = useRef(0);
  const refresh = useCallback(() => {
    requestedVersion.current += 1;
    setRefreshVersion(requestedVersion.current);
  }, []);
  const [entry, setEntry] = useState<{
    weddingId: string;
    version: number;
    state: DashboardWhatsAppState | null;
    error: string;
    localEndpointMissing?: boolean;
  } | null>(null);
  useEffect(() => {
    if (!weddingId || !token) return;
    const controller = new AbortController();
    const revision = stateRevision.current;
    void requestDashboardWhatsApp(weddingId, token, { signal: controller.signal })
      .then((state) => {
        if (!controller.signal.aborted && revision === stateRevision.current) {
          setEntry({ weddingId, version: refreshVersion, state, error: '' });
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || revision !== stateRevision.current) return;
        const localEndpointMissing = error instanceof DashboardWhatsAppRequestError && error.localEndpointMissing;
        setEntry((current) => ({
          weddingId, version: refreshVersion,
          state: !localEndpointMissing && current?.weddingId === weddingId ? current.state : null,
          error: localEndpointMissing ? '' : 'Could not load WhatsApp delivery updates. Try refreshing.',
          localEndpointMissing,
        }));
      });
    return () => controller.abort();
  }, [weddingId, token, refreshVersion]);

  const current = token && entry?.weddingId === weddingId ? entry : null;
  const state = current?.state;
  useEffect(() => {
    if (!state) return;
    const recent = [...state.invites, ...(state.reminders ?? [])].some(({ state, createdAt }) =>
      ['submitting', 'accepted', 'sent', 'delivered', 'unconfirmed'].includes(state)
      && Date.parse(createdAt) > Date.now() - 30 * 60_000);
    if (!recent) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, 25_000);
    return () => window.clearInterval(timer);
  }, [state, refresh]);

  return {
    state: current?.state ?? null,
    loading: Boolean(weddingId && token && current?.version !== refreshVersion),
    error: current?.error ?? '',
    localEndpointMissing: current?.localEndpointMissing ?? false,
    refresh,
    setState: (state: DashboardWhatsAppState) => {
      if (!weddingId) return;
      stateRevision.current += 1;
      setEntry({ weddingId, version: requestedVersion.current, state, error: '' });
    },
  };
}
