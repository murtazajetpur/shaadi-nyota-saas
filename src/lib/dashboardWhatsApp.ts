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
};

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
  options: { signal?: AbortSignal; invite?: { guestId: string; phone: string } } = {},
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
    throw new Error(data?.error ?? 'Could not check WhatsApp delivery status.');
  }
  return data;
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
