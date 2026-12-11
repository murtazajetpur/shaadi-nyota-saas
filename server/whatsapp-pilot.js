import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { Pool } from 'pg';

export const senderId = '1498882086631946';
export const accountId = '4530886293895206';
const templateId = '1919196992785633';
const templateName = 'shaadi_nyota_wedding_invite_en';
const reminderTemplateName = 'shaadi_nyota_rsvp_reminder_en';
const language = 'en';
const site = 'https://www.shaadinyota.com';
const graphUrl = 'https://graph.facebook.com/v27.0/';
export const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const invitePathPattern = /^\/[a-z0-9-]+\/invite\/[a-z0-9_-]+$/i;
export const deliveryEvents = ['read', 'delivered', 'failed', 'sent'];
let pool;

export function readProductionConfig(env) {
  if (env.VERCEL_ENV !== 'production') return null;
  const {
    WHATSAPP_ACCESS_TOKEN: accessToken,
    WHATSAPP_APP_SECRET: appSecret,
    WHATSAPP_VERIFY_TOKEN: verifyToken,
    WHATSAPP_PILOT_DB_POOLER_HOST: dbHost,
    WHATSAPP_PILOT_DB_PASSWORD: dbPassword,
    WHATSAPP_PILOT_DB_CA_PEM: dbCa,
    VITE_SUPABASE_URL: supabaseUrl,
    VITE_SUPABASE_ANON_KEY: anonKey,
  } = env;
  const projectRef = supabaseUrl?.match(/^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/)?.[1];
  if (!accessToken || !appSecret || !verifyToken || !projectRef || !anonKey || !dbPassword
    || !/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(dbHost ?? '')) {
    return null;
  }
  return { accessToken, appSecret, verifyToken, dbHost, dbPassword, dbCa, supabaseUrl, anonKey, projectRef };
}

export function readConfig(env) {
  const config = readProductionConfig(env);
  if (!config || env.WHATSAPP_PILOT_ENABLED !== 'true') return null;
  const {
    WHATSAPP_PILOT_RECIPIENT: recipient,
    WHATSAPP_PILOT_OPERATOR_ID: operatorId,
    WHATSAPP_PILOT_GUEST_NAME: guestName,
    WHATSAPP_PILOT_COUPLE_NAMES: coupleNames,
    WHATSAPP_PILOT_INVITE_PATH: invitePath,
  } = env;
  const validName = (value) => Boolean(value?.trim() && value.length <= 150 && !/[\r\n\t]/.test(value));
  if (!/^\+[1-9]\d{7,14}$/.test(recipient ?? '') || !uuidPattern.test(operatorId ?? '')
    || !invitePathPattern.test(invitePath ?? '') || !validName(guestName) || !validName(coupleNames)) {
    return null;
  }
  return {
    ...config, recipient, operatorId, invitePath,
    guestName: guestName.trim(), coupleNames: coupleNames.trim(),
  };
}

export function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function matchesSecret(actual, expected) {
  if (typeof actual !== 'string') return false;
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function hasValidSignature(raw, signature, appSecret) {
  const digest = createHmac('sha256', appSecret).update(raw).digest('hex');
  return matchesSecret(signature, 'sha256=' + digest);
}

export function connectDatabase(config) {
  if (!pool) {
    pool = new Pool({
      host: config.dbHost,
      port: 6543,
      database: 'postgres',
      user: 'shaadi_whatsapp_pilot.' + config.projectRef,
      password: config.dbPassword,
      ssl: { rejectUnauthorized: true, ...(config.dbCa ? { ca: config.dbCa } : {}) },
      max: 1,
      connectionTimeoutMillis: 5000,
      query_timeout: 5000,
      allowExitOnIdle: true,
    });
    pool.on('error', () => console.error('WhatsApp pilot database connection closed unexpectedly.'));
  }
  return pool;
}

export function getRequestAuth(request, config) {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return null;
  return {
    token,
    client: createClient(config.supabaseUrl, config.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: 'Bearer ' + token } },
    }),
  };
}

export async function verifyOperator(request, config) {
  const auth = getRequestAuth(request, config);
  if (!auth) return false;
  const { data, error } = await auth.client.auth.getUser(auth.token);
  if (error || data.user?.id !== config.operatorId) return false;
  const admin = await auth.client.rpc('is_admin');
  return !admin.error && admin.data === true;
}

export function errorCode(code) {
  return Number.isSafeInteger(code) && code > 0 && code <= 2147483647 ? code : null;
}

async function contactState(db, config) {
  const { rows: [state] } = await db.query(`
    select max(event_at) filter (where event = 'received') as last_reply,
           coalesce(bool_or(event = 'stop'), false) as opted_out
    from shaadi_whatsapp_pilot.events
    where sender_id = $1 and recipient = $2 and event in ('received', 'stop')
  `, [senderId, config.recipient]);
  return { lastReply: state.last_reply, optedOut: state.opted_out };
}

