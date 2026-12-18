import test from 'node:test';
import assert from 'node:assert/strict';
import { primaryConnection } from '../src/lib/primaryConnection.js';

const now = Date.parse('2026-12-18T16:30:00Z');
const ago = (s) => new Date(now - s * 1000).toISOString();

test('the live platform is the primary one, not always ATAS', () => {
  const p = primaryConnection({ now, atas: { used: true, live: false, heartbeatAt: ago(3600) }, sources: { roninflowx: { heartbeat: { at: ago(5) } } } });
  assert.deepEqual([p.id, p.live], ['roninflowx', true]);
});

test('ATAS still shows when it is the one live', () => {
  const p = primaryConnection({ now, atas: { used: true, live: true, heartbeatAt: ago(2) }, sources: { ninjatrader: { heartbeat: { at: ago(86400) } } } });
  assert.deepEqual([p.id, p.live], ['atas', true]);
});

test('two live platforms: the price-data platform from Settings, else the one that sent the latest trade', () => {
  const sources = { roninflowx: { heartbeat: { at: ago(3) }, lastFill: ago(600) }, ninjatrader: { heartbeat: { at: ago(1) }, lastFill: ago(60) } };
  assert.equal(primaryConnection({ now, sources }).id, 'ninjatrader');
  assert.equal(primaryConnection({ now, sources, chosen: 'roninflowx' }).id, 'roninflowx');
  // ATAS live too, but RoninFlowX is the chosen one
  assert.equal(primaryConnection({ now, sources, chosen: 'roninflowx', atas: { used: true, live: true, heartbeatAt: ago(1) } }).id, 'roninflowx');
});

test('nothing live: the chosen platform, else the most recently heard', () => {
  const sources = { roninflowx: { heartbeat: { at: ago(7200) } }, quantower: { lastSeen: ago(600) } };
  assert.deepEqual([primaryConnection({ now, sources }).id, primaryConnection({ now, sources }).live], ['quantower', false]);
  assert.equal(primaryConnection({ now, sources, chosen: 'roninflowx' }).id, 'roninflowx');
});

test('inside RoninFlowX before it has sent anything, and a brand-new journal', () => {
  assert.deepEqual(primaryConnection({ now, insideRfx: true }), { id: 'roninflowx', live: false, heardAt: 0 });
  assert.equal(primaryConnection({ now, platforms: ['ninjatrader'] }).id, 'ninjatrader');
  assert.equal(primaryConnection({ now }), null);
});
