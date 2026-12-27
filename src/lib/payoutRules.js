// Your firm's payout rules, as you entered them for an account, checked against what the account has done.
// Firms change their rules often and word them differently, so none are filled in for you: the firm always decides.
import { accountBalanceInfo, withdrawnFrom, payoutTaken } from './balance.js';
import { sinceLastPayout } from './accountStats.js';
import { closedOn, groupByDay } from './stats.js';

export const RULE_FIELDS = [
  { id: 'minDays', label: 'Days needed since the last payout', hint: 'e.g. 5' },
  { id: 'dayProfit', label: 'Profit a day needs to count (USD)', hint: 'blank: any day traded' },
  { id: 'bestDay', label: 'Best day at most (% of profit)', hint: 'e.g. 40' },
  { id: 'keep', label: 'Must stay above the starting balance (USD)', hint: 'the buffer you can’t withdraw' },
  { id: 'minAmount', label: 'Smallest payout (USD)', hint: 'e.g. 250' },
  { id: 'maxAmount', label: 'Largest payout (USD)', hint: 'e.g. 2000' },
  { id: 'every', label: 'Days between requests', hint: 'e.g. 14' },
  { id: 'split', label: 'Your share (%)', hint: 'e.g. 90' },
];
const n = (v) => (v !== '' && v != null && Number(v) > 0 ? Number(v) : null);
const r2 = (x) => Math.round(x * 100) / 100;
/** Only the rules that were filled in, or null when there are none. */
export function cleanRules(r) {
  const out = Object.fromEntries(RULE_FIELDS.map((f) => [f.id, n(r?.[f.id])]).filter(([, v]) => v !== null));
  return Object.keys(out).length ? out : null;
}

/**
 * { items: [{ id, label, have, need, ok, money }], ready, available, yours, waiting } for an account with rules, else null.
 * `available` is what could be asked for now: null when the account's balance isn't known well enough to say.
 */
export function payoutCheck(state, account, today, { except = null } = {}) {
  const rules = cleanRules(account?.payoutRules);
  if (!rules) return null;
  const payouts = (state.payouts || []).filter((p) => p.accountId === account.id && p.id !== except);
  const trades = state.trades.filter((t) => t.accountId === account.id);
  const f = sinceLastPayout(account, payouts, trades), items = [];
  if (rules.minDays) {
    const days = groupByDay(trades.filter((t) => !f.since || closedOn(t) > f.since), closedOn).filter((d) => !rules.dayProfit || d.net >= rules.dayProfit).length;
    items.push({ id: 'days', label: rules.dayProfit ? 'Days with enough profit' : 'Days traded', have: days, need: rules.minDays, ok: days >= rules.minDays });
  }
  if (rules.bestDay) {
    const ok = f.net > 0 && f.best <= f.net * rules.bestDay / 100 + 0.005;
    // the best day stays what it is: this is how much profit it takes for it to be a small enough part
    items.push({ id: 'best', label: 'Best day', have: f.bestShare === null ? null : Math.round(f.bestShare * 10) / 10, need: rules.bestDay, ok, more: ok || !(f.best > 0) ? null : r2(f.best / (rules.bestDay / 100) - f.net) });
  }
  const last = payouts.filter((p) => p.status !== 'Rejected' && p.date).map((p) => p.requestedAt || p.date).sort().pop();
  if (rules.every && last) {
    const gone = Math.round((Date.parse(today) - Date.parse(last.slice(0, 10))) / 86400000);
    items.push({ id: 'every', label: 'Days since the last request', have: gone, need: rules.every, ok: gone >= rules.every });
  }
  const live = accountBalanceInfo(state, account.id);
  const start = Number(account.initial) || 0;
  const balance = live ? live.live : start + trades.reduce((s, t) => s + (Number(t.pnl) || 0), 0) - withdrawnFrom(state, account.id);
  const pending = payouts.filter((p) => p.status === 'Pending' && p.fromBalance !== false).reduce((s, p) => s + payoutTaken(p), 0);
  let available = start > 0 ? Math.max(0, r2(balance - start - (rules.keep || 0) - pending)) : null;
  if (available !== null) {
    const need = rules.minAmount || 0.01;
    items.push({ id: 'money', label: 'Profit you could take out', have: available, need, ok: available >= need, money: true });
    if (rules.maxAmount) available = Math.min(available, rules.maxAmount);
  }
  const ready = items.length > 0 && items.every((i) => i.ok);
  return { items, ready, available, yours: available !== null && rules.split ? r2(available * rules.split / 100) : null, waiting: pending, live: !!live, rules };
}
