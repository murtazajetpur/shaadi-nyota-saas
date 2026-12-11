import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sendDashboardWhatsAppBatch } from '../src/lib/dashboardWhatsApp.ts';

const guests = ['guest-one', 'guest-two', 'guest-three'].map((id, index) => ({
  id, name: 'Test guest ' + index, phone: '+1202555012' + (index + 3),
}));

function accepted(guestId) {
  return Response.json({
    sendingEnabled: true,
    invites: [{ guestId, state: 'accepted', blocksRetry: true }],
  });
}

function runBatch(t, respond, controller = new AbortController(), messageType = 'invitation') {
  const requests = [];
  const results = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const request = JSON.parse(options.body);
    requests.push(request);
    return respond(request);
  });
  const completion = sendDashboardWhatsAppBatch({
    weddingId: 'test-wedding', token: 'mock-token', guests, messageType, signal: controller.signal,
    onResult: (id, result) => results.push({ id, ...result }),
  });
  return { requests, results, completion };
}

test('A batch posts personalized invitations one at a time and continues past a guest conflict', async (t) => {
  let finishFirst;
  const first = new Promise((resolve) => { finishFirst = resolve; });
  const batch = runBatch(t, ({ guestId }) => {
    if (guestId === guests[0].id) return first;
    if (guestId === guests[1].id) return Response.json({ error: 'This guest has opted out.' }, { status: 409 });
    return accepted(guestId);
  });

  assert.equal(batch.requests.length, 1);
  finishFirst(accepted(guests[0].id));
  assert.equal(await batch.completion, '');
  assert.deepEqual(batch.requests.map(({ guestId, phone }) => ({ guestId, phone })),
    guests.map(({ id, phone }) => ({ guestId: id, phone })));
  assert.ok(batch.requests.every(({ consentConfirmed }) => consentConfirmed));
  assert.equal(new Set(batch.requests.map(({ requestId }) => requestId)).size, 3);
  assert.deepEqual(batch.results.map(({ kind }) => kind), ['recorded', 'skipped', 'recorded']);
});

test('A batch stops at the shared quota and leaves the remaining guests unattempted', async (t) => {
  const batch = runBatch(t, ({ guestId }) => guestId === guests[0].id
    ? accepted(guestId)
    : Response.json({ error: 'Sending limit reached.', stopBatch: true }, { status: 409 }));

  assert.equal(await batch.completion, 'Sending limit reached.');
  assert.deepEqual(batch.requests.map(({ guestId }) => guestId), [guests[0].id, guests[1].id]);
  assert.deepEqual(batch.results.map(({ id }) => id), [guests[0].id]);
});

test('A network error pauses the batch with the current invitation unconfirmed', async (t) => {
  const batch = runBatch(t, () => { throw new Error('Connection interrupted'); });
  assert.match(await batch.completion, /Refresh status/);
  assert.equal(batch.requests.length, 1);
  assert.deepEqual(batch.results, [{ id: guests[0].id, kind: 'recorded' }]);
});

test('Stopping a batch preserves the current result and submits no further invitations', async (t) => {
  const controller = new AbortController();
  const batch = runBatch(t, ({ guestId }) => {
    controller.abort();
    return accepted(guestId);
  }, controller);

  assert.match(await batch.completion, /Sending stopped/);
  assert.equal(batch.requests.length, 1);
  assert.equal(batch.results[0].invitation.state, 'accepted');
});

test('A reminder batch uses reminder results, skips guest-specific conflicts, and pauses on a template issue', async (t) => {
  const batch = runBatch(t, ({ guestId }) => {
    if (guestId === guests[0].id) return Response.json({ error: 'No unanswered RSVPs.' }, { status: 409 });
    if (guestId === guests[1].id) return Response.json({
      sendingEnabled: true, invites: [{ guestId, state: 'read' }], reminders: [{ guestId, state: 'accepted' }],
    });
    return Response.json({ error: 'The reminder template must be Active.', stopBatch: true }, { status: 409 });
  }, undefined, 'reminder');

  assert.equal(await batch.completion, 'The reminder template must be Active.');
  assert.deepEqual(batch.requests.map(({ guestId }) => guestId), guests.map(({ id }) => id));
  assert.ok(batch.requests.every(({ messageType, consentConfirmed }) => messageType === 'reminder' && consentConfirmed));
  assert.deepEqual(batch.results.map(({ kind }) => kind), ['skipped', 'recorded']);
  assert.equal(batch.results[1].invitation.state, 'accepted');
});
