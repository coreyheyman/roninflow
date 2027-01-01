// Records that would quietly distort statistics: worth correcting before reviewing anything.
import { POINT_VALUES, rootSymbol } from './pairing.js';

export const HEALTH = {
  order: { label: 'Closes before it opens', fix: 'Correct the entry or exit time. Hold times and hourly results use it.' },
  twin: { label: 'Entered twice', fix: 'The same trade is recorded twice on one account. Delete one of them.' },
  math: { label: 'Result does not match its prices', fix: 'Entry, exit, size and fees do not add up to this result. Check the size and prices with your broker.' },
  opening: { label: 'No opening price', fix: 'This trade has a closing price but no opening one, so its result cannot be checked and its hold time is wrong. Add the entry from your broker statement.' },
  fees: { label: 'No fees recorded', fix: 'The broker sent no fee for these and no rate is set, or other trades on the account in this market have fees. They look better than they were.' },
};

const futures = (t) => { const s = String(t.symbol || ''); return /[/:]/.test(s.replace(/^\//, '')) ? null : rootSymbol(s); };

/** id → the issues with that trade. Only what the record itself proves; anything uncertain is left out. */
export function tradeHealth(trades) {
  const out = new Map(), add = (t, k) => out.set(t.id, [...(out.get(t.id) || []), k]);
  const charged = new Set(trades.filter((t) => t.fees > 0).map((t) => `${t.accountId}|${futures(t)}`));
  const seen = new Set();
  for (const t of trades) {
    if (t.exit && t.exit < t.entry) add(t, 'order');
    // a time to the second and both prices: two real trades don't share all of it
    const key = [t.accountId, t.symbol, t.direction, t.qty, t.entry, t.exit, t.entryPrice, t.exitPrice].join('|');
    if (t.entry?.length > 16 && t.entryPrice > 0) { if (seen.has(key)) add(t, 'twin'); seen.add(key); }
    if (t.exitPrice > 0 && !(t.entryPrice > 0)) add(t, 'opening');
    const root = futures(t), pv = root && POINT_VALUES[root];
    if (pv && t.entryPrice > 0 && t.exitPrice > 0 && t.qty > 0 && Number.isFinite(t.pnl)) {
      const gross = (t.exitPrice - t.entryPrice) * (t.direction === 'Long' ? 1 : -1) * pv * t.qty, off = Math.max(2, Math.abs(gross) * .02);
      // some imports store the result before fees, so either reading is right
      if (Math.abs(gross - t.pnl) > off && Math.abs(gross - (t.fees || 0) - t.pnl) > off) add(t, 'math');
    }
    if (/missing/.test(t.feeFrom || '') || (root && pv && !(t.fees > 0) && charged.has(`${t.accountId}|${root}`))) add(t, 'fees');
  }
  return out;
}

const FROM = { broker: 'your broker', set: 'the rates you entered', published: 'your firm’s published rates', default: 'the journal’s own rate', missing: 'no source', account: 'this account’s commission setting', detected: 'the rate detected from this account’s other trades', 'detected-firm': 'the rate detected from your other accounts at this firm' };
/** Where a trade's fees came from, in words. Empty when it isn't known. */
export const feeWords = (from) => String(from || '').split(',').filter((k) => FROM[k]).map((k) => FROM[k]).join(' and ');

/** What to check before trusting a total made of these trades: [{ key, label, count }]. `gaps`: missing openings in the same accounts. */
export function openProblems(trades, gaps = []) {
  const health = tradeHealth(trades), out = [];
  for (const [key, h] of Object.entries(HEALTH)) { const count = trades.filter((t) => health.get(t.id)?.includes(key)).length; if (count) out.push({ key, label: h.label, count }); }
  if (gaps.length) out.push({ key: 'gaps', label: gaps.length === 1 ? 'Market with fills left unpaired' : 'Markets with fills left unpaired', count: gaps.length });
  return out;
}
