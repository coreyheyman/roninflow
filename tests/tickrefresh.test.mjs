// Tick-by-tick replay data from RoninFlowX: an hour it answered with nothing (its engine had restarted) is asked
// again, and an hour saved before it was over is topped up instead of staying half empty.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCandleHandler } from '../candles.js';

const HOUR = 3600;
// a RoninFlowX trade that day, so the journal knows RoninFlowX trades that market
const traded = (symbol, h) => [{ symbol, contract: symbol + 'H7', source: 'roninflowx', entry: new Date(h * 1000).toISOString() }];
const setup = (cover, trades = []) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tj-tick-'));
  if (cover) fs.writeFileSync(path.join(dir, 'ticks-covered.json'), JSON.stringify(cover));
  const h = createCandleHandler(dir, { readTrades: () => [], readConnTrades: () => trades });
  return { dir, h };
};

test('hours RoninFlowX answered with no ticks are forgotten once, so a replay asks for them again', async () => {
  const H = Math.floor(Date.parse('2026-12-18T14:00:00Z') / 1000);
  const { dir, h } = setup({ _full: { [`roninflowx|MES|${H + HOUR}`]: 1 }, 'roninflowx|MES': { [H]: 0, [H + HOUR]: 500 }, 'atas|ES': { [H + 2 * HOUR]: 0 } }, traded('MES', H));
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'ticks-covered.json'), 'utf8'));
  assert.deepEqual(saved['roninflowx|MES'], { [H + HOUR]: 500 }, 'the empty hour is gone, the real one stays');
  assert.deepEqual(saved['atas|ES'], { [H + 2 * HOUR]: 0 }, "other platforms' empty hours are left alone");
  h.ticks.wanted('roninflowx'); // RoninFlowX is around and can send ticks
  const r = await h.ticks.get('MES', H, H + HOUR);
  assert.deepEqual(r.hours.pending, [H], 'asked for again');
  assert.deepEqual(h.ticks.wanted('roninflowx').map((i) => i.from), [H]);
  // done once: a real empty hour saved later is kept
  h.ticks.store({ source: 'roninflowx', full: true, symbol: 'MES', from: H, to: H + HOUR, ticks: [] });
  const again = createCandleHandler(dir, { readTrades: () => [], readConnTrades: () => traded('MES', H) });
  again.ticks.wanted('roninflowx');
  assert.deepEqual((await again.ticks.get('MES', H, H + HOUR)).hours.have, [H]);
});

test('an hour saved before it ended is served, and asked for again a minute later until it is complete', async () => {
  const realNow = Date.now;
  const H = Math.floor(realNow() / 1000 / HOUR) * HOUR; // the hour we're in
  let now = (H + 600) * 1000;
  Date.now = () => now;
  try {
    const { h } = setup(null, traded('MNQ', H));
    h.ticks.wanted('roninflowx');
    h.ticks.store({ source: 'roninflowx', full: true, symbol: 'MNQ', from: H, to: H + HOUR, ticks: [[(H + 60) * 1000, 26000, 1, 1]] });
    let r = await h.ticks.get('MNQ', H, H + HOUR);
    assert.equal(r.ticks.length, 1, 'what it has is shown');
    const asks = () => h.ticks.wanted('roninflowx').filter((i) => i.from === H); // (the hours around a trade are fetched in the background too)
    assert.deepEqual(asks(), [], 'not asked again straight away');
    now += 61e3;
    r = await h.ticks.get('MNQ', H, H + HOUR);
    assert.equal(r.ticks.length, 1, 'still shown while the rest is on its way');
    assert.deepEqual(asks().map((i) => i.from), [H], 'asked for the rest');
    // the whole hour arrives after it's over: no more asking
    now = (H + HOUR + 120) * 1000;
    h.ticks.store({ source: 'roninflowx', full: true, symbol: 'MNQ', from: H, to: H + HOUR, ticks: [[(H + 60) * 1000, 26000, 1, 1], [(H + 3000) * 1000, 26010, 2, -1]] });
    now += 61e3;
    r = await h.ticks.get('MNQ', H, H + HOUR);
    assert.equal(r.ticks.length, 2);
    assert.deepEqual(asks(), []);
  } finally { Date.now = realNow; }
});
