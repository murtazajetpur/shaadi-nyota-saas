import type { WeddingEvent, WeddingGuest } from '../data/sampleWeddingData';
import { mergeSectionTypography, normalizeSectionTypography } from '../data/weddingTypography.ts';

function eventChanges(draft: WeddingEvent, baseline?: WeddingEvent, source?: WeddingEvent) {
  if (!baseline) {
    return { ...draft, typography: normalizeSectionTypography(draft.typography) ?? source?.typography };
  }
  const changes = Object.fromEntries(Object.entries(draft).filter(([key, value]) =>
    key !== 'id' && key !== 'typography' && !Object.is(value, baseline[key as keyof WeddingEvent])
  ));
  if (JSON.stringify(normalizeSectionTypography(draft.typography)) !== JSON.stringify(normalizeSectionTypography(baseline.typography))) {
    changes.typography = mergeSectionTypography(draft.typography, source?.typography, baseline.typography);
  }
  return changes;
}

// Keep the latest saved events and apply only fields changed in the local draft.
// A deleted event with local edits must remain available for recovery.
export function mergeDashboardEvents(
  draft: WeddingEvent[],
  source: WeddingEvent[],
  baseline?: WeddingEvent[],
  requiredEventIds: ReadonlySet<string> = new Set(),
): WeddingEvent[] {
  const baselineById = new Map(baseline?.map(event => [event.id, event]));
  const merged = new Map(source.map(event => [event.id, event]));

  for (const event of draft) {
    const saved = merged.get(event.id);
    const changes = eventChanges(event, baselineById.get(event.id), saved);
    if (saved) {
      merged.set(event.id, { ...saved, ...changes });
    } else if (Object.keys(changes).length || requiredEventIds.has(event.id)) {
      merged.set(event.id, event);
    }
  }

  const draftIds = new Set(draft.map(event => event.id));
  const before = baseline?.filter(event => draftIds.has(event.id)).map(event => event.id);
  const after = draft.filter(event => baselineById.has(event.id)).map(event => event.id);
  if (!before || before.some((id, index) => id !== after[index])) {
    const orderedIds = new Set([...draft.map(event => event.id), ...merged.keys()]);
    return [...orderedIds].flatMap(id => merged.get(id) ?? []);
  }

  // Insert locally recovered events beside their surviving neighbors, without
  // disturbing the order of events edited in another session.
  const order = source.map(event => event.id);
  draft.forEach((event, index) => {
    if (!merged.has(event.id) || order.includes(event.id)) return;
    const next = draft.slice(index + 1).find(item => order.includes(item.id));
    if (next) order.splice(order.indexOf(next.id), 0, event.id);
    else order.push(event.id);
  });
  return order.map(id => merged.get(id)!);
}

// A deterministic, wedding-scoped UUID makes a recovery retry safe even if the
// database accepted the previous insertion but its response was lost.
export async function recoveredDashboardEventId(weddingId: string, previousId: string): Promise<string> {
  const input = new TextEncoder().encode(JSON.stringify(['shaadi-nyota-event-recovery', weddingId, previousId]));
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', input)).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function remapDashboardEventIds(events: WeddingEvent[], aliases: ReadonlyMap<string, string>): WeddingEvent[] {
  // Prefer the local edited event over a row from an earlier recovery attempt.
  const byId = new Map(events.filter(event => !aliases.has(event.id)).map(event => [event.id, event]));
  for (const event of events) {
    const id = aliases.get(event.id);
    if (id) byId.set(id, { ...event, id });
  }
  const order = new Set(events.map(event => aliases.get(event.id) ?? event.id));
  return [...order].map(id => byId.get(id)!);
}

export function remapGuestEventIds(guest: WeddingGuest, aliases: ReadonlyMap<string, string>): WeddingGuest {
  const remap = (id: string) => aliases.get(id) ?? id;
  if (!guest.invitedEventIds.some(id => aliases.has(id))) return guest;
  // Explicit draft choices on the recovered event take precedence if both IDs
  // appear in a draft restored after a partially completed save.
  const remapRecord = <T>(record: Record<string, T> = {}) => Object.fromEntries([
    ...Object.entries(record).filter(([id]) => !aliases.has(id)),
    ...Object.entries(record).filter(([id]) => aliases.has(id)).map(([id, value]) => [remap(id), value]),
  ]);
  return {
    ...guest,
    invitedEventIds: [...new Set(guest.invitedEventIds.map(remap))],
    invitedEventCounts: remapRecord(guest.invitedEventCounts),
    invitedEventDisplayModes: remapRecord(guest.invitedEventDisplayModes),
  };
}
