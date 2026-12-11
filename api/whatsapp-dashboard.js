import { connectDatabase, json, readProductionConfig, uuidPattern } from '../server/whatsapp-pilot.js';
import {
  getDashboardStatuses, getWeddingAccess, isDashboardMessage, isWeddingEligible, readDashboardSettings, sendDashboardMessage,
} from '../server/whatsapp-dashboard.js';

export default {
  async fetch(request) {
    const config = readProductionConfig(process.env);
    const settings = readDashboardSettings(process.env);
    const weddingId = new URL(request.url).searchParams.get('weddingId')?.toLowerCase();
    if (!config || !settings || !uuidPattern.test(weddingId ?? '') || !settings.weddingIds.has(weddingId)) {
      return json({ error: 'Dashboard WhatsApp sending is unavailable for this wedding.' }, 404);
    }
    if (request.method !== 'GET' && request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

    try {
      const access = await getWeddingAccess(request, config, weddingId);
      if (!access) return json({ error: 'Wedding dashboard access is required.' }, 403);
      const db = connectDatabase(config);
      if (request.method === 'POST') {
        const body = await request.json().catch(() => null);
        if (!isDashboardMessage(body)) return json({ error: 'Select a saved guest and confirm their WhatsApp consent.' }, 400);
        const issue = await sendDashboardMessage(db, config, settings, access, body);
        if (issue) return json(issue, 409);
      }
      const [invites, reminders] = await Promise.all([
        getDashboardStatuses(db, weddingId),
        getDashboardStatuses(db, weddingId, 'reminder'),
      ]);
      return json({ sendingEnabled: settings.dailyLimit > 0 && isWeddingEligible(access.wedding), invites, reminders });
    } catch (error) {
      console.error('WhatsApp dashboard action failed:', error instanceof Error ? error.name : 'unknown');
      return json({ error: 'Could not verify the WhatsApp status. Refresh it before trying again.' }, 503);
    }
  },
};
