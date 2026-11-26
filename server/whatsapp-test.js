import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const deliveryEvents = ['sent', 'delivered', 'read', 'failed'];
const inviteUrl = 'https://www.shaadinyota.com/templates/classic-envelope';
const conversationWindowMs = 24 * 60 * 60 * 1000;
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const supabaseOptions = { auth: { persistSession: false, autoRefreshToken: false } };

export function readConfig(env) {
  const {
    VERCEL_ENV: environment,
    WHATSAPP_TEST_ENABLED: enabled,
    WHATSAPP_TEST_PHONE_NUMBER_ID: senderId,
    WHATSAPP_TEST_MESSAGING_ACCOUNT_ID: accountId,
    WHATSAPP_TEST_RECIPIENT: recipient,
    WHATSAPP_TEST_OPERATOR_ID: operatorId,
    WHATSAPP_TEST_ACCESS_TOKEN: accessToken,
    WHATSAPP_TEST_APP_SECRET: appSecret,
    WHATSAPP_TEST_VERIFY_TOKEN: verifyToken,
    WHATSAPP_TEST_SUPABASE_SERVICE_ROLE_KEY: serviceKey,
    WHATSAPP_TEST_SUPABASE_URL: supabaseUrl,
    VITE_SUPABASE_URL: publicSupabaseUrl,
    VITE_SUPABASE_ANON_KEY: anonKey,
  } = env;

  if (environment !== 'preview' || enabled !== 'true') return null;
  if (!/^\d+$/.test(senderId ?? '') || !/^\d+$/.test(accountId ?? '')
    || !/^\+[1-9]\d{7,14}$/.test(recipient ?? '') || !uuidPattern.test(operatorId ?? '')
    || !accessToken || !appSecret || !verifyToken || !serviceKey || !supabaseUrl || !anonKey
    || publicSupabaseUrl !== supabaseUrl) {
    return null;
  }
  return {
    senderId, accountId, recipient, operatorId, accessToken, appSecret, verifyToken,
    serviceKey, supabaseUrl, anonKey,
  };
}

