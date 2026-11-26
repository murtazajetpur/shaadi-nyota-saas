import {
  connectDatabase, getTestState, isManualSend, json, readConfig, sendTestMessage, verifyOperator,
} from '../server/whatsapp-test.js';

export default {
  async fetch(request) {
    const config = readConfig(process.env);
    if (!config) return json({ error: 'WhatsApp testing is unavailable in this environment.' }, 404);
    if (request.method !== 'GET' && request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

    try {
      if (!await verifyOperator(request, config)) return json({ error: 'Test operator access is required.' }, 403);
      const db = connectDatabase(config);
      if (request.method === 'GET') return json(await getTestState(db, config));
      const body = await request.json().catch(() => null);
      if (!isManualSend(body)) return json({ error: 'Invalid test send request.' }, 400);

      const result = await sendTestMessage(db, config, body.kind, body.requestId);
      if (result.blocked) return json({ error: result.blocked }, 409);
      return json(await getTestState(db, config));
    } catch (error) {
      console.error('WhatsApp test endpoint failed:', error instanceof Error ? error.name : 'unknown');
      return json({ error: 'Could not verify the test action. Refresh the message history before sending again.' }, 503);
    }
  },
};
