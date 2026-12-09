import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moodBreakdown, moodTimeline } from '../src/lib/moodStats.js';
import { customRows } from '../src/lib/customChart.js';
import { buildContext, buildReviewContext } from '../src/lib/coach.js';

const trade = (date, pnl, extra = {}) => ({
  id: `${date}-${Math.random()}`,
  symbol: 'MES',
  entry: `${date}T07:30:00`,
  exit: `${date}T07:45:00`,
  pnl,
  qty: 1,
  direction: 'Long',
  ...extra,
});

const diary = {
  '2026-12-01': { pre: { mood: 5, sleep: 5, focus: 4 }, mood: 5, moodAfter: 5, execution: 5 },
  '2026-12-02': { pre: { mood: 2, sleep: 2, focus: 2 }, mood: 2, moodAfter: 1, execution: 2 },
  '2026-12-03': { pre: { mood: 4, sleep: 4, focus: 4 }, mood: 4, moodAfter: 3, execution: 4 },
  '2026-12-04': { pre: { mood: 3, sleep: 3, focus: 3 }, mood: 3, moodAfter: 4 }, // no-trade sit-out day
};

const trades = [
  trade('2026-12-01', 400),
  trade('2026-12-01', 200),
  trade('2026-12-02', -300, { blockers: ['FOMO', 'Revenge'] }),
  trade('2026-12-03', 150),
  trade('2026-12-05', 50), // unlogged day
];

test('moodBreakdown groups performance, blockers, and high vs low comparison', () => {
  const res = moodBreakdown(trades, diary, 'mood');
  assert.equal(res.loggedDays, 3);
  assert.equal(res.unloggedDays, 1);
  const r5 = res.rows.find((r) => r.rating === 5);
  const r2 = res.rows.find((r) => r.rating === 2);
  assert.equal(r5.net, 600);
  assert.equal(r5.trades, 2);
  assert.equal(r5.winRate, 100);
  assert.equal(r2.net, -300);
  assert.equal(r2.blockers, 2);
  assert.equal(r2.flaggedTrades, 1);
  assert.ok(res.compare);
  assert.equal(res.compare.high.days, 2);
  assert.equal(res.compare.low.days, 1);
  assert.equal(res.compare.high.avgDay, 375);
  assert.equal(res.compare.low.avgDay, -300);

  const exec = moodBreakdown(trades, diary, 'execution');
  assert.equal(exec.rows.find((r) => r.rating === 5).net, 600);
  assert.equal(exec.rows.find((r) => r.rating === 2).net, -300);
});

test('moodTimeline combines diary days (including sit-out days) with daily P&L and mood shift', () => {
  const tl = moodTimeline(trades, diary);
  assert.equal(tl.hasAnyMood, true);
  assert.equal(tl.hasAnyPrep, true);
  assert.deepEqual(tl.points.map((p) => p.date), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
  const d2 = tl.points.find((p) => p.date === '2026-12-02');
  assert.equal(d2.shift, -1);
  assert.equal(d2.net, -300);
  assert.equal(d2.blockers, 2);
  const sitOut = tl.points.find((p) => p.date === '2026-12-04');
  assert.equal(sitOut.net, null);
  assert.equal(sitOut.shift, 1);
  assert.equal(tl.summary.dropDays, 2); // Dec 2 (-1) and Dec 3 (-1)
});

test('Custom Chart supports mood, moodAfter, sleep, focus, and execution dimensions', () => {
  const rows = customRows(trades, 'mood', ['net', 'count'], { diary });
  assert.deepEqual(rows.map((r) => r.key), ['😕 2', '🙂 4', '😄 5', 'Not logged']);
  assert.equal(rows.find((r) => r.key === '😄 5').values.net, 600);
  assert.equal(rows.find((r) => r.key === 'Not logged').values.net, 50);

  const after = customRows(trades, 'moodAfter', ['net'], { diary });
  assert.equal(after.find((r) => r.key === '😫 1').values.net, -300);

  const sleep = customRows(trades, 'sleep', ['net'], { diary });
  assert.equal(sleep.find((r) => r.key === '5★').values.net, 600);
});

test('AI Coach review and chat contexts read top-level moodAfter and execution from diary', () => {
  const state = {
    trades,
    diary: {
      '2026-12-01': { pre: { mood: 5, sleep: 4, focus: 5 }, moodAfter: 4, execution: 5, post: { tomorrow: 'Wait for A+ setups' } },
    },
    strategies: [],
    accounts: [],
    settings: {},
  };
  const facts = buildReviewContext(state, { kind: 'day', label: 'Dec 1, 2026', date: '2026-12-01', trades: trades.slice(0, 2) });
  assert.equal(facts.preSession.mood, 5);
  assert.equal(facts.preSession.sleep, 4);
  assert.equal(facts.postSession.mood, 4);
  assert.equal(facts.postSession.execution, 5);
  assert.equal(facts.postSession.tomorrowFocus, 'Wait for A+ setups');

  const chat = buildContext(state, trades);
  const dec1 = chat.sessions.find((s) => s.date === '2026-12-01');
  assert.equal(dec1.mood, 5);
  assert.equal(dec1.moodAfter, 4);
  assert.equal(dec1.sleep, 4);
  assert.equal(dec1.focus, 5);
  assert.equal(dec1.execution, 5);
});
