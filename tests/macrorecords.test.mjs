// The journal's macro and news pages: what was known when, and never more than that.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const load = (f) => import(new URL(`../${f}`, import.meta.url).href);
const DAY = 86400000, at = (s) => Date.parse(s);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rf-mn-'));

test('COT reports: published dates before and after the move to twice a week, around holidays', async () => {
  const { cotPublished, nextCotRelease } = await load('macro.js');
  for (const [d, p] of [['2025-12-30', '2026-01-05'], ['2026-10-06', '2026-10-09'], ['2026-11-10', '2026-11-16'], ['2026-11-24', '2026-11-30'], ['2026-12-08', '2026-12-11'], ['2026-12-14', '2026-12-16'], ['2026-12-16', '2026-12-18'], ['2026-12-21', '2026-12-23'], ['2026-12-30', '2027-01-04'], ['2025-10-07', '2025-11-21']]) assert.equal(cotPublished(d), p, d);
  assert.equal(new Date(nextCotRelease('2026-12-08')).toISOString(), '2026-12-16T20:45:00.000Z');
  assert.equal(new Date(nextCotRelease('2026-12-21')).toISOString(), '2026-12-30T20:45:00.000Z', 'nothing comes out on Christmas Day');
});

test('COT changes compare about a week apart and expiries are marked, not read as bets', async () => {
  const { cotStats, rollWeeks, weekBefore } = await load('src/lib/macroMath.js');
  const { contracts } = await load('rolls.js');
  const row = (d, oi, l) => [d, oi, l, 100, 0, 0, 0, 0];
  const rows = [row('2026-12-01', 2093, 200), row('2026-12-08', 2156, 210), row('2026-12-14', 2520, 220), row('2026-12-16', 2648, 260), row('2026-12-21', 1873, 250)];
  assert.equal(weekBefore(rows)[0], '2026-12-14');
  assert.equal(weekBefore(rows, 3)[0], '2026-12-08', 'Wednesday is not compared with Monday');
  assert.equal(cotStats(rows, 52).specChg, 30);
  const marks = rollWeeks(rows, contracts('ES', new Date('2026-12-01T12:00:00Z'), 8));
  assert.equal(marks['2026-12-21'].kind, 'expired');
  assert.equal(marks['2026-12-16'].kind, 'rolling');
  assert.equal(marks['2026-12-08'], undefined);
  const { cotLine } = await load('src/lib/fredSeries.js');
  assert.deepEqual(cotLine(rows.slice(1, 2), { '2026-12-08': '2026-12-11' }), [['2026-12-11', 110]]);
});

test('a release keeps the forecast and previous figure from before it, whatever changes later', async () => {
  const { trackReleases } = await load('macro.js');
  const t = '2026-11-01T06:30:00.000Z'; // the night US clocks go back
  const e = (o) => ({ id: 'x', ccy: 'USD', title: 'CPI m/m', t, impact: 'high', forecast: '0.3%', previous: '0.2%', actual: null, ...o });
  let s = trackReleases({}, [e()], at(t) - 2 * DAY);
  s = trackReleases(s.store, [e({ forecast: '0.4%' })], at(t) - 3600e3);
  s = trackReleases(s.store, [e({ forecast: '0.4%', actual: '0.5%' })], at(t) + 120e3);
  s = trackReleases(s.store, [e({ forecast: '0.5%', previous: '0.1%', actual: '0.50%' })], at(t) + 3 * DAY);
  const [x] = s.events;
  assert.equal(x.previous, '0.2%');
  assert.equal(x.rev.previousNow, '0.1%');
  assert.equal(x.forecast, '0.4%');
  assert.equal(x.actual, '0.5%');
  assert.equal(x.rev.actualNow, undefined, '0.5% and 0.50% are the same');
  assert.equal(x.rev.actualAt, at(t) + 120e3);
  assert.deepEqual(x.rev.log.map((l) => [l.from, l.to]), [['0.3%', '0.4%']]);
  // moved to another time before it happens
  const later = '2026-11-12T15:00:00.000Z';
  let m = trackReleases({}, [e({ t: '2026-11-12T13:30:00.000Z' })], at('2026-11-10T00:00:00Z'));
  m = trackReleases(m.store, [e({ t: later })], at('2026-11-11T00:00:00Z'));
  assert.equal(m.events[0].rev.movedFrom, '2026-11-12T13:30:00.000Z');
  // first seen afterwards: says so
  assert.equal(trackReleases({}, [e({ actual: '1%' })], at(t) + DAY).events[0].rev.seenBefore, false);
});

