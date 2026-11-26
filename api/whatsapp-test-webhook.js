import {
  connectDatabase, hasValidSignature, json, matchesSecret, readConfig, recordWebhook,
} from '../server/whatsapp-test.js';

export default {
  async fetch(request) {
    const config = readConfig(process.env);
    if (!config) return json({ error: 'WhatsApp testing is unavailable in this environment.' }, 404);

    if (request.method === 'GET') {
      const params = new URL(request.url).searchParams;
      const challenge = params.get('hub.challenge');
      if (params.get('hub.mode') !== 'subscribe'
        || !matchesSecret(params.get('hub.verify_token'), config.verifyToken)
        || !/^\d+$/.test(challenge ?? '')) {
        return json({ error: 'Invalid webhook verification.' }, 403);
      }
      return new Response(challenge, { headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
    }
    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

    const raw = Buffer.from(await request.arrayBuffer());
    if (!hasValidSignature(raw, request.headers.get('x-hub-signature-256'), config.appSecret)) {
      return json({ error: 'Invalid webhook signature.' }, 401);
    }
    let payload;
    try {
      payload = JSON.parse(raw.toString('utf8'));
    } catch {
      return json({ error: 'Invalid webhook payload.' }, 400);
    }
    try {
      await recordWebhook(connectDatabase(config), config, payload);
      return json({ received: true });
    } catch (error) {
      console.error('WhatsApp test webhook failed:', error instanceof Error ? error.name : 'unknown');
      return json({ error: 'Could not record webhook.' }, 503);
    }
  },
};
