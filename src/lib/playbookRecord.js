// Strategy versions and rule checks. A trade is judged by the rules as they stood when it was taken: editing a setup
// later never changes an earlier score.
import { pointValueOf } from './backtest.js';
import { summarize, wallClock } from './stats.js';

const PARTS = [['entryRules', 'Entry'], ['exitRules', 'Exit'], ['riskRules', 'Risk']];
const rulesOf = (s) => ({ entryRules: s.entryRules || [], exitRules: s.exitRules || [], riskRules: s.riskRules || [], rr: s.rr || '' });
const same = (a, b) => JSON.stringify(rulesOf(a)) === JSON.stringify(rulesOf(b));

/** The strategy as it should be saved: rules that changed push the old ones into its history. */
export function versioned(prev, next, now = new Date()) {
  if (!prev) return { ...next, version: 1, versionAt: null, versions: [] };
  if (same(prev, next)) return { ...next, version: prev.version || 1, versionAt: prev.versionAt || null, versions: prev.versions || [] };
  return { ...next, version: (prev.version || 1) + 1, versionAt: wallClock(now), versions: [...(prev.versions || []), { v: prev.version || 1, from: prev.versionAt || null, ...rulesOf(prev) }] };
}
/** The version in force at a moment: { v, rules: [[part, text]] }. */
export function versionAt(strategy, iso) {
  const all = [...(strategy.versions || []), { v: strategy.version || 1, from: strategy.versionAt || null, ...rulesOf(strategy) }];
  const pick = [...all].reverse().find((x) => !x.from || x.from <= String(iso)) || all[0];
  return { v: pick.v, rules: PARTS.flatMap(([k, label]) => (pick[k] || []).map((text) => [label, text])) };
}

/** The rule check kept on a trade: { sid, v, rules: [{ part, text, ok: true | false | null }], quality }. */
export function newCheck(strategy, trade) {
  const { v, rules } = versionAt(strategy, trade.entry);
  return { sid: strategy.id, v, rules: rules.map(([part, text]) => ({ part, text, ok: null })), quality: 0 };
}
/** Share of the checked rules that were followed, or null when none were checked. */
export function adherence(check) {
  const done = (check?.rules || []).filter((r) => r.ok !== null);
  return done.length ? (done.filter((r) => r.ok).length / done.length) * 100 : null;
}

/** What the stop put at risk and what the trade made of it, in dollars and R. Null parts were not recorded. */
export function riskOfTrade(t) {
  // The trade's own result says what a point was worth. The symbol's usual value is only used when price didn't move.
  const move = (Number(t.exitPrice) - Number(t.entryPrice)) * (t.direction === 'Short' ? -1 : 1) * Number(t.qty), worked = (t.pnl + (Number(t.fees) || 0)) / move;
  const pv = Number.isFinite(worked) && worked > 0 ? worked : pointValueOf(t.symbol), pts = Number(t.plan?.riskPts), qty = Number(t.qty);
  const planned = pv > 0 && pts > 0 && qty > 0 ? pts * pv * qty : null;
  return { planned, r: planned ? t.pnl / planned : null, past: planned !== null && t.pnl < 0 ? Math.max(0, -t.pnl - planned) : null };
}

/** Followed against broken, for one strategy's trades. */
export function adherenceStats(trades) {
  const rows = { all: [], some: [], none: [] };
  for (const t of trades) { const a = adherence(t.ruleCheck); (a === null ? rows.none : a === 100 ? rows.all : rows.some).push(t); }
  const of = (list) => { const s = summarize(list); return { n: list.length, net: s.net, each: s.avgTrade, win: s.winRate }; };
  const broken = {};
  for (const t of trades) for (const r of t.ruleCheck?.rules || []) if (r.ok === false) { (broken[r.text] ||= { text: r.text, n: 0, pnl: 0 }); broken[r.text].n++; broken[r.text].pnl += t.pnl; }
  const risk = trades.map(riskOfTrade).filter((x) => x.planned !== null);
  return { followed: of(rows.all), partly: of(rows.some), unchecked: rows.none.length, broken: Object.values(broken).sort((a, b) => b.n - a.n),
    risk: { n: risk.length, avgR: risk.length ? risk.reduce((s, x) => s + x.r, 0) / risk.length : null, avgPlanned: risk.length ? risk.reduce((s, x) => s + x.planned, 0) / risk.length : null, over: risk.filter((x) => x.past > x.planned * 0.1).length } };
}

/** Valid setups you saw and didn't take, kept on the day they happened: [{ date, ...item }], newest first. */
export const missedSetups = (diary, strategyId = null) => Object.entries(diary || {}).flatMap(([date, d]) => (Array.isArray(d?.missed) ? d.missed : []).map((m) => ({ ...m, date })))
  .filter((m) => !strategyId || m.strategyId === strategyId).sort((a, b) => b.date.localeCompare(a.date) || String(b.time || '').localeCompare(String(a.time || '')));
export const SKIP_REASONS = ['Hesitated', 'Daily limit reached', 'Already in a trade', 'Away from the screen', 'News coming', 'Didn’t trust it', 'Other'];