test('trades line up with releases across a daylight-saving change', async () => {
  const { setHomeTimeZone } = await load('src/lib/stats.js');
  const { tradesAround, eventsFor, headlinesFor, spansOf } = await load('src/lib/eventLinks.js');
  setHomeTimeZone('America/New_York');
  try {
    const t = (entry, exit) => ({ id: entry, entry, exit });
    // 8:30 in New York is 12:30 UTC on Oct 30 and 13:30 UTC on Nov 2
    assert.equal(tradesAround({ t: '2026-10-30T12:30:00Z' }, [t('2026-10-30T08:20:00', '2026-10-30T08:40:00')])[0].place, 'open');
    assert.equal(tradesAround({ t: '2026-11-02T13:30:00Z' }, [t('2026-11-02T08:20:00', '2026-11-02T08:40:00')])[0].place, 'open');
    assert.equal(tradesAround({ t: '2026-11-02T13:30:00Z' }, [t('2026-11-02T08:35:00', '2026-11-02T08:40:00')])[0].place, 'in');
    assert.equal(tradesAround({ t: '2026-11-02T13:30:00Z' }, [t('2026-11-02T11:00:00', '2026-11-02T11:40:00')]).length, 0);
    const trade = t('2026-11-02T08:20:00', '2026-11-02T08:40:00'), spans = spansOf(trade);
    assert.equal(eventsFor(trade, [{ t: '2026-11-02T13:30:00Z', impact: 'high', ccy: 'USD' }], spans).length, 1);
    const line = { importance: 3, t: at('2026-11-02T13:25:00Z'), title: 'x' };
    assert.equal(headlinesFor([line], spans).length, 1);
    assert.equal(headlinesFor([{ ...line, seen: at('2026-11-02T15:00:00Z') }], spans).length, 0, 'it reached the journal after the trade closed');
  } finally { setHomeTimeZone(null); }
});

test('a look back uses only figures released by then, with later corrections undone', async () => {
  const { noteChanges, knownAt, keptSince } = await load('src/lib/vintage.js');
  const day1 = at('2026-12-05T00:00:00Z'), day2 = at('2027-01-09T00:00:00Z');
  const a = [['2026-10-01', 159000], ['2026-11-01', 159200]];
  const v0 = noteChanges(null, a, day1);
  const b = [['2026-10-01', 158900], ['2026-11-01', 159100], ['2026-12-01', 159300]];
  const v = noteChanges({ obs: a, at: day1, v: v0 }, b, day2);
  assert.deepEqual(knownAt('PAYEMS', b, v, at('2026-12-20T00:00:00Z')), a);
  assert.deepEqual(knownAt('PAYEMS', b, v, day2 + 1), b);
  assert.equal(keptSince(v, at('2026-12-20T00:00:00Z')), true);
  assert.equal(keptSince(v, at('2026-11-20T00:00:00Z')), false);
  // never kept: the usual delay decides. October's jobs figure wasn't out on November 3
  assert.deepEqual(knownAt('PAYEMS', a, null, at('2026-11-03T00:00:00Z')), []);
  assert.deepEqual(knownAt('DGS10', [['2026-12-01', 4], ['2026-12-10', 5]], null, at('2026-12-10T12:00:00Z')).length, 1);
});

