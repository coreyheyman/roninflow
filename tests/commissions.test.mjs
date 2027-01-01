import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCommissions, detectRates, rateFor, ownFee } from '../src/lib/commissions.js';

let n = 0;
const tr = (acct, symbol, qty, pnl, fees, extra = {}) => ({ id: `t${++n}`, accountId: acct, symbol, qty, pnl, fees, entry: '2026-12-30T09:30:00', exit: '2026-12-30T09:35:00', direction: 'Long', ...extra });
const state = (accounts, trades) => ({ accounts, trades, settings: {} });

test('auto: learns the rate from the account’s own trades with a commission, per market, and fills the rest', () => {
  const s = applyCommissions(state([{ id: 'A' }], [
    tr('A', 'MNQ', 2, 40, 2.08), tr('A', 'MNQ', 1, 10, 1.04), // $0.52 per contract per side
    tr('A', 'MNQ', 3, 30, 0), tr('A', 'ES', 1, 50, 0), // no commission; nothing to learn ES from
  ]));
  const [, , filled, es] = s.trades;
  assert.equal(filled.fees, 3.12);
  assert.equal(filled.pnl, 26.88);
  assert.equal(filled.feeFrom, 'detected');
  assert.equal(filled.feeEst, 3.12);
  assert.equal(es.fees, 0, 'no ES rate to learn from: left alone');
  assert.equal(s.trades[0].fees, 2.08, 'a recorded commission is never changed');
  assert.equal(applyCommissions(s), s, 'running again changes nothing');
});

test('auto: an account with nothing to learn from uses your other accounts at the same firm', () => {
  const s = applyCommissions(state([{ id: 'A', firm: 'apex' }, { id: 'B', firm: 'apex' }, { id: 'C', firm: 'topstep' }], [
    tr('A', 'MNQ', 1, 10, 0.74), tr('B', 'MNQ', 2, 20, 0), tr('C', 'MNQ', 2, 20, 0),
  ]));
  assert.equal(s.trades[1].fees, 1.48);
  assert.equal(s.trades[1].feeFrom, 'detected-firm');
  assert.equal(s.trades[2].fees, 0, 'a different firm learns nothing from it');
});

test('manual: per-market rates over the account’s default; changing it updates, off takes it back', () => {
  const base = [tr('A', 'MNQ', 2, 40, 0), tr('A', 'ES', 1, 50, undefined), tr('A', 'NQ', 1, 100, 4.5)];
  let s = applyCommissions(state([{ id: 'A', commission: { mode: 'manual', perSide: 1, markets: { MNQ: 0.37 } } }], base));
  assert.equal(s.trades[0].fees, 1.48); assert.equal(s.trades[0].pnl, 38.52); assert.equal(s.trades[0].feeFrom, 'account');
  assert.equal(s.trades[1].fees, 2); assert.equal(s.trades[1].pnl, 48);
  assert.equal(s.trades[2].fees, 4.5, 'its own commission stays');
  s = applyCommissions({ ...s, accounts: [{ id: 'A', commission: { mode: 'manual', perSide: 1, markets: { MNQ: 0.5 } } }] });
  assert.equal(s.trades[0].fees, 2); assert.equal(s.trades[0].pnl, 38);
  s = applyCommissions({ ...s, accounts: [{ id: 'A', commission: { mode: 'off' } }] });
  assert.equal(s.trades[0].fees, 0); assert.equal(s.trades[0].pnl, 40, 'back to what the file said');
  assert.equal(s.trades[0].feeEst, undefined);
  assert.equal(s.trades[1].pnl, 50);
});

test('a commission you change by hand is yours from then on', () => {
  let s = applyCommissions(state([{ id: 'A', commission: { mode: 'manual', perSide: 1 } }], [tr('A', 'MNQ', 1, 10, 0)]));
  assert.equal(s.trades[0].fees, 2);
  s = { ...s, trades: [{ ...s.trades[0], fees: 0.8, pnl: 11.2 }] }; // edited in the trade form
  s = applyCommissions(s);
  assert.equal(s.trades[0].fees, 0.8);
  assert.equal(s.trades[0].feeFrom, 'set');
  assert.ok(ownFee(s.trades[0]));
  s = applyCommissions({ ...s, accounts: [{ id: 'A', commission: { mode: 'manual', perSide: 3 } }] });
  assert.equal(s.trades[0].fees, 0.8, 'a new rate doesn’t touch it');
});

test('open trades and trades with a commission the broker reported as zero are left alone', () => {
  const s = applyCommissions(state([{ id: 'A', commission: { mode: 'manual', perSide: 1 } }], [
    tr('A', 'MNQ', 1, 0, 0, { exit: null }), tr('A', 'MNQ', 1, 10, 0, { feeFrom: 'broker' }),
  ]));
  assert.equal(s.trades[0].fees, 0);
  assert.equal(s.trades[1].fees, 0);
});

test('rates: detectRates and rateFor', () => {
  const d = detectRates([tr('A', 'MNQH7', 1, 0, 1.04), tr('A', 'MNQ', 1, 0, 0.74), tr('A', 'MNQ', 1, 0, 1.04)], [{ id: 'A' }]);
  assert.deepEqual(d.byAccount.get('A').MNQ, { rate: 0.52, n: 3 }, 'median, contract months grouped by market');
  assert.equal(rateFor({ id: 'A', commission: { mode: 'off' } }, 'MNQ', d), null);
  assert.deepEqual(rateFor({ id: 'A' }, 'MNQ', d), { rate: 0.52, from: 'detected' });
});
