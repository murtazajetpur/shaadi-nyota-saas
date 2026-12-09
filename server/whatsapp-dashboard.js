import { parsePhoneNumberFromString } from 'libphonenumber-js/mobile';
import {
  checkTemplate, deliveryEvents, errorCode, getMessageChanges, getRequestAuth,
  invitePathPattern, isStopMessage, senderId, submitToMeta, uuidPattern,
} from './whatsapp-pilot.js';

const callbackPrefix = 'dashboard-invite:';
const phonePattern = /^\+[1-9]\d{7,14}$/;
const inviteLock = 4530886293895206;

export function readDashboardSettings(env) {
  const allowed = (env.WHATSAPP_DASHBOARD_WEDDING_IDS ?? '').split(',').map((id) => id.trim().toLowerCase()).filter(Boolean);
  if (!allowed.length || allowed.some((id) => !uuidPattern.test(id))) return null;
  const limit = Number(env.WHATSAPP_DASHBOARD_DAILY_LIMIT);
  return { weddingIds: new Set(allowed), dailyLimit: Number.isSafeInteger(limit) && limit > 0 ? limit : 0 };
}

export async function getWeddingAccess(request, config, weddingId) {
  const auth = getRequestAuth(request, config);
  if (!auth) return null;
  const { data: { user }, error } = await auth.client.auth.getUser(auth.token);
  if (error || !user) return null;

  const { data: wedding, error: lookupError } = await auth.client.from('weddings')
    .select('id,owner_id,status,payment_status,package_type,slug,display_name,bride_name,groom_name')
    .eq('id', weddingId).maybeSingle();
  if (lookupError) throw lookupError;
  if (!wedding) return null;
  if (wedding.owner_id !== user.id) {
    const admin = await auth.client.rpc('is_admin');
    if (admin.error || admin.data !== true) return null;
  }

  return { client: auth.client, wedding, operatorId: user.id };
}

export function isWeddingEligible(wedding) {
  return wedding.status === 'published' && wedding.payment_status === 'paid'
    && ['rsvp', 'whatsapp'].includes(wedding.package_type);
}

export function isDashboardInvite(body) {
  return body?.consentConfirmed === true
    && [body.guestId, body.requestId].every((id) => typeof id === 'string' && uuidPattern.test(id))
    && typeof body.phone === 'string' && phonePattern.test(body.phone);
}

export async function getDashboardStatuses(db, weddingId) {
  const result = await db.query(`
    select distinct on (guest_id) guest_id as "guestId", coalesce(delivery_status, state) as state,
           error_code as "errorCode", created_at as "createdAt",
           state in ('submitting', 'accepted', 'unconfirmed') as "blocksRetry"
    from shaadi_whatsapp_pilot.dashboard_invites
    where wedding_id = $1
    order by guest_id, (state in ('submitting', 'accepted', 'unconfirmed')) desc, created_at desc, id desc
  `, [weddingId]);
  return result.rows;
}

async function optedOut(db, recipient) {
  const result = await db.query(`
    select 1 from shaadi_whatsapp_pilot.sender_opt_outs
    where identity = $1 or identity in (
      select 'bsuid:' || recipient_user_id from shaadi_whatsapp_pilot.dashboard_invites
      where recipient = $1 and recipient_user_id is not null
      union
      select 'bsuid:' || user_id from shaadi_whatsapp_pilot.events
      where sender_id = $2 and recipient = $1 and user_id is not null
    )
    union all
    select 1 from shaadi_whatsapp_pilot.events where sender_id = $2 and recipient = $1 and event = 'stop'
    limit 1
  `, [recipient, senderId]);
  return result.rowCount > 0;
}

