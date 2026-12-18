import test from 'node:test';
import assert from 'node:assert/strict';
import { readPagedRows } from '../src/lib/pagedRows.ts';

test('reads every guest or RSVP row beyond the default API limit', async () => {
  const items = Array.from({ length: 1251 }, (_, id) => ({ id }));
  const ranges = [];
  const result = await readPagedRows(async (from, to) => {
    ranges.push([from, to]);
    return { data: items.slice(from, to + 1), error: null };
  });
  assert.deepEqual(result.rows, items);
  assert.deepEqual(ranges, [[0,499],[500,999],[1000,1499]]);
  assert.equal(result.error, '');
});

test('does not present incomplete counts as successful data', async () => {
  const result = await readPagedRows(async from => from === 0
    ? { data: Array.from({ length: 500 }, (_, id) => ({ id })), error: null }
    : { data: null, error: { message: 'connection interrupted' } });
  assert.deepEqual(result, { rows: [], error: 'connection interrupted' });
});

test('handles an interrupted request without leaving a page loading', async () => {
  const result = await readPagedRows(async () => { throw new Error('offline'); });
  assert.equal(result.rows.length, 0);
  assert.ok(result.error);
});
