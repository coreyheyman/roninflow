import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { orderSegments, classify, tradePlan, pendingPlanGroups, activeBrackets } from '../src/lib/orderTrail.js';

import { createAtasHandler } from '../atas-sync.js';

const T0 = Date.parse('2026-12-03T10:00:00');
const at = (s) => T0 + s * 1000;
const ev = (id, s, o) => ({ id, t: at(s), account: 'APEX-1', symbol: 'MNQZ6', state: 'Active', status: 'Placed', qty: 1, unfilled: 1, ...o });
const trade = { id: 't1', accountId: 'APEX-1', symbol: 'MNQ', direction: 'Long', entry: '2026-12-03T10:00:00', exit: '2026-12-03T10:05:00', entryPrice: 21000, exitPrice: 21020, source: 'atas' };
// long at 21000: stop 20990 moved up to 20995, target 21020 that fills; plus a pending buy limit before the entry
const events = [
  ev('e', -120, { side: 'buy', type: 'Limit', price: 21000 }),
  ev('e', 0, { side: 'buy', type: 'Limit', price: 21000, state: 'Done', status: 'Filled', unfilled: 0 }),
  ev('s', 1, { side: 'sell', type: 'Stop', price: 0, trigger: 20990 }),
  ev('p', 1, { side: 'sell', type: 'Limit', price: 21020 }),
  ev('s', 60, { side: 'sell', type: 'Stop', price: 0, trigger: 20995 }),
  ev('p', 300, { side: 'sell', type: 'Limit', price: 21020, state: 'Done', status: 'Filled', unfilled: 0 }),
  ev('s', 300, { side: 'sell', type: 'Stop', price: 0, trigger: 20995, state: 'Done', status: 'Canceled' }),
];

test('order segments: one per price, ended by a move, fill or cancel', () => {
  const segs = orderSegments(events);
  const s = segs.filter((x) => x.id === 's');
  assert.equal(s.length, 2);
  assert.deepEqual(s.map((x) => [x.price, x.endedBy]), [[20990, 'moved'], [20995, 'cancelled']]);
  assert.equal(segs.find((x) => x.id === 'p').endedBy, 'filled');
  assert.equal(segs.find((x) => x.id === 'e').endedBy, 'filled');
  assert.equal(segs[0].symbol, 'MNQ');
});

test('classify + trade plan: stop, target, moves and planned R', () => {
  const segs = classify(orderSegments(events), [trade]);
  assert.equal(segs.find((x) => x.id === 'e').role, 'entry');
  assert.ok(segs.filter((x) => x.id === 's').every((x) => x.role === 'sl'));
  assert.equal(segs.find((x) => x.id === 'p').role, 'tp');
  const plan = tradePlan(trade, segs);
  assert.equal(plan.sl0, 20990);
  assert.equal(plan.slLast, 20995);
  assert.equal(plan.slMoves, 1);
  assert.equal(plan.tp0, 21020);
  assert.equal(plan.plannedR, 2);
  assert.equal(plan.target, true);
  assert.equal(plan.stopped, false);
  assert.equal(tradePlan({ ...trade, id: 'other' }, segs), null);
});

test('active brackets: only the live SL and TP at the replay instant, moving with no history', () => {
  const segs = classify(orderSegments(events), [trade]);
  // before entry: pending entry order is never shown
  assert.deepEqual(activeBrackets(segs, at(-60), [trade]), []);
  // after SL/TP placed: initial SL and TP show
  assert.deepEqual(activeBrackets(segs, at(10), [trade]).map((x) => [x.role, x.price]), [['sl', 20990], ['tp', 21020]]);
  // after SL moved: only the new SL price shows (old SL is gone)
  assert.deepEqual(activeBrackets(segs, at(90), [trade]).map((x) => [x.role, x.price]), [['sl', 20995], ['tp', 21020]]);
  // after exit: both lines disappear
  assert.deepEqual(activeBrackets(segs, at(300), [trade]), []);
  // non-finite time (replay off): nothing shown
  assert.deepEqual(activeBrackets(segs, Infinity, [trade]), []);
  // unclosed SL segment (missed cancel event) still clears at trade exit
  const dangling = classify(orderSegments([ev('d', 1, { side: 'sell', type: 'Stop', price: 0, trigger: 20990 })]), [trade]);
  assert.equal(activeBrackets(dangling, at(100), [trade]).length, 1);
  assert.deepEqual(activeBrackets(dangling, at(300), [trade]), []);
});

test('pending plans: only settled ATAS trades without one, since recording began', () => {
  const now = Date.parse('2026-12-03T10:30:00');
  const list = [trade, { ...trade, id: 't2', plan: null }, { ...trade, id: 't3', source: 'csv' }, { ...trade, id: 't4', exit: '2026-12-03T10:25:00' }];
  assert.deepEqual(pendingPlanGroups(list, now).flat().map((t) => t.id), ['t1']);
  assert.equal(pendingPlanGroups(list, now, Date.parse('2026-12-04T00:00:00Z')).length, 0);
});

test('/api/atas/orders: stores, dedupes and filters by account and market', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-orders-'));
  const h = createAtasHandler(dir);
  const srv = http.createServer((q, r) => h(q, r)).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/api/atas/orders`;
  try {
    const empty = await (await fetch(`${base}?from=${at(-60)}&to=${at(60)}`)).json();
    assert.equal(empty.since, null);
    const post = (body) => fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
    assert.equal((await post({ events })).added, events.length);
    assert.equal((await post({ events })).added, 0);
    await post({ events: [ev('x', 5, { account: 'OTHER', side: 'sell', type: 'Limit', price: 1 }), ev('y', 5, { symbol: 'ESZ6', side: 'sell', type: 'Limit', price: 1 })] });
    const j = await (await fetch(`${base}?from=${at(-600)}&to=${at(600)}&account=APEX-1&symbol=MNQ`)).json();
    assert.equal(j.events.length, events.length);
    assert.ok(j.since <= at(0));
    assert.equal((await fetch(`${base}?from=${at(0)}&to=${at(0) + 9 * 86400e3}`)).status, 400);
  } finally { srv.close(); }
});
