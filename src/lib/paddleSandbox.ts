import { useCallback, useEffect, useRef, useState } from 'react';

type PaymentState = {
    state: 'available' | 'pending' | 'open' | 'verified' | 'ineligible';
    transactionId?: string;
    clientToken?: string;
};

type SandboxPaddle = {
    Environment: { set: (environment: 'sandbox') => void };
    Initialize: (options: { token: string; eventCallback: (event: { name: string }) => void }) => void;
    Checkout: { open: (options: {
        transactionId: string;
        settings: { allowedPaymentMethods: ['upi'] };
    }) => void };
};

const paddleEvents = new EventTarget();
let paddleLoader: Promise<SandboxPaddle> | undefined;

function loadSandboxCheckout(token: string) {
    paddleLoader ??= new Promise<SandboxPaddle>((resolve, reject) => {
        const script = document.createElement('script');
        const fail = () => {
            script.remove();
            reject(new Error('Paddle checkout could not load. Try again.'));
        };
        script.src = 'https://cdn.paddle.com/paddle/v2/paddle.js';
        script.async = true;
        script.onerror = fail;
        script.onload = () => {
            const paddle = (window as Window & { Paddle?: SandboxPaddle }).Paddle;
            if (!paddle || !token.startsWith('test_')) {
                fail();
                return;
            }
            try {
                paddle.Environment.set('sandbox');
                paddle.Initialize({
                    token,
                    eventCallback: ({ name }) => {
                        if (name === 'checkout.completed' || name === 'checkout.closed') {
                            paddleEvents.dispatchEvent(new Event('refresh'));
                        }
                    },
                });
                resolve(paddle);
            } catch {
                fail();
            }
        };
        document.head.append(script);
    }).catch((error: unknown) => {
        paddleLoader = undefined;
        throw error;
    });
    return paddleLoader;
}

export const paddleSandboxEnabled = import.meta.env.VITE_PADDLE_SANDBOX_ENABLED === 'true';
export const sandboxPaymentVerifiedLabel = 'Sandbox payment verified';

export async function getVerifiedSandboxReceipts(token: string, signal: AbortSignal) {
    const response = await fetch('/api/paddle-sandbox?view=verified', {
        headers: { Authorization: 'Bearer ' + token },
        cache: 'no-store',
        signal,
    });
    if (!response.ok) throw new Error('Sandbox receipts are unavailable.');
    const { receipts } = await response.json() as { receipts: { weddingId: string; packageType: string }[] };
    return new Map(receipts.map(({ weddingId, packageType }) => [weddingId, packageType]));
}

export function usePaddleSandboxPayment(weddingId?: string, token?: string, packageType?: string) {
    const scope = weddingId && token ? weddingId + ':' + packageType : '';
    const [receipt, setReceipt] = useState<{ scope: string; payment: PaymentState } | null>(null);
    const payment = receipt?.scope === scope ? receipt.payment : null;
    const updatePayment = useCallback((next: PaymentState) => {
        setReceipt((previous) => previous?.scope === scope && previous.payment.state === 'verified'
            ? previous : { scope, payment: next });
    }, [scope]);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const checkoutLock = useRef(false);

    const request = useCallback(async (method: 'GET' | 'POST', signal?: AbortSignal) => {
        const query = new URLSearchParams({ weddingId: weddingId ?? '' });
        const response = await fetch('/api/paddle-sandbox?' + query, {
            method,
            signal,
            cache: 'no-store',
            headers: { Authorization: 'Bearer ' + token },
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.state) {
            throw new Error(data?.error ?? 'The sandbox payment service is unavailable on this preview.');
        }
        return data as PaymentState;
    }, [token, weddingId]);

    const refresh = useCallback(async (signal?: AbortSignal, silent = false) => {
        if (!scope) return;
        try {
            const next = await request('GET', signal);
            if (signal?.aborted) return;
            updatePayment(next);
            setError('');
        } catch (cause) {
            if (!silent && !signal?.aborted) {
                setError(cause instanceof Error ? cause.message : 'Could not check the sandbox payment.');
            }
        }
    }, [request, scope, updatePayment]);

    useEffect(() => {
        if (!scope) return;
        const controller = new AbortController();
        void refresh(controller.signal);
        const afterCheckout = () => void refresh(controller.signal);
        paddleEvents.addEventListener('refresh', afterCheckout);
        return () => {
            controller.abort();
            paddleEvents.removeEventListener('refresh', afterCheckout);
        };
    }, [refresh, scope]);

    useEffect(() => {
        if (payment?.state !== 'open' && payment?.state !== 'pending') return;
        const controller = new AbortController();
        const timer = window.setInterval(() => {
            if (!document.hidden) void refresh(controller.signal, true);
        }, 8000);
        return () => {
            controller.abort();
            window.clearInterval(timer);
        };
    }, [payment?.state, refresh]);

    async function openCheckout() {
        if (!scope || checkoutLock.current) return;
        checkoutLock.current = true;
        setBusy(true);
        setError('');
        try {
            const next = await request('POST');
            updatePayment(next);
            if (next.state === 'open' && next.transactionId && next.clientToken) {
                const paddle = await loadSandboxCheckout(next.clientToken);
                paddle.Checkout.open({
                    transactionId: next.transactionId,
                    settings: { allowedPaymentMethods: ['upi'] },
                });
            }
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Could not open sandbox checkout.');
        } finally {
            checkoutLock.current = false;
            setBusy(false);
        }
    }

    return { payment, busy, error, openCheckout, refresh };
}
