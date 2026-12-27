// Account costs, payouts and return on investment.
import { summarize, groupByDay, closedOn } from './stats.js';

export const PAYOUT_STATUSES = ['Paid', 'Pending', 'Rejected'];
export const PAYOUT_METHODS = ['Rise', 'Plane', 'Wise', 'Bank transfer', 'Crypto', 'PayPal', 'Other'];

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
/** What an account cost you: purchase price plus resets / activation fees. */
export const FEE_KINDS = ['Reset', 'Activation', 'Monthly', 'Data', 'Other'];
export const feeLog = (a) => (Array.isArray(a?.feeLog) ? a.feeLog.filter((f) => num(f?.amount) > 0) : []);
export const accountCost = (a) => num(a?.cost) + num(a?.fees) + feeLog(a).reduce((s, f) => s + num(f.amount), 0);
/** The account with only the costs that fall inside a period (the purchase on its date, each fee on its own). */
export function costsIn(a, inPeriod) {
  const bought = inPeriod(accountBought(a));
  return { ...a, cost: bought ? a.cost : 0, fees: bought ? a.fees : 0, feeLog: feeLog(a).filter((f) => inPeriod(f.date)) };
}

/** A payout moved to another status: when it was asked for stays, and each step is dated. */
export function payoutStep(p, status, today, now = new Date()) {
  if (p.status === status) return {};
  const out = { status, history: [...(p.history || []), { status, at: now.toISOString() }] };
  if (!p.requestedAt) out.requestedAt = p.date;
  if (status === 'Paid') out.date = today;
  return out;
}

/** What an account has done since its last payout: the facts firms ask about, not whether the firm will pay. */
export function sinceLastPayout(account, payouts, trades) {
  const last = payouts.filter((p) => p.accountId === account.id && p.status !== 'Rejected' && p.date).map((p) => p.requestedAt || p.date).sort().pop() || null;
  const mine = trades.filter((t) => t.accountId === account.id && (!last || closedOn(t) > last)), days = groupByDay(mine, closedOn);
  const net = Math.round(days.reduce((s, d) => s + d.net, 0) * 100) / 100, best = days.length ? Math.max(...days.map((d) => d.net)) : 0;
  return { since: last, net, days: days.length, green: days.filter((d) => d.net > 0).length, best, bestShare: net > 0 && best > 0 ? (best / net) * 100 : null };
}
export const accountBought = (a) => a?.purchasedAt || a?.createdAt || null;

/**
 * Totals, per-account rows and a running "money in vs money out" line.
 * Only payouts marked Paid count as received; Pending is shown separately; Rejected is ignored.
 */
export function portfolioStats(accounts, payouts = [], trades = [], gaps = {}) {
  const rows = accounts.map((a) => {
    const p = payouts.filter((x) => x.accountId === a.id);
    const paid = p.filter((x) => x.status === 'Paid').reduce((s, x) => s + num(x.amount), 0);
    const pending = p.filter((x) => x.status === 'Pending').reduce((s, x) => s + num(x.amount), 0);
    const cost = accountCost(a);
    const net = paid - cost;
    return { a, cost, paid, pending, net, roi: cost ? (net / cost) * 100 : null, count: p.filter((x) => x.status === 'Paid').length, trading: summarize(trades.filter((t) => t.accountId === a.id)).net + (gaps[a.id] || 0) };
  });
  // payouts for accounts that were deleted still count as money received
  const known = new Set(accounts.map((a) => a.id));
  const orphanPaid = payouts.filter((x) => !known.has(x.accountId) && x.status === 'Paid').reduce((s, x) => s + num(x.amount), 0);
  const spent = rows.reduce((s, r) => s + r.cost, 0);
  const paid = rows.reduce((s, r) => s + r.paid, 0) + orphanPaid;
  const pending = payouts.filter((x) => x.status === 'Pending').reduce((s, x) => s + num(x.amount), 0);
  const paidList = payouts.filter((x) => x.status === 'Paid');
  const decided = accounts.filter((a) => ['Passed', 'Funded', 'Breached'].includes(a.status));
  const passed = accounts.filter((a) => a.status === 'Passed' || a.status === 'Funded').length;
  const withCost = rows.filter((r) => r.cost > 0);

  // running net: costs on the day an account was bought, payouts on the day they were received
  const events = [
    ...rows.filter((r) => num(r.a.cost) + num(r.a.fees) > 0 && accountBought(r.a)).map((r) => ({ date: accountBought(r.a), v: -(num(r.a.cost) + num(r.a.fees)), tip: `${r.a.name || r.a.id} bought` })),
    ...rows.flatMap((r) => feeLog(r.a).filter((f) => f.date).map((f) => ({ date: f.date, v: -num(f.amount), tip: `${r.a.name || r.a.id} · ${f.kind || 'fee'}` }))),
    ...paidList.filter((x) => x.date).map((x) => ({ date: x.date, v: num(x.amount), tip: `Payout · ${x.accountId}` })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  let run = 0;
  const timeline = events.map((e) => { run += e.v; return { date: e.date, y: Math.round(run * 100) / 100, tip: e.tip }; });

  return {
    rows,
    spent,
    paid,
    pending,
    net: paid - spent,
    roi: spent ? ((paid - spent) / spent) * 100 : null,
    bought: withCost.length,
    avgCost: withCost.length ? spent / withCost.length : 0,
    payouts: paidList.length,
    avgPayout: paidList.length ? paid / paidList.length : 0,
    passRate: decided.length ? (passed / decided.length) * 100 : null,
    passed,
    breached: accounts.filter((a) => a.status === 'Breached').length,
    funded: accounts.filter((a) => a.status === 'Funded').length,
    timeline,
  };
}