export async function getState(db, config) {
  const [contact, result] = await Promise.all([
    contactState(db, config),
    db.query(`
      select sends.id, sends.kind, sends.created_at as "createdAt", coalesce(receipt.event, sends.state) as state,
             coalesce(receipt.error_code, sends.error_code) as "errorCode",
             (sends.state not in ('failed', 'cancelled')) as "blocksRetry"
      from shaadi_whatsapp_pilot.sends sends
      left join lateral (
        select event, error_code from shaadi_whatsapp_pilot.events
        where sender_id = sends.sender_id and recipient = sends.recipient
          and provider_id = sends.provider_id and event = any($3::text[])
        order by array_position($3::text[], event) limit 1
      ) receipt on true
      where sends.sender_id = $1 and sends.recipient = $2
      order by sends.created_at desc limit 15
    `, [senderId, config.recipient, deliveryEvents]),
  ]);
  return {
    webhookConfirmed: Boolean(contact.lastReply),
    optedOut: contact.optedOut,
    recipientLastFour: config.recipient.slice(-4),
    inviteUrl: site + config.invitePath,
    messages: result.rows,
  };
}

async function requestMeta(config, path, body) {
  const response = await fetch(graphUrl + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + config.accessToken, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(7000),
  });
  return { response, data: await response.json().catch(() => null) };
}

export async function checkTemplate(config, kind = 'invite') {
  const isReminder = kind === 'reminder';
  const name = isReminder ? reminderTemplateName : templateName;
  const fields = 'fields=name,language,status,components,parameter_format';
  const path = isReminder ? accountId + '/message_templates?name=' + name + '&' + fields : templateId + '?' + fields;
  const { response, data } = await requestMeta(config, path);
  if (!response.ok) {
    const code = errorCode(data?.error?.code);
    return 'Could not verify the production template in Meta' + (code ? ' (Meta code ' + code + ').' : '.');
  }
  const matches = Array.isArray(data?.data) ? data.data : [];
  const template = isReminder ? matches.find((item) => item?.name === name && item.language === language) : data;
  if (template?.name !== name || template.language !== language || template.status !== 'APPROVED') {
    return isReminder ? 'The English RSVP reminder template must be Active in Meta.' : 'The English invitation template must be Active in Meta.';
  }
  const components = template.components ?? [];
  const body = components.find((component) => component.type === 'BODY');
  const buttons = components.find((component) => component.type === 'BUTTONS')?.buttons;
  const variables = (body?.text?.match(/\{\{[^{}]+\}\}/g) ?? []);
  const expectedVariables = variables.length === 2 && variables[0] === '{{1}}' && variables[1] === '{{2}}';
  if (template.parameter_format === 'NAMED' || !expectedVariables || components.some(({ type }) => type === 'HEADER')
    || buttons?.[0]?.type !== 'URL' || buttons[0].url !== site + '/{{1}}') {
    return 'The approved template must have two numbered body variables and the dynamic Shaadi Nyota URL as the first button.';
  }
  return null;
}

export function messageFor(config, kind) {
  if (kind === 'reply') {
    return { type: 'text', text: { body: 'Thanks for messaging Shaadi Nyota. Please use your invitation link to view the wedding details and RSVP. For wedding questions, contact your host.' } };
  }
  return {
    type: 'template',
    template: {
      name: kind === 'reminder' ? reminderTemplateName : templateName,
      language: { code: language },
      components: [
        { type: 'body', parameters: [config.guestName, config.coupleNames].map((text) => ({ type: 'text', text })) },
        { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: config.invitePath.slice(1) }] },
      ],
    },
  };
}

export async function submitToMeta(config, kind, callbackData) {
  try {
    const { response, data } = await requestMeta(config, senderId + '/messages', {
      messaging_product: 'whatsapp',
      messaging_account_id: accountId,
      to: config.recipient.slice(1),
      ...messageFor(config, kind),
      ...(callbackData ? { biz_opaque_callback_data: callbackData } : {}),
    });
    const providerId = data?.messages?.[0]?.id;
    if (response.ok && typeof providerId === 'string' && providerId) return { state: 'accepted', providerId, userId: data?.contacts?.[0]?.user_id };
    if (response.status >= 400 && response.status < 500 && data?.error) {
      return { state: 'failed', error: errorCode(data.error.code) };
    }
  } catch {
    // An interrupted response can arrive after Meta accepted the message.
  }
  return { state: 'unconfirmed' };
}

export function isInviteRequest(body) {
  return body?.consentConfirmed === true && typeof body.requestId === 'string' && uuidPattern.test(body.requestId);
}

