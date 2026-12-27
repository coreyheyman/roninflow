// P&L from the account balance: (live balance − starting balance), using the balance ATAS reports.
// The difference from the sum of the journal's trades is the "balance adjustment" (fills ATAS's trade history
// is missing, fees charged to the account, …). Turn off with settings.balancePnl = false.

/** A balance reading worth keeping: a number above zero. A breached, closed or disconnected account often
 *  reports $0 (NinjaTrader, prop firms), which would read as losing the whole starting balance. */
export const usableBalance = (x) => x != null && x !== '' && Number.isFinite(Number(x)) && Number(x) > 0;

/** Whether a new balance reading for this account should be saved: not a $0 one, and not for an account marked
 *  Breached (once it's over, the platform's balance for it no longer says anything about the trading). */
export function takesBalance(state, accountId, balance) {
  if (!usableBalance(balance)) return false;
  const acct = state.accounts.find((a) => a.id === accountId);
  return acct?.status !== 'Breached';
}

/** Money a paid payout took out of the account: the amount before the firm's split when you entered it. */
export const payoutTaken = (p) => (Number(p?.gross) > 0 ? Number(p.gross) : Number(p?.amount) || 0);
/**
 * Paid payouts that have left the account's balance by `at`. Each payout can say so itself (fromBalance); otherwise it
 * counts when taking it into account brings the balance closer to the trades (`off`: what the balance is short by).
 */
export function withdrawnFrom(state, accountId, at = null, off = null) {
  const list = (state.payouts || []).filter((p) => p.accountId === accountId && p.status === 'Paid' && p.fromBalance !== false && (!at || !p.date || p.date <= String(at).slice(0, 10)));
  const sum = (l) => l.reduce((s, p) => s + payoutTaken(p), 0);
  const sure = sum(list.filter((p) => p.fromBalance === true)), maybe = sum(list.filter((p) => p.fromBalance !== true));
  if (off === null || !maybe) return sure + maybe;
  return Math.abs(off - sure - maybe) < Math.abs(off - sure) ? sure + maybe : sure;
}

/** Each account's last balance of every day, with when it first showed: { account: [{ d, at, b }] }, oldest first. */
export function logBalance(log, account, balance, at) {
  const d = String(at || '').slice(0, 10), rows = log[account] || [], last = rows[rows.length - 1];
  if (!d || !Number.isFinite(balance) || (last && (last.b === balance || at < last.at))) return log;
  const row = { d, at, b: balance };
  return { ...log, [account]: [...(last?.d === d ? rows.slice(0, -1) : rows), row].slice(-500) };
}

const minutesLater = (at, m) => { const t = new Date(`${String(at).slice(0, 19)}Z`); return new Date(+t + m * 60000).toISOString().slice(0, 19); };
const dayGap = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;
/** A payout that explains a drop: the same money before the split, or, when only what you received is known, a normal split of it. */
const explains = (p, drop) => (Number(p.gross) > 0 ? Math.abs(Number(p.gross) - drop) <= Math.max(2, drop * 0.01)
  : Number(p.amount) >= drop * 0.7 && Number(p.amount) <= drop * 1.01);
/**
 * Falls in an account's balance that its trades don't explain, newest first: { accountId, d, amount, payout }.
 * A paid payout that explains one takes it off the list; `payout` is a pending one that would. `today` is left alone while it is being traded.
 */
export function balanceDrops(state, today) {
  const out = [], skip = new Set(state.settings.notPayouts || []);
  for (const a of state.accounts) {
    const rows = state.settings.sync?.balanceLog?.[a.id] || [];
    if (rows.length < 2) continue;
    const trades = state.trades.filter((t) => t.accountId === a.id), free = (state.payouts || []).filter((p) => p.accountId === a.id && p.fromBalance !== false && p.status !== 'Rejected');
    for (let i = 1; i < rows.length; i++) {
      const from = minutesLater(rows[i - 1].at, 2), to = minutesLater(rows[i].at, 2), day = rows[i].d;
      if (day === today && trades.some((t) => String(t.exit || t.entry).slice(0, 10) === today)) continue;
      const traded = trades.filter((t) => { const x = String(t.exit || t.entry); return x > from && x <= to; }).reduce((s, t) => s + (Number(t.pnl) || 0), 0);
      const amount = Math.round((rows[i - 1].b + traded - rows[i].b) * 100) / 100;
      if (amount < 50) continue;
      const near = (p, before, after) => { const g = dayGap(String(p.date || day).slice(0, 10), day); return g <= before && g >= -after; };
      const paid = free.findIndex((p) => p.status === 'Paid' && near(p, 14, 14) && explains(p, amount));
      if (paid >= 0) { free.splice(paid, 1); continue; }
      if (skip.has(`${a.id}|${day}`)) continue;
      const waiting = free.findIndex((p) => p.status === 'Pending' && near(p, 45, 7) && explains(p, amount));
      out.push({ accountId: a.id, d: day, amount, payout: waiting >= 0 ? free.splice(waiting, 1)[0] : null });
    }
  }
  return out.sort((x, y) => y.d.localeCompare(x.d));
}

/** { live, at, tradeNet, pnl, gap, paidOut } for one account, or null when there's no live balance (or it's turned off). */
export function accountBalanceInfo(state, accountId) {
  if (state.settings.balancePnl === false) return null;
  const acct = state.accounts.find((a) => a.id === accountId);
  const b = state.settings.sync?.balances?.[accountId];
  if (!acct || !b || !usableBalance(b.balance)) return null;
  const tradeNet = state.trades.filter((t) => t.accountId === accountId).reduce((s, t) => s + t.pnl, 0);
  // A payout lowers the balance without being a losing trade: what was paid out is added back before comparing.
  const change = Number(b.balance) - Number(acct.initial || 0);
  const paidOut = withdrawnFrom(state, accountId, b.at, tradeNet - change);
  const pnl = change + paidOut;
  const gap = Math.round((pnl - tradeNet) * 100) / 100;
  return { live: Number(b.balance), at: b.at, tradeNet, pnl, paidOut, gap: Math.abs(gap) < 0.01 ? 0 : gap };
}

/** Total adjustment for the selected account ('all' = every visible account). */
export function balanceGap(state, accountId = state.settings.account) {
  if (accountId !== 'all') return accountBalanceInfo(state, accountId)?.gap || 0;
  const hidden = state.settings.hideBreached ? new Set(state.accounts.filter((a) => a.status === 'Breached').map((a) => a.id)) : new Set();
  return state.accounts.filter((a) => !hidden.has(a.id)).reduce((s, a) => s + (accountBalanceInfo(state, a.id)?.gap || 0), 0);
}

/** The balance adjustment that belongs to a period: an account's gap counts toward a period when every one of
 *  that account's trades falls inside it (the gap can't be pinned to a date, so it goes to the smallest period
 *  that holds the whole account). inPeriod(trade) → boolean. */
export function periodBalanceGap(state, inPeriod, accountId = state.settings.account) {
  if (state.settings.balancePnl === false) return 0;
  const hidden = state.settings.hideBreached ? new Set(state.accounts.filter((a) => a.status === 'Breached').map((a) => a.id)) : new Set();
  const ids = accountId === 'all' ? state.accounts.filter((a) => !hidden.has(a.id)).map((a) => a.id) : [accountId];
  let sum = 0;
  for (const id of ids) {
    const gap = accountBalanceInfo(state, id)?.gap || 0;
    if (!gap) continue;
    const ts = state.trades.filter((t) => t.accountId === id);
    if (ts.length && ts.every(inPeriod)) sum += gap;
  }
  return Math.round(sum * 100) / 100;
}