test('correlation counts only shared days and refuses short histories', async () => {
  const { correlationMatrix, pairReturns, corrRange, pairStudy, difference, monthly, commonStart } = await load('src/lib/fredSeries.js');
  const d = (i) => new Date(Date.UTC(2026, 0, 1) + i * DAY).toISOString().slice(0, 10);
  const a = Array.from({ length: 60 }, (_, i) => [d(i), 100 + Math.sin(i) * 5 + i]);
  const b = a.filter((_, i) => i % 10 !== 3); // closed on days the other traded
  const r = correlationMatrix([a, b, a.slice(0, 12)], 252);
  assert.equal(r.n[0][1], b.length - 1);
  assert.ok(r.m[0][1] > 0.999);
  assert.equal(r.m[0][2], null, '11 pairs say nothing');
  assert.ok(!pairReturns(a, b).b.includes(0), 'a closed day is not a zero');
  // adding a third market no longer changes the first pair
  assert.equal(correlationMatrix([a, b], 252).m[0][1], r.m[0][1]);
  // yields move in points
  assert.equal(pairReturns([['a', 4], ['b', 4.5]], [['a', 1], ['b', 2]], { unit: 'pct' }, {}).a[0], 0.5);
  const [lo, hi] = corrRange(0.2, 60);
  assert.ok(lo < 0 && hi > 0.2);
  const s = pairStudy(a, a, 20, {}, {}, a.map(([x], i) => [x, i < 30 ? 30 : 15]));
  assert.equal(s.stress.n + s.calm.n, 59);
  assert.equal(s.blocks.length, 2);
  // daily against monthly: monthly averages, no month still running, no carried figures
  const daily = Array.from({ length: 50 }, (_, i) => [d(i), i < 31 ? 4 : 5]);
  assert.deepEqual(monthly(daily), [['2026-01-01', 4]]);
  assert.deepEqual(difference(daily, [['2025-11-01', 1], ['2025-12-01', 1], ['2026-01-01', 3], ['2026-02-01', 3]]), [['2026-01-01', 1]]);
  assert.equal(commonStart([a, a.slice(5)]), a[5][0]);
});

test('every series on the macro pages says what it measures, and exports carry it', async () => {
  const { SERIES, transform } = await load('src/lib/fredSeries.js');
  const { metaOf, toCsv, overdue } = await load('src/lib/seriesMeta.js');
  for (const id of Object.keys(SERIES)) { const m = metaOf(id); assert.ok(m?.units && m.adjusted && m.basis && m.release && m.revised, id); }
  assert.match(metaOf('CPIAUCSL').shown, /12 months before/);
  assert.match(metaOf('GDPC1').basis, /^Real/);
  assert.equal(transform(SERIES.WRESBAL, [['2026-12-09', 2992295]])[0][1], 2992.295, 'bank reserves are published in millions');
  const csv = toCsv([{ id: 'DGS10', obs: [['2026-12-01', 4.9], ['2026-12-02', 5]] }, { id: 'WALCL', obs: [['2026-12-02', 6741]] }]);
  assert.match(csv, /DGS10,10-Year Treasury,/);
  assert.match(csv, /2026-12-01,4.9,\r\n2026-12-02,5,6741/);
  assert.equal(overdue('CPIAUCSL', '2026-11-01', 'm', at('2026-12-20')), false);
  assert.equal(overdue('CPALTT01JPM659N', '2021-06-01', 'm', at('2026-12-20')), true);
});

test('one story carried by several feeds is one event; different releases and different figures are not', async () => {
  const { sameNews } = await load('src/lib/newsRules.js');
  const x = (title, o = {}) => ({ title, src: 'cnbc', t: 0, ...o });
  assert.ok(sameNews(x('Fed holds rates steady as inflation cools'), x('Fed holds rates steady as inflation cools', { src: 'marketwatch', t: 5 * 3600e3 })));
  assert.ok(!sameNews(x('Fed cuts rates by 25 basis points today'), x('Fed cuts rates by 50 basis points today')));
  assert.ok(!sameNews(x('USD Final GDP q/q: 4.3% vs 4.3%', { src: 'calendar' }), x('USD Final GDP Price Index q/q: 2% vs 1.9%', { src: 'calendar' })));
  assert.ok(!sameNews(x('Image post from December 23, 2026', { link: 'https://a.b/1' }), x('Image post from December 23, 2026', { link: 'https://a.b/2' })));
  assert.ok(!sameNews(x('Japan core inflation surges as markets brace for BOJ', { link: 'https://a.b/x' }), x('BOJ raises rates to a 31-year high', { link: 'https://a.b/x' })), 'a live page with a new headline');
});

