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
