import test from 'node:test';
import assert from 'node:assert/strict';
import { setBreakeven, setCurrency, result, summarize, dayOutcome } from '../src/lib/stats.js';
import { statRows, reconcile } from '../src/lib/statRows.js';

const at = (pnl, m) => ({ id: `t${m}`, pnl, fees: 0, entry: `2026-12-01T10:${String(m).padStart(2, '0')}`, exit: `2026-12-01T10:${String(m + 1).padStart(2, '0')}` });
const trades = [at(-1, 1), at(120, 3), at(-60, 5), at(4.5, 7), at(0, 9)];

test('breakeven range: off by default, only exactly zero is breakeven', () => {
  setBreakeven(0); setCurrency({ code: 'USD' });
  assert.equal(result({ pnl: -1 }), 'loss');
  assert.equal(result({ pnl: 0 }), 'be');
  const s = summarize(trades);
  assert.deepEqual([s.wins, s.losses, s.be], [2, 2, 1]);
  assert.equal(dayOutcome(0), 'win'); // a flat day stays green, as before
  assert.equal(dayOutcome(-1), 'loss');
});

test('breakeven range: trades within the range are breakeven, P&L is untouched', () => {
  setBreakeven(5); setCurrency({ code: 'USD' });
  assert.equal(result({ pnl: -1 }), 'be');
  assert.equal(result({ pnl: 5 }), 'be');
  assert.equal(result({ pnl: -5.01 }), 'loss');
  assert.equal(result({ pnl: 5.01 }), 'win');
  const s = summarize(trades);
  assert.deepEqual([s.wins, s.losses, s.be], [1, 1, 3]);
  assert.equal(s.net, 63.5);
  assert.equal(s.winRate, 50); // 1 win, 1 loss: the 3 breakevens count as neither
  assert.equal(s.avgWin, 120);
  assert.equal(s.avgLoss, -60);
  assert.equal(dayOutcome(-3), 'be');
  assert.equal(dayOutcome(-30), 'loss');
  setBreakeven(0);
});

test('breakeven range: negative input counts as its size, junk as off', () => {
  setBreakeven(-2); assert.equal(result({ pnl: 1.5 }), 'be');
  setBreakeven('abc'); assert.equal(result({ pnl: 1.5 }), 'win');
  setBreakeven(0);
});

test('breakeven range: compares in the display currency', () => {
  setCurrency({ code: 'EUR', rate: 0.5 });
  setBreakeven(2); // €2 = $4 at this rate
  assert.equal(result({ pnl: -3.9 }), 'be');
  assert.equal(result({ pnl: -4.1 }), 'loss');
  setBreakeven(0); setCurrency({ code: 'USD' });
});

test('breakeven range: stat rows follow it', () => {
  setBreakeven(5);
  assert.deepEqual(statRows('avgLoss', trades).rows.map((t) => t.pnl), [-60]);
  assert.deepEqual(statRows('avgWin', trades).rows.map((t) => t.pnl), [120]);
  const { wins, losses, flat } = reconcile(trades);
  assert.deepEqual([wins, losses, flat], [1, 1, 3]);
  setBreakeven(0);
});

test('win rate leaves breakeven trades out: wins ÷ (wins + losses)', async () => {
  const { winPct } = await import('../src/lib/stats.js');
  assert.equal(Math.round(winPct(19, 4)), 83); // the Reddit example: L 4, BE 17, W 19 is 83%, not 48%
  assert.equal(winPct(0, 0), 0);
  setBreakeven(0); setCurrency({ code: 'USD' });
  const s = summarize([at(10, 1), at(0, 3), at(-10, 5), at(0, 7)]);
  assert.equal(s.winRate, 50);
});