test('news: a delayed headline is absent from an earlier look back; repeats fold; nothing is stored twice', async () => {
  const { createNewsHandler } = await load('news.js');
  const dir = tmp();
  let now = at('2026-12-23T18:00:00Z');
  const h = createNewsHandler(dir, { now: () => now, fetchImpl: async () => { throw new Error('offline'); } });
  h.ingest({ title: 'Fed holds rates steady as inflation cools again', t: at('2026-12-23T17:59:00Z'), link: 'https://a.b/1' }, 'cnbc');
  now = at('2026-12-23T19:00:00Z');
  h.ingest({ title: 'Fed holds rates steady as inflation cools again', t: at('2026-12-23T18:01:00Z'), link: 'https://c.d/1' }, 'marketwatch');
  h.ingest({ title: 'Oil jumps after tanker attack near Hormuz strait', t: at('2026-12-23T17:30:00Z'), link: 'https://c.d/2' }, 'marketwatch');
  assert.equal(h.flow(24).items.length, 3);
  assert.equal(h.flow(24).items.filter((x) => !x.repeatOf).length, 2);
  assert.deepEqual(h.flow(24, at('2026-12-23T18:30:00Z')).items.map((x) => x.title), ['Fed holds rates steady as inflation cools again']);
  assert.equal(h.flow(24).stories.find((s) => s.key === h.flow(24).items.find((x) => /Fed/.test(x.title)).story).n, 1);
  // a restart, and the feed still lists a line three and a bit days old by New York date
  const f = fs.readdirSync(path.join(dir, 'news')).includes('items');
  if (f) { now += 2.95 * DAY; const again = createNewsHandler(dir, { now: () => now, fetchImpl: async () => { throw new Error('offline'); } }); assert.equal(again.ingest({ title: 'Oil jumps after tanker attack near Hormuz strait', t: at('2026-12-23T17:30:00Z') + DAY, link: 'https://c.d/2' }, 'marketwatch'), null); }
});

test('Daily Check: a missing force is left out and named; a saved read shows what was revised since', async () => {
  const { readRegime, snapshotOf, snapshotDrift, regimeHistory } = await load('src/lib/regime.js');
  const week = (n, f) => ({ obs: Array.from({ length: n }, (_, i) => [new Date(Date.UTC(2025, 11, 1) + i * 7 * DAY).toISOString().slice(0, 10), f(i)]) });
  const s = { CFNAI: week(52, (i) => -(i ** 2) / 500), PPIACO: week(52, (i) => i ** 2 / 100), NETLIQ: week(52, () => 5), DFEDTARU: { obs: [] }, BAMLH0A0HYM2: week(52, (i) => 3 + i / 50) };
  const r = readRegime(s);
  assert.deepEqual(r.missing, ['policy']);
  assert.equal(r.of, 4);
  assert.equal(r.today.regime.id, 'stagflation');
  assert.equal('policy' in r.today.dirs, false, 'not guessed as flat');
  assert.equal(readRegime({ ...s, CFNAI: { obs: [] }, PPIACO: { obs: [] } }), null);
  const snap = snapshotOf(r, 'why', new Date('2026-11-24T00:00:00Z'));
  assert.deepEqual(snapshotDrift(snap, r), []);
  const revised = readRegime({ ...s, PPIACO: week(52, (i) => i ** 2 / 100 - (i === 51 ? 0.1 : 0)) });
  assert.deepEqual(snapshotDrift(snap, revised).map((d) => d.key), ['inflation']);
  // the weekly history asks for the figures as they stood
  const asked = [];
  regimeHistory(s, 3, (d) => { asked.push(d); return s; });
  assert.equal(asked.length, 3);
});