async function send(db, config, kind, requestId = randomUUID()) {
  const reservation = await db.query(`
    insert into shaadi_whatsapp_pilot.sends (id, sender_id, recipient, kind)
    select $1, $2, $3, $4
    where not exists (
      select 1 from shaadi_whatsapp_pilot.events where sender_id = $2 and recipient = $3 and event = 'stop'
    )
    on conflict do nothing
  `, [requestId, senderId, config.recipient, kind]);
  if (reservation.rowCount === 0) return;
  const { optedOut } = await contactState(db, config);
  const outcome = optedOut ? { state: 'cancelled' } : await submitToMeta(config, kind);
  await db.query(`
    update shaadi_whatsapp_pilot.sends set state = $1, provider_id = $2, error_code = $3 where id = $4
  `, [outcome.state, outcome.providerId ?? null, outcome.error ?? null, requestId]);
}

export async function sendInvite(db, config, requestId) {
  const contact = await contactState(db, config);
  if (contact.optedOut) return 'The pilot recipient opted out. Sending is blocked.';
  if (!contact.lastReply) return 'Send Hi from the pilot phone and refresh status to verify the live webhook.';
  const templateIssue = await checkTemplate(config);
  if (templateIssue) return templateIssue;
  await send(db, config, 'invite', requestId);
  return null;
}

function getEventTime(timestamp) {
  const date = new Date(Number(timestamp) * 1000);
  return date.valueOf() > 0 && date.valueOf() <= Date.now() + 60000 ? date : null;
}

async function storeEvent(db, config, item, event, userId) {
  const timestamp = getEventTime(item.timestamp);
  if (typeof item.id !== 'string' || !item.id || !timestamp) return null;
  await db.query(`
    insert into shaadi_whatsapp_pilot.events (sender_id, recipient, provider_id, event, event_at, user_id, error_code)
    values ($1, $2, $3, $4, $5, $6, $7) on conflict do nothing
  `, [senderId, config.recipient, item.id, event, timestamp, userId, errorCode(item.errors?.[0]?.code)]);
  return timestamp;
}

async function isPilotRecipient(db, config, phone, userId, messageId = null) {
  if (phone) return String(phone).replace(/^\+/, '') === config.recipient.slice(1);
  if (!userId && !messageId) return false;
  const { rowCount } = await db.query(`
    select 1 from shaadi_whatsapp_pilot.events where sender_id = $1 and recipient = $2 and user_id = $3
    union all
    select 1 from shaadi_whatsapp_pilot.sends where sender_id = $1 and recipient = $2 and provider_id = $4
    limit 1
  `, [senderId, config.recipient, userId ?? null, messageId]);
  return rowCount > 0;
}

export function getMessageChanges(payload) {
  if (payload?.object !== 'whatsapp_business_account') return [];
  return (payload.entry ?? [])
    .filter((entry) => entry.id === accountId)
    .flatMap((entry) => entry.changes ?? [])
    .filter((change) => change.field === 'messages' && change.value?.metadata?.phone_number_id === senderId)
    .map((change) => change.value);
}

export function isStopMessage(message) {
  const text = message.type === 'text' ? message.text?.body?.trim() ?? '' : '';
  return /^(stop(?: all)?|unsubscribe|opt[ -]?out)[.!]?$/i.test(text);
}

export async function recordWebhook(db, config, payload) {
  const changes = getMessageChanges(payload);

  const replies = [];
  for (const change of changes) {
    for (const status of change.statuses ?? []) {
      if (deliveryEvents.includes(status.status)
        && await isPilotRecipient(db, config, status.recipient_id, status.recipient_user_id, status.id)) {
        await storeEvent(db, config, status, status.status, status.recipient_user_id ?? null);
      }
    }
    for (const message of change.messages ?? []) {
      if (!await isPilotRecipient(db, config, message.from, message.from_user_id)) continue;
      const stop = isStopMessage(message);
      const receivedAt = await storeEvent(db, config, message, stop ? 'stop' : 'received', message.from_user_id ?? null);
      if (!stop && receivedAt) replies.push(message.id);
    }
  }
  if (!replies.length) return;
  const { rowCount } = await db.query(`
    select 1
    from shaadi_whatsapp_pilot.sends sends
    join shaadi_whatsapp_pilot.events events using (sender_id, recipient)
    where sends.sender_id = $1 and sends.recipient = $2 and sends.kind = 'invite' and sends.state = 'accepted'
      and events.event = 'received' and events.provider_id = any($3::text[])
      and events.recorded_at >= sends.created_at
      and events.event_at >= date_trunc('second', sends.created_at)
      and events.event_at > now() - interval '24 hours'
    limit 1
  `, [senderId, config.recipient, replies]);
  if (rowCount) await send(db, config, 'reply');
}
