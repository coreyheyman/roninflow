// A finished review keeps the numbers it was written about. If trades are corrected, added or removed afterwards, the
// review says what changed and by how much. A commitment can carry a measure, checked against the next period.
import { summarize, periodMetrics, groupByDay, maxDrawdown, fmtMoney } from './stats.js';

const r2 = (v) => Math.round(v * 100) / 100;
export function periodSnapshot(trades, now = new Date()) {
  const s = summarize(trades);
  return { at: now.toISOString(), net: s.net, count: s.count, wins: s.wins, losses: s.losses, fees: r2(s.fees), maxDD: maxDrawdown(trades), days: groupByDay(trades).length,
    ...(trades.length <= 4000 ? { trades: Object.fromEntries(trades.map((t) => [t.id, t.pnl])) } : {}) };
}
/** What changed in a period since its review was finished, or null when nothing did. */
export function sinceReview(snap, trades) {
  if (!snap) return null;
  const s = summarize(trades), diff = r2(s.net - snap.net);
  const now = new Map(trades.map((t) => [t.id, t])), was = snap.trades;
  const added = was ? trades.filter((t) => !(t.id in was)) : [], removed = was ? Object.keys(was).filter((id) => !now.has(id)).map((id) => ({ id, pnl: was[id] })) : [];
  const changed = was ? trades.filter((t) => t.id in was && Math.abs(was[t.id] - t.pnl) >= 0.005).map((t) => ({ t, was: was[t.id] })) : [];
  if (!added.length && !removed.length && !changed.length && s.count === snap.count && Math.abs(diff) < 0.005) return null;
  return { diff, was: snap.net, now: s.net, added, removed, changed, sum: { added: r2(added.reduce((a, t) => a + t.pnl, 0)), removed: r2(-removed.reduce((a, t) => a + t.pnl, 0)), changed: r2(changed.reduce((a, c) => a + c.t.pnl - c.was, 0)) } };
}
/** Save an answer. After a review is finished, the wording it was finished with is kept once per question. */
export function answerReview(cur, id, value, now = new Date()) {
  const old = cur.answers?.[id] || '';
  const next = { ...cur, answers: { ...(cur.answers || {}), [id]: value } };
  if (cur.completedAt && old !== value && old.trim() && !(cur.revisions || []).some((r) => r.id === id && r.done === cur.completedAt))
    next.revisions = [...(cur.revisions || []), { id, was: old, done: cur.completedAt, at: now.toISOString() }];
  return next;
}
export function finishReview(cur, trades, now = new Date()) {
  const snap = periodSnapshot(trades, now);
  const { trades: _t, ...lean } = cur.snap || {};
  return { ...cur, completedAt: now.toISOString(), snap, history: [...(cur.history || []), ...(cur.snap ? [{ ...lean, done: cur.completedAt || cur.lastDone || null }] : [])].slice(-12) };
}
export const reopenReview = (cur) => ({ ...cur, lastDone: cur.completedAt, completedAt: null });

export const GOAL_KINDS = [
  { id: 'discipline', label: 'Trades without an edge blocker, at least', unit: '%', dir: 1 },
  { id: 'rules', label: 'Rules followed on checked trades, at least', unit: '%', dir: 1 },
  { id: 'perDay', label: 'Trades on any one day, at most', unit: 'trades', dir: -1 },
  { id: 'dayLoss', label: 'Loss on any one day, at most', unit: '$', dir: -1 },
  { id: 'blocker', label: 'Trades flagged with one blocker, at most', unit: 'trades', dir: -1 },
  { id: 'reviewed', label: 'Trades reviewed, at least', unit: '%', dir: 1 },
];
/** How a measured commitment stands for these trades: { value, ok, text }. ok is null while there is nothing to measure. */
export function checkGoal(goal, trades, { blockers = [], ruleScore = () => null } = {}) {
  const kind = GOAL_KINDS.find((k) => k.id === goal?.kind), target = Number(goal?.target);
  if (!kind || goal.target === '' || goal.target == null || !Number.isFinite(target)) return null;
  const days = groupByDay(trades);
  let value = null;
  if (trades.length) {
    if (kind.id === 'discipline') value = periodMetrics(trades, { blockers }).discipline;
    if (kind.id === 'rules') { const list = trades.map(ruleScore).filter((x) => x !== null); value = list.length ? list.reduce((a, b) => a + b, 0) / list.length : null; }
    if (kind.id === 'perDay') value = Math.max(...days.map((d) => d.count));
    if (kind.id === 'dayLoss') value = Math.max(0, ...days.map((d) => -d.net));
    if (kind.id === 'blocker') value = trades.filter((t) => (t.blockers || []).includes(goal.blocker)).length;
    if (kind.id === 'reviewed') value = (trades.filter((t) => t.reviewed).length / trades.length) * 100;
  }
  const show = (v) => (kind.unit === '%' ? `${Math.round(v)}%` : kind.unit === '$' ? fmtMoney(v, { dp: 0 }) : String(Math.round(v)));
  const name = `${kind.id === 'blocker' ? `Trades flagged “${goal.blocker || '?'}”` : kind.label.split(', at')[0]}: ${kind.dir > 0 ? 'at least' : 'at most'} ${show(target)}`;
  return { name, value, shown: value === null ? null : show(value), ok: value === null ? null : kind.dir > 0 ? value >= target - 1e-9 : value <= target + 1e-9 };
}