export function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function matchesSecret(actual, expected) {
  if (typeof actual !== 'string') return false;
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function hasValidSignature(raw, signature, appSecret) {
  const expected = 'sha256=' + createHmac('sha256', appSecret).update(raw).digest('hex');
  return matchesSecret(signature, expected);
}

export function connectDatabase(config) {
  return createClient(config.supabaseUrl, config.serviceKey, supabaseOptions);
}

export async function verifyOperator(request, config) {
  const match = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i);
  if (!match) return false;
  const token = match[1];
  const auth = createClient(config.supabaseUrl, config.anonKey, {
    ...supabaseOptions,
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await auth.auth.getUser(token);
  if (error || data.user?.id !== config.operatorId) return false;
  const admin = await auth.rpc('is_admin');
  return !admin.error && admin.data === true;
}

function digits(value) {
  return typeof value === 'string' ? value.replace(/^\+/, '') : '';
}

function eventDate(timestamp) {
  const seconds = Number(timestamp);
  const date = new Date(seconds * 1000);
  return Number.isFinite(seconds) && seconds > 0 && !Number.isNaN(date.valueOf()) ? date.toISOString() : null;
}

function errorCode(code) {
  return Number.isSafeInteger(code) && code > 0 && code <= 2147483647 ? code : null;
}

function scoped(db, config, table) {
  return db.from(table).select().eq('sender_id', config.senderId).eq('recipient', config.recipient);
}

function rows(result) {
  if (result.error) throw new Error('WhatsApp test database operation failed.');
  return result.data;
}

async function contactState(db, config) {
  const [received, stop] = await Promise.all([
    scoped(db, config, 'whatsapp_test_events').eq('event', 'received')
      .order('event_at', { ascending: false }).limit(1).maybeSingle(),
    scoped(db, config, 'whatsapp_test_events').eq('event', 'stop').limit(1).maybeSingle(),
  ]);
  const lastReply = rows(received)?.event_at ?? null;
  return {
    optedOut: Boolean(rows(stop)),
    chatOpen: Boolean(lastReply && Date.now() - Date.parse(lastReply) < conversationWindowMs),
  };
}

export async function getTestState(db, config) {
  const [contact, result] = await Promise.all([
    contactState(db, config),
    scoped(db, config, 'whatsapp_test_sends').order('created_at', { ascending: false }).limit(15),
  ]);
  const sends = rows(result);
  const providerIds = sends.map((send) => send.provider_id).filter(Boolean);
  const events = providerIds.length === 0 ? [] : rows(await scoped(db, config, 'whatsapp_test_events')
    .in('provider_id', providerIds).in('event', deliveryEvents));
  const messages = sends.map((send) => {
    const updates = events.filter((event) => event.provider_id === send.provider_id);
    // Keep confirmed delivery/read when Meta retries an earlier status.
    const status = ['read', 'delivered', 'failed', 'sent']
      .map((value) => updates.find((update) => update.event === value)).find(Boolean);
    return {
      id: send.id,
      kind: send.kind,
      state: status?.event ?? send.state,
      errorCode: status?.error_code ?? send.error_code,
      createdAt: send.created_at,
    };
  });
  return { ...contact, messages, recipientLastFour: config.recipient.slice(-4), inviteUrl };
}

function messageFor(kind) {
  if (kind === 'welcome') return {
    type: 'template',
    template: { name: 'hello_world', language: { code: 'en_US' } },
  };
  const body = kind === 'invite'
    ? `Hi Demo Guest! Shaadi Nyota is sharing this sample wedding invitation with you. View the invitation and RSVP preview: ${inviteUrl}\n\nReply STOP to opt out of test messages.`
    : 'Thanks for messaging Shaadi Nyota. Please use the link in your invitation to view the details and RSVP. For wedding questions, contact your host. Reply STOP to opt out of test messages.';
  return { type: 'text', text: { body, preview_url: kind === 'invite' } };
}

async function submitToMeta(config, kind) {
  try {
    const response = await fetch(`https://graph.facebook.com/v27.0/${config.senderId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: config.recipient, ...messageFor(kind) }),
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json().catch(() => null);
    const providerId = data?.messages?.[0]?.id;
    if (response.ok && typeof providerId === 'string' && providerId) {
      return { state: 'accepted', provider_id: providerId };
    }
    if (response.status >= 400 && response.status < 500) {
      return { state: 'failed', error_code: errorCode(data?.error?.code) };
    }
  } catch {
    // A network failure can happen after Meta has accepted the request.
  }
  return { state: 'unconfirmed' };
}

function sendBlock(contact, kind) {
  if (contact.optedOut) return 'The test recipient opted out. Sending is blocked.';
  if (kind !== 'welcome' && !contact.chatOpen) {
    return 'Reply to the welcome message on your phone, then refresh the chat status.';
  }
  return null;
}

export async function sendTestMessage(db, config, kind, requestId = randomUUID()) {
  const reason = sendBlock(await contactState(db, config), kind);
  if (reason) return { blocked: reason };
  const reservation = await db.from('whatsapp_test_sends').insert({
    id: requestId, sender_id: config.senderId, recipient: config.recipient, kind,
  });
  if (reservation.error?.code === '23505') return { duplicate: true };
  rows(reservation);

  const recheck = sendBlock(await contactState(db, config), kind);
  const outcome = recheck ? { state: 'cancelled' } : await submitToMeta(config, kind);
  rows(await db.from('whatsapp_test_sends').update(outcome).eq('id', requestId));
  return recheck ? { blocked: recheck } : {};
}

export function isManualSend(body) {
  return (body?.kind === 'welcome' || body?.kind === 'invite')
    && typeof body.requestId === 'string' && uuidPattern.test(body.requestId);
}

async function saveEvents(db, events) {
  if (events.length === 0) return;
  rows(await db.from('whatsapp_test_events').upsert(events, {
    onConflict: 'sender_id,recipient,provider_id,event', ignoreDuplicates: true,
  }));
}

function buildEvent(config, item, event, userId) {
  const timestamp = eventDate(item.timestamp);
  if (typeof item.id !== 'string' || !item.id || !timestamp) return null;
  return {
    sender_id: config.senderId,
    recipient: config.recipient,
    provider_id: item.id,
    event,
    event_at: timestamp,
    user_id: typeof userId === 'string' ? userId : null,
    error_code: errorCode(item.errors?.[0]?.code),
  };
}

export async function recordWebhook(db, config, payload) {
  if (payload?.object !== 'whatsapp_business_account') return;
  const changes = (payload.entry ?? [])
    .filter((entry) => entry.id === config.accountId)
    .flatMap((entry) => entry.changes ?? [])
    .filter((change) => change.field === 'messages' && change.value?.metadata?.phone_number_id === config.senderId)
    .map((change) => change.value);
  if (changes.length === 0) return;
  const recipient = digits(config.recipient);
  const statuses = changes.flatMap((change) => change.statuses ?? [])
    .filter((status) => digits(status.recipient_id) === recipient && deliveryEvents.includes(status.status))
    .map((status) => buildEvent(config, status, status.status, status.recipient_user_id))
    .filter(Boolean);
  await saveEvents(db, statuses);

  const messages = changes.flatMap((change) => change.messages ?? []);
  if (messages.length === 0) return;
  const incoming = [];
  for (const message of messages) {
    if (message.from && digits(message.from) !== recipient) continue;
    if (!message.from) {
      if (typeof message.from_user_id !== 'string') continue;
      const prior = rows(await scoped(db, config, 'whatsapp_test_events')
        .eq('user_id', message.from_user_id).limit(1).maybeSingle());
      if (!prior) continue;
    }
    const stop = message.type === 'text' && /^(stop(?: all)?|unsubscribe|opt[ -]?out)[.!]?$/i.test(message.text?.body?.trim() ?? '');
    const event = buildEvent(config, message, stop ? 'stop' : 'received', message.from_user_id);
    if (event) incoming.push(event);
  }
  await saveEvents(db, incoming);
  if (!incoming.some((event) => event.event === 'received')) return;
  const priorInvite = rows(await scoped(db, config, 'whatsapp_test_sends')
    .eq('kind', 'invite').eq('state', 'accepted')
    .order('created_at', { ascending: true }).limit(1).maybeSingle());
  if (!priorInvite) return;
  const firstInviteSecond = Math.floor(Date.parse(priorInvite.created_at) / 1000);
  const receivedAfterInvite = incoming.some((event) => event.event === 'received'
    && Date.parse(event.event_at) / 1000 >= firstInviteSecond);
  if (receivedAfterInvite) await sendTestMessage(db, config, 'reply');
}
