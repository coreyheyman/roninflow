import test from 'node:test';
import assert from 'node:assert/strict';
import { accountBalanceInfo, balanceGap, takesBalance, usableBalance } from '../src/lib/balance.js';
import { applyConnectBatch } from '../src/lib/connectSync.js';

const state = (status, balance) => ({
  settings: { account: 'all', sync: { balances: balance == null ? {} : { NT1: { balance, at: new Date().toISOString() } } } },
  accounts: [{ id: 'NT1', name: 'NT1', status, initial: 50000 }],
  trades: [{ id: 't1', accountId: 'NT1', pnl: -1800 }],
});

test('a $0 balance is never a real reading', () => {
  assert.equal(usableBalance(0), false);
  assert.equal(usableBalance('0'), false);
  assert.equal(usableBalance(-5), false);
  assert.equal(usableBalance(null), false);
  assert.equal(usableBalance(''), false);
  assert.equal(usableBalance(48200), true);
});

test('an account that reported $0 after a breach is not a $50k loss', () => {
  // already saved before the fix: the trades' P&L stands, no -$48,200 adjustment
  assert.equal(accountBalanceInfo(state('Breached', 0), 'NT1'), null);
  assert.equal(balanceGap(state('Breached', 0)), 0);
  assert.equal(balanceGap(state('Active', 0)), 0);
  // a real balance still works
  const info = accountBalanceInfo(state('Active', 48100), 'NT1');
  assert.equal(info.pnl, -1900);
  assert.equal(info.gap, -100);
});

test('new readings: no $0, and none once an account is marked Breached', () => {
  assert.equal(takesBalance(state('Active'), 'NT1', 48200), true);
  assert.equal(takesBalance(state('Active'), 'NT1', 0), false);
  assert.equal(takesBalance(state('Breached'), 'NT1', 48200), false);
});

test('the connector keeps the last real balance when $0 comes in', () => {
  const s = state('Active', 48200);
  s.settings.connect = {};
  const { next } = applyConnectBatch(s, [], 5, [{ account: 'NT1', balance: 0, openPnl: 0, at: new Date().toISOString() }]);
  assert.equal(next.settings.sync.balances.NT1.balance, 48200);
  const { next: n2 } = applyConnectBatch(s, [], 5, [{ account: 'NT1', balance: 48350, openPnl: 0, at: new Date().toISOString() }]);
  assert.equal(n2.settings.sync.balances.NT1.balance, 48350);
});
