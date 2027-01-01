import test from 'node:test';
import assert from 'node:assert/strict';
import { fmtHold, fmtDateTime } from '../src/lib/stats.js';

test('hold time: seconds for short holds, hours under a day, then days', () => {
  assert.equal(fmtHold(252), '4m 12s');
  assert.equal(fmtHold(3600 * 5 + 60 * 7), '5h 7m');
  assert.equal(fmtHold(53 * 3600 + 44 * 60), '2d 5h 44m');
  assert.equal(fmtHold(17712 * 3600 + 60), '738d 0h 1m');
  assert.equal(fmtHold(86400), '1d 0h 0m');
  assert.equal(fmtHold(0), '0m 00s');
});

test('date and time together', () => {
  assert.equal(fmtDateTime('2025-03-04T09:31:00'), 'Mar 4, 2025 · 9:31 AM');
  assert.equal(fmtDateTime(''), '');
});

test('an open trade (no exit) never breaks date and time formatting', async () => {
  const { fmtDate, fmtShortDate, fmtTime12, fmtTime24, fmtDateTime, holdSeconds } = await import('../src/lib/stats.js');
  for (const v of [null, undefined, '', 'not a date']) {
    assert.equal(fmtDate(v), '—');
    assert.equal(fmtShortDate(v), '—');
    assert.equal(fmtTime12(v), '—');
    assert.equal(fmtTime24(v), '—');
  }
  assert.equal(fmtDateTime(null), '');
  assert.equal(holdSeconds({ entry: '2026-12-01T09:30:00', exit: null }), 0);
  assert.equal(holdSeconds({ entry: '2026-12-01T09:30:00', exit: '2026-12-01T09:31:00' }), 60);
  assert.equal(fmtDate('2026-12-01'), 'Dec 1, 2026');
});

test('a trade without an exit can still be fingerprinted for duplicate checks', async () => {
  const { fingerprint } = await import('../src/lib/importers.js');
  assert.doesNotThrow(() => fingerprint({ accountId: 'a', symbol: 'MNQ', entry: '2026-12-01T09:30:00', exit: null, direction: 'Long', qty: 1, entryPrice: 1, exitPrice: null }));
});
