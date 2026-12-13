import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRiskHandler } from '../risk-enforce.js';
import { pendingPlanGroups } from '../src/lib/orderTrail.js';

function call(h, method, url, body) {
  return new Promise((resolve) => {
    const req = { method, url, headers: {}, setEncoding() {}, on(ev, cb) { if (ev === 'data' && body) cb(JSON.stringify(body)); if (ev === 'end') cb(); } };
    const res = { statusCode: 200, setHeader() {}, end(b) { resolve({ status: this.statusCode, json: JSON.parse(b || '{}') }); } };
    h(req, res);
  });
}

test('risk status: ATAS and RoninFlowX each report; enforcing platforms are combined', async () => {
  let t = 1_000_000;
  const h = createRiskHandler(fs.mkdtempSync(path.join(os.tmpdir(), 'rf-risk-')), { now: () => t });
  await call(h, 'POST', '/api/atas/risk/status', { version: '1.6.1', enforcing: true, guard: true, accounts: [{ account: 'APEX-1', blocked: false }] });
  await call(h, 'POST', '/api/atas/risk/status', { version: '1.0.0', platform: 'RoninFlowX', enforcing: true, guard: true, accounts: [{ account: 'APEX-2', blocked: true, reason: 'x' }, { account: 'APEX-1', blocked: false }] });
  let s = (await call(h, 'GET', '/api/atas/risk/status')).json.status;
  assert.deepEqual(s.platforms.sort(), ['ATAS', 'RoninFlowX']);
  assert.deepEqual(s.accounts.map((a) => a.account).sort(), ['APEX-1', 'APEX-2']);
  // ATAS stops reporting: RoninFlowX alone
  t += 40000;
  await call(h, 'POST', '/api/atas/risk/status', { version: '1.0.0', platform: 'RoninFlowX', enforcing: true, guard: true, accounts: [] });
  s = (await call(h, 'GET', '/api/atas/risk/status')).json.status;
  assert.deepEqual([s.platform, s.platforms], ['RoninFlowX', ['RoninFlowX']]);
  // switched off everywhere: the latest report
  await call(h, 'POST', '/api/atas/risk/status', { version: '1.0.0', platform: 'RoninFlowX', enforcing: false });
  s = (await call(h, 'GET', '/api/atas/risk/status')).json.status;
  assert.equal(s.enforcing, false);
});

test('trade plans are worked out for RoninFlowX trades too', () => {
  const now = Date.parse('2026-12-14T16:00:00');
  const t = { id: 'a', accountId: 'APEX-1', symbol: 'MNQ', entry: '2026-12-14T15:00:00', exit: '2026-12-14T15:10:00' };
  assert.equal(pendingPlanGroups([{ ...t, source: 'roninflowx' }], now).length, 1);
  assert.equal(pendingPlanGroups([{ ...t, source: 'csv' }], now).length, 0);
});