async function reserveInvite(db, settings, data) {
  const client = await db.connect();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock($1::bigint)', [inviteLock]);
    if (await optedOut(client, data.recipient)) {
      await client.query('commit');
      return { error: 'This guest has opted out of WhatsApp messages from Shaadi Nyota.' };
    }
    const usage = await client.query(`
      select count(*) from shaadi_whatsapp_pilot.dashboard_send_quota
      where attempted_at > now() - interval '24 hours'
    `);
    if (Number(usage.rows[0].count) >= settings.dailyLimit) {
      await client.query('commit');
      return { error: 'Shaadi Nyota reached its WhatsApp sending limit for the last 24 hours.', stopBatch: true };
    }
    const insert = await client.query(`
      insert into shaadi_whatsapp_pilot.dashboard_invites (id, wedding_id, guest_id, recipient, consent_confirmed_by)
      values ($1, $2, $3, $4, $5)
      on conflict do nothing
    `, [data.requestId, data.weddingId, data.guestId, data.recipient, data.operatorId]);
    if (insert.rowCount) {
      await client.query('insert into shaadi_whatsapp_pilot.dashboard_send_quota (id) values ($1)', [data.requestId]);
    }
    await client.query('commit');
    return insert.rowCount ? null : { error: 'An invitation is already recorded or being sent for this guest. Refresh the status before trying again.' };
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

function savedMobile(value) {
  const parsed = typeof value === 'string' ? parsePhoneNumberFromString(value, 'IN') : null;
  return parsed?.isValid() ? parsed.number : '';
}

export async function sendDashboardInvite(db, config, settings, access, body) {
  const { wedding, client, operatorId } = access;
  if (settings.dailyLimit === 0 || !isWeddingEligible(wedding)) return { error: 'WhatsApp sending is unavailable for this wedding.', stopBatch: true };

  const { data: guest, error: lookupError } = await client.from('guests')
    .select('id,guest_name,phone,invite_code').eq('wedding_id', wedding.id).eq('id', body.guestId).maybeSingle();
  if (lookupError) throw lookupError;
  if (!guest) return { error: 'Save this guest under the selected wedding before sending.' };
  const recipient = savedMobile(guest.phone);
  if (!recipient || recipient !== body.phone) return { error: 'Save or refresh the guest’s phone number and confirm consent again.' };
  const invitePath = `/${wedding.slug}/invite/${guest.invite_code}`;
  const guestName = guest.guest_name.trim().replace(/\s+/g, ' ');
  const coupleNames = (wedding.display_name?.trim() || [wedding.bride_name, wedding.groom_name].filter(Boolean).join(' & '))
    .replace(/\s+/g, ' ');
  if (!invitePathPattern.test(invitePath) || !guestName || !coupleNames) {
    return { error: 'Save the guest name and wedding names before sending the personalised invitation.' };
  }

  const templateIssue = await checkTemplate(config);
  if (templateIssue) return { error: templateIssue, stopBatch: true };
  const reservationIssue = await reserveInvite(db, settings, {
    requestId: body.requestId, weddingId: wedding.id, guestId: guest.id, recipient, operatorId,
  });
  if (reservationIssue) return reservationIssue;

  const stopped = await optedOut(db, recipient);
  const outcome = stopped ? { state: 'cancelled' } : await submitToMeta(
    { ...config, recipient, guestName, coupleNames, invitePath }, 'invite', callbackPrefix + body.requestId,
  );
  await db.query(`
    update shaadi_whatsapp_pilot.dashboard_invites
    set state = $2, provider_id = $3, error_code = $4,
        recipient_user_id = coalesce($5, recipient_user_id)
    where id = $1 and state = 'submitting'
  `, [body.requestId, outcome.state, outcome.providerId ?? null, outcome.error ?? null, outcome.userId ?? null]);
  return stopped ? { error: 'This guest has opted out of WhatsApp messages from Shaadi Nyota.' } : null;
}

function stopIdentities(message) {
  const identities = [];
  if (typeof message.from === 'string' && /^\+?[1-9]\d{7,14}$/.test(message.from)) {
    identities.push('+' + message.from.replace(/^\+/, ''));
  }
  if (typeof message.from_user_id === 'string' && message.from_user_id) identities.push('bsuid:' + message.from_user_id);
  return identities;
}

export async function recordDashboardWebhook(db, payload) {
  const changes = getMessageChanges(payload);
  const stops = changes.flatMap((value) => (value.messages ?? []).filter(isStopMessage).flatMap(stopIdentities));
  if (stops.length) {
    await db.query(`
      insert into shaadi_whatsapp_pilot.sender_opt_outs (identity)
      select unnest($1::text[]) on conflict do nothing
    `, [stops]);
  }
  for (const { statuses = [] } of changes) {
    for (const status of statuses) {
      const callback = typeof status.biz_opaque_callback_data === 'string' && status.biz_opaque_callback_data.startsWith(callbackPrefix)
        ? status.biz_opaque_callback_data.slice(callbackPrefix.length) : '';
      if (!uuidPattern.test(callback) || !status.id || !deliveryEvents.includes(status.status)) continue;

      await db.query(`
        update shaadi_whatsapp_pilot.dashboard_invites
        set state = 'accepted', provider_id = $2, delivery_status = $3,
            recipient_user_id = coalesce($4, recipient_user_id), error_code = $5
        where id = $1 and (provider_id is null or provider_id = $2)
          and (delivery_status is null or array_position($6::text[], $3) <= array_position($6::text[], delivery_status))
      `, [callback, status.id, status.status, status.recipient_user_id ?? null, errorCode(status.errors?.[0]?.code), deliveryEvents]);
    }
  }
}
