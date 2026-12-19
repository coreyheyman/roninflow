import test from 'node:test';
import assert from 'node:assert/strict';
import { hiddenColumns } from '../src/lib/journalColumns.js';

const COLS = [{ id: 'pair' }, { id: 'entry' }, { id: 'entryAt', hidden: true }, { id: 'qty', hidden: true }, { id: 'hold', hidden: true }];

test('the columns you pick are the ones shown next time', () => {
  assert.deepEqual(hiddenColumns(undefined, COLS), ['entryAt', 'qty', 'hold'], 'defaults before you change anything');
  const saved = { hidden: ['entry', 'hold'], known: COLS.map((c) => c.id) }; // showed Entry Date & Time and Qty, hid Entry Time
  assert.deepEqual(hiddenColumns(saved, COLS), ['entry', 'hold']);
});

test('a column added in a later update starts at its default; a removed one is dropped', () => {
  const saved = { hidden: ['entry', 'gone'], known: ['pair', 'entry', 'entryAt', 'qty', 'hold', 'gone'] };
  const next = [...COLS, { id: 'mae', hidden: true }, { id: 'tags' }];
  assert.deepEqual(hiddenColumns(saved, next), ['entry', 'mae']);
});
