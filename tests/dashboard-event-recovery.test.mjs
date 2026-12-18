import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeDashboardEvents, recoveredDashboardEventId, remapDashboardEventIds, remapGuestEventIds } from '../src/lib/dashboardEventRecovery.ts';

const event = (id, eventName, venueName = '') => ({ id, eventName, venueName });

test('drops a missing untouched event and preserves an edited missing event for recovery', () => {
  const baseline = [event('deleted', 'Haldi'), event('edited', 'Wedding'), event('current', 'Reception')];
  const draft = [baseline[0], event('edited', 'Gaye Holud', 'Hotel'), baseline[2]];
  const source = [event('current', 'Reception', 'New venue'), event('added', 'Sangeet')];
  assert.deepEqual(mergeDashboardEvents(draft, source, baseline), [
    draft[1], source[0], source[1],
  ]);
});

test('merges independent field updates without losing either session’s changes', () => {
  const baseline = [event('existing', 'Wedding', 'Original venue')];
  const draft = [event('existing', 'Nikah', 'Original venue')];
  const source = [event('existing', 'Wedding', 'New venue')];
  assert.deepEqual(mergeDashboardEvents(draft, source, baseline), [event('existing', 'Nikah', 'New venue')]);
});

test('keeps the latest order unless the organizer reordered events', () => {
  const baseline = [event('a', 'A'), event('b', 'B')];
  const source = [baseline[1], baseline[0], event('c', 'C')];
  assert.deepEqual(mergeDashboardEvents(baseline, source, baseline), source);
  const current = [baseline[0], baseline[1], event('c', 'C')];
  assert.deepEqual(mergeDashboardEvents([baseline[1], baseline[0]], current, baseline), source);
});

test('preserves local guest assignments and legacy drafts when an event is missing', () => {
  const draft = [event('unsaved', 'Gaye Holud')];
  assert.deepEqual(mergeDashboardEvents(draft, [], undefined), draft);
  assert.deepEqual(mergeDashboardEvents(draft, [], draft, new Set(['unsaved'])), draft);
  assert.deepEqual(mergeDashboardEvents([], [], []), []);
});

test('uses an idempotent, wedding-scoped recovery ID and prefers local event edits', async () => {
  const first = await recoveredDashboardEventId('wedding-1', 'deleted');
  assert.match(first, /^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.equal(first, await recoveredDashboardEventId('wedding-1', 'deleted'));
  assert.notEqual(first, await recoveredDashboardEventId('wedding-2', 'deleted'));
  assert.notEqual(first, await recoveredDashboardEventId('wedding-1', 'different'));
  const aliases = new Map([['deleted', first]]);
  assert.deepEqual(remapDashboardEventIds([event('deleted', 'Edited'), event(first, 'Previously recovered')], aliases),
    [event(first, 'Edited')]);
});

test('remaps guest event counts and display choices without duplicating assignments', () => {
  const aliases = new Map([['deleted', 'recovered']]);
  const guest = { id: 'guest-1', invitedEventIds: ['deleted', 'recovered', 'retained'],
    invitedEventCounts: { deleted: 2, recovered: 1, retained: 3 },
    invitedEventDisplayModes: { deleted: 'all', recovered: 'individual', retained: 'all' } };
  assert.deepEqual(remapGuestEventIds(guest, aliases), {
    ...guest, invitedEventIds: ['recovered', 'retained'],
    invitedEventCounts: { recovered: 2, retained: 3 },
    invitedEventDisplayModes: { recovered: 'all', retained: 'all' },
  });
});
