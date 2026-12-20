import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTNERS, DISCLOSURE, dealsOn, firmOf, guessFirm, isLive, livePartners } from '../src/lib/partners.js';

test('every firm is listed, and nothing shows until it has a link or code', () => {
  for (const id of ['apex', 'topstep', 'mffu', 'lucid', 'tradeify', 'alpha', 'tpt', 'fxify', 'topone', 'aqua', 'bulenox']) assert.ok(PARTNERS.some((p) => p.id === id), id);
  assert.equal(new Set(PARTNERS.map((p) => p.id)).size, PARTNERS.length, 'ids are unique');
  assert.equal(isLive({ url: '', code: '  ' }), false);
  assert.equal(isLive({ code: 'RONIN' }), true);
  assert.equal(isLive({ url: 'https://example.com/?ref=ronin' }), true);
  const list = [{ id: 'a', url: '', code: '' }, { id: 'b', code: 'X' }, { id: 'c', url: 'https://c' }];
  assert.deepEqual(livePartners(list).map((p) => p.id), ['b', 'c']);
});

test('the disclosure says it is a commission, at no cost, and supports the journal', () => {
  assert.match(DISCLOSURE, /commission/);
  assert.match(DISCLOSURE, /no extra cost/);
  assert.match(DISCLOSURE, /RoninFlow/);
});

test('deals are on by default, off when switched off, and never in a shared journal', () => {
  assert.equal(dealsOn({}), true);
  assert.equal(dealsOn({ partnerDeals: false }), false);
  assert.equal(dealsOn({}, { viewer: true }), false);
});

test("an account's firm: picked, else guessed from whole words in its name", () => {
  assert.equal(guessFirm('APEX-50K-12345')?.id, 'apex');
  assert.equal(guessFirm('MFFU 50K Rapid')?.id, 'mffu');
  assert.equal(guessFirm('Lucid Flex 25K')?.id, 'lucid');
  assert.equal(guessFirm('My Funded Futures 100K')?.id, 'mffu');
  assert.equal(guessFirm('TI80C2080926875'), null);
  assert.equal(guessFirm('apexclone'), null, 'whole words only');
  assert.equal(firmOf({ name: 'APEX-1', firm: 'topstep' })?.id, 'topstep', 'your pick wins');
  assert.equal(firmOf({ name: 'x', broker: 'Tradeify' })?.id, 'tradeify');
  assert.equal(firmOf(null), null);
});
