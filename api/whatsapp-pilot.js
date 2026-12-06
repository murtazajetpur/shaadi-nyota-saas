import {
  connectDatabase, getState, isInviteRequest, json, readConfig, sendInvite, verifyOperator,
} from '../server/whatsapp-pilot.js';

export default {
  async fetch(request) {
    const config = readConfig(process.env);
    if (!config) return json({ error: 'The production WhatsApp pilot is unavailable.' }, 404);
    if (request.method !== 'GET' && request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

    try {
      if (!await verifyOperator(request, config)) return json({ error: 'Pilot operator access is required.' }, 403);
      const db = connectDatabase(config);
      if (request.method === 'POST') {
        const body = await request.json().catch(() => null);
        if (!isInviteRequest(body)) return json({ error: 'Confirm that the pilot recipient opted in.' }, 400);
        const issue = await sendInvite(db, config, body.requestId);
        if (issue) return json({ error: issue }, 409);
      }
      return json(await getState(db, config));
    } catch (error) {
      console.error('WhatsApp pilot endpoint failed:', error instanceof Error ? error.name : 'unknown');
      return json({ error: 'Could not verify the pilot. Refresh status before trying again.' }, 503);
    }
  },
};
